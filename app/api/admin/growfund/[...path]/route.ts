import { getCloudflareContext } from "@opennextjs/cloudflare";
import { dashboardRole } from "@/lib/dashboard/roles";
import { NextRequest, NextResponse } from "next/server";
import {
  apiBase,
  getSystemToken,
  growfundJson,
  requireUser,
} from "../../../dashboard/campaigns/_server";
import { handleAdminStaleRecordsRequest } from "@/lib/server/d1-stale-records-admin";

const ALLOWED = [
  /^campaigns(?:\/|$)/,
  /^campaign(?:\/|$)/,
  /^donations(?:\/|$)/,
  /^donation(?:\/|$)/,
  /^donors(?:\/|$)/,
  /^donor(?:\/|$)/,
  /^fundraisers(?:\/|$)/,
  /^fundraiser(?:\/|$)/,
  /^users(?:\/|$)/,
  /^activities(?:\/|$)/,
  /^analytics(?:\/|$)/,
  /^media(?:\/|$)/,
  /^d1-stale-records(?:\/|$)/,
];

const D1_EDGE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Hiilbox-Source": "D1-Edge",
} as const;

const WP_FALLBACK_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Hiilbox-Source": "WP-Fallback",
} as const;

const NATIVE_WP_ANALYTICS_TYPES = new Set([
  "metrics",
  "revenue-chart",
  "top-campaigns",
  "top-donors",
  "donor-over-time",
  "revenue-breakdown",
  "recent-contributions",
]);

const PAID_DONATION_STATUSES = new Set([
  "paid",
  "completed",
  "complete",
  "successful",
  "success",
  "approved",
]);

const NON_COMPLETED_DONATION_STATUSES = new Set([
  "trash",
  "trashed",
  "pending",
  "processing",
  "on-hold",
  "unpaid",
  "failed",
  "cancelled",
  "canceled",
  "declined",
  "rejected",
  "refunded",
]);

const SERVER_PLACEHOLDER_EMAILS = new Set([
  "null",
  "undefined",
  "none",
  "n/a",
  "na",
  "-",
  "—",
  "anonymous",
  "guest",
]);

const SERVER_PLACEHOLDER_LOCAL_PARTS = new Set([
  "guest",
  "anonymous",
  "noemail",
  "no-email",
  "noreply",
  "no-reply",
]);

const SERVER_PLACEHOLDER_NAMES = new Set([
  "anonymous",
  "guest",
  "guest donor",
  "unknown",
  "unknown donor",
  "—",
  "-",
]);

// Set to `true` only if your D1 sync script stores raw integer cents in `donations.amount`
const D1_AMOUNT_IS_CENTS = false;

interface ServerIntervalBucket {
  label: string;
  donorOverTimeLabel: string;
  startKey: string;
  endKey: string;
}

interface ServerPaidItem {
  ymd: string;
  donorKey: string;
  amountMicro5: number;
  gatewayFeeMicro5: number;
  platformFeeMicro5: number;
}

interface AdminPreparedDonation {
  row: any;
  parsedDonor: any;
  id: number;
  uid: string;
  dedupeKey: string;
  campaignId: number;
  ymd: string | null;
  createdAt: string;
  updatedAt: string;
  sortTs: number;
  amountMicro5: number;
  gatewayFeeMicro5: number;
  platformFeeMicro5: number;
  netMicro5: number;
  isAnonymous: boolean;
  isManual: boolean;
  canonicalDonorKey: string;
}

interface AdminDonorDirectoryEntry {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  username: string | null;
  phone: string | null;
}

function safeParse(val: any): any {
  if (val === null || val === undefined) return null;
  let current: any = val;
  for (let depth = 0; depth < 2; depth += 1) {
    if (typeof current !== "string") break;
    const trimmed = current.trim();
    if (!trimmed) return "";
    const first = trimmed[0];
    if (first !== "{" && first !== "[" && first !== '"') {
      break;
    }
    try {
      current = JSON.parse(trimmed);
    } catch {
      break;
    }
  }
  return current;
}

function isTruthyFlag(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === "string") {
    const lower = val.trim().toLowerCase();
    return lower === "1" || lower === "true" || lower === "yes";
  }
  return false;
}

function cleanText(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = String(val).trim();
  if (!str) return "";
  const lower = str.toLowerCase();
  if (lower === "null" || lower === "undefined") return "";
  return str;
}

function nextDayIso(dateStr: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

function appendDateRange(
  conditions: string[],
  bindings: any[],
  column: string,
  startDate?: string | null,
  endDate?: string | null
) {
  const start = startDate?.trim() || "";
  const end = endDate?.trim() || "";

  if (start) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      conditions.push(`${column} >= ?`);
      bindings.push(start);
    } else {
      conditions.push(`DATE(${column}) >= DATE(?)`);
      bindings.push(start);
    }
  }

  if (end) {
    const nextDay = nextDayIso(end);
    if (nextDay) {
      if (!start) {
        conditions.push(`${column} >= '0000-01-01'`);
      }
      conditions.push(`${column} < ?`);
      bindings.push(nextDay);
    } else {
      conditions.push(`DATE(${column}) <= DATE(?)`);
      bindings.push(end);
    }
  }
}

function extractYmd(raw: unknown): string | null {
  if (!raw) return null;
  const str = String(raw).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const dt = new Date(
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str
  );
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

function parseTimestamp(raw: unknown): number {
  if (!raw) return 0;
  const str = String(raw).trim();
  if (!str) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const t = new Date(`${str}T00:00:00Z`).getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const t = new Date(normalized).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function isPaidDonationRow(row: any): boolean {
  if (!row || typeof row !== "object") return false;
  if (row?.is_trashed === true || row?.is_deleted === true) return false;

  const rawStatus = String(row?.status ?? row?.donation_status ?? "")
    .trim()
    .toLowerCase();
  const paymentStatus = String(
    row?.payment_status ?? row?.order_status ?? ""
  )
    .trim()
    .toLowerCase();

  if (rawStatus) {
    if (NON_COMPLETED_DONATION_STATUSES.has(rawStatus)) return false;
    if (PAID_DONATION_STATUSES.has(rawStatus)) return true;
  }

  if (paymentStatus) {
    if (NON_COMPLETED_DONATION_STATUSES.has(paymentStatus)) return false;
    if (PAID_DONATION_STATUSES.has(paymentStatus)) return true;
  }

  return false;
}

/**
 * SQL WHERE predicate matching `isPaidDonationRow()` (`status` prioritized over `payment_status`).
 */
function completedDonationSqlPredicate(alias = ""): string {
  const p = alias ? `${alias}.` : "";
  return `(
    LOWER(TRIM(COALESCE(${p}status, ''))) NOT IN ('trash', 'trashed', 'pending', 'processing', 'on-hold', 'unpaid', 'failed', 'cancelled', 'canceled', 'declined', 'rejected', 'refunded')
    AND (
      LOWER(TRIM(COALESCE(${p}status, ''))) IN ('paid', 'completed', 'complete', 'successful', 'success', 'approved')
      OR (
        TRIM(COALESCE(${p}status, '')) = ''
        AND LOWER(TRIM(COALESCE(${p}payment_status, ''))) IN ('paid', 'completed', 'complete', 'successful', 'success', 'approved')
      )
    )
  )`;
}

function parseServerDonorId(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") {
    return null;
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return null;
  const n = Number(str);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function normalizeServerDonorEmail(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().toLowerCase();
  if (!cleaned || SERVER_PLACEHOLDER_EMAILS.has(cleaned)) return null;
  const atIdx = cleaned.indexOf("@");
  if (atIdx <= 0 || atIdx === cleaned.length - 1) return null;
  const localPart = cleaned.slice(0, atIdx);
  const domain = cleaned.slice(atIdx + 1);
  if (
    !domain.includes(".") ||
    domain.startsWith(".") ||
    domain.endsWith(".") ||
    SERVER_PLACEHOLDER_LOCAL_PARTS.has(localPart)
  ) {
    return null;
  }
  return cleaned;
}

function extractServerDonorTokens(row: any, parsedDonor: any): string[] {
  const donorObj =
    parsedDonor && typeof parsedDonor === "object" && !Array.isArray(parsedDonor)
      ? parsedDonor
      : null;
  const billingObj = safeParse(donorObj?.billing_address);

  const idCandidates = [
    row?.donor_id,
    donorObj?.id,
    donorObj?.ID,
    donorObj?.donor_id,
    donorObj?.user_id,
  ];

  const emailCandidates = [
    donorObj?.email,
    donorObj?.user_email,
    donorObj?.donor_email,
    donorObj?.billing_email,
    billingObj?.email,
    row?.donor_email,
    row?.email,
    row?.user_email,
    row?.joined_donor_email,
    row?.joined_user_email,
  ];

  const tokens: string[] = [];
  const seen = new Set<string>();

  for (const c of idCandidates) {
    const id = parseServerDonorId(c);
    if (id !== null) {
      const tok = `id:${id}`;
      if (!seen.has(tok)) {
        seen.add(tok);
        tokens.push(tok);
      }
    }
  }

  for (const c of emailCandidates) {
    const em = normalizeServerDonorEmail(c);
    if (em !== null) {
      const tok = `email:${em}`;
      if (!seen.has(tok)) {
        seen.add(tok);
        tokens.push(tok);
      }
    }
  }

  return tokens;
}

function buildServerDonorKeyResolver(
  paidRows: Array<{ row: any; parsedDonor: any }>,
  directoryById?: Map<number, AdminDonorDirectoryEntry>,
  directoryByEmail?: Map<string, AdminDonorDirectoryEntry>
) {
  const parent = new Map<string, string>();

  const ensure = (tok: string) => {
    if (!parent.has(tok)) parent.set(tok, tok);
  };

  const find = (x: string): string => {
    let root = x;
    while (parent.has(root) && parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let curr = x;
    while (parent.has(curr) && parent.get(curr) !== root) {
      const next = parent.get(curr)!;
      parent.set(curr, root);
      curr = next;
    }
    return root;
  };

  const union = (a: string, b: string) => {
    ensure(a);
    ensure(b);
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;
    if (rootA.startsWith("id:") && !rootB.startsWith("id:")) {
      parent.set(rootB, rootA);
    } else if (rootB.startsWith("id:") && !rootA.startsWith("id:")) {
      parent.set(rootA, rootB);
    } else if (rootA < rootB) {
      parent.set(rootB, rootA);
    } else {
      parent.set(rootA, rootB);
    }
  };

  if (directoryById) {
    for (const [id, entry] of directoryById.entries()) {
      if (id <= 0) continue;
      const idTok = `id:${id}`;
      ensure(idTok);
      const em = normalizeServerDonorEmail(entry.email);
      if (em) union(idTok, `email:${em}`);
    }
  }

  if (directoryByEmail) {
    for (const [em, entry] of directoryByEmail.entries()) {
      const validEm = normalizeServerDonorEmail(em);
      if (!validEm) continue;
      const emTok = `email:${validEm}`;
      ensure(emTok);
      if (entry.id > 0) union(`id:${entry.id}`, emTok);
    }
  }

  for (const entry of paidRows) {
    const tokens = extractServerDonorTokens(entry.row, entry.parsedDonor);
    for (let i = 0; i < tokens.length; i += 1) {
      ensure(tokens[i]);
      if (i > 0) union(tokens[0], tokens[i]);
    }
  }

  return (row: any, parsedDonor: any, fallbackIdx: number): string => {
    const tokens = extractServerDonorTokens(row, parsedDonor);
    if (tokens.length > 0) {
      const primary = tokens[0];
      return parent.has(primary) ? find(primary) : primary;
    }
    return `anon-donation:${row?.id ?? row?.uid ?? fallbackIdx}`;
  };
}

function decimalToScaledInt(value: unknown, decimals: number): number {
  if (value === null || value === undefined || value === "") return 0;

  let str: string;
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/^[-+]/, "");
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      str = trimmed;
    } else {
      const n = Number(value);
      if (!Number.isFinite(n) || n === 0) return 0;
      const abs = Math.abs(n);
      const plain = String(abs);
      str = /[eE]/.test(plain) ? abs.toFixed(12) : plain;
    }
  } else {
    const n = Number(value);
    if (!Number.isFinite(n) || n === 0) return 0;
    const abs = Math.abs(n);
    const plain = String(abs);
    str = /[eE]/.test(plain) ? abs.toFixed(12) : plain;
  }

  const [wholePart = "0", fracPart = ""] = str.split(".");
  const scaledFrac = fracPart.slice(0, decimals).padEnd(decimals, "0");
  return Number(wholePart) * Math.pow(10, decimals) + Number(scaledFrac);
}

function toAmountMicro5(rawAmount: unknown): number {
  return decimalToScaledInt(rawAmount, D1_AMOUNT_IS_CENTS ? 3 : 5);
}

function toFeeMicro5(rawFee: unknown): number {
  return decimalToScaledInt(rawFee, 3);
}

function resolveRowFeesMicro5(row: any): {
  gatewayFeeMicro5: number;
  platformFeeMicro5: number;
} {
  const hasFeeCols =
    (row?.gateway_fee !== undefined && row?.gateway_fee !== null) ||
    (row?.platform_fee !== undefined && row?.platform_fee !== null);

  if (hasFeeCols) {
    return {
      gatewayFeeMicro5: toFeeMicro5(row?.gateway_fee),
      platformFeeMicro5: toFeeMicro5(row?.platform_fee),
    };
  }

  const notes = typeof row?.notes === "string" ? row.notes : "";
  if (notes && notes.includes("[GFCM fees]")) {
    const gwMatch = notes.match(
      /Total Gateway Fee:\s*\$([0-9]+(?:\.[0-9]+)?)/i
    );
    const pfMatch = notes.match(/Platform Fee:\s*\$([0-9]+(?:\.[0-9]+)?)/i);
    return {
      gatewayFeeMicro5: gwMatch ? decimalToScaledInt(gwMatch[1], 5) : 0,
      platformFeeMicro5: pfMatch ? decimalToScaledInt(pfMatch[1], 5) : 0,
    };
  }

  return { gatewayFeeMicro5: 0, platformFeeMicro5: 0 };
}

function micro5ToFixed5String(micro5: number): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return `${whole}.${frac}`;
}

function micro5ToExactNumber(micro5: number): number {
  return Number(micro5ToFixed5String(micro5));
}

function buildServerIntervalBuckets(
  startYmd: string,
  endYmd: string,
  padShortRanges: boolean,
  useWpQuarterRangeLabel = false
): ServerIntervalBucket[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(endYmd)) {
    return [];
  }

  const [sy, sm, sd] = startYmd.split("-").map(Number);
  const [ey, em, ed] = endYmd.split("-").map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start > end
  ) {
    return [];
  }

  const diffDays = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  const actualStart = new Date(start);
  const actualEnd = new Date(end);

  if (padShortRanges) {
    if (diffDays === 0) {
      actualStart.setUTCDate(start.getUTCDate() - 5);
      actualEnd.setUTCDate(start.getUTCDate() + 6);
    } else if (diffDays > 0 && diffDays <= 12) {
      const pad = 12 - diffDays;
      const padStart = Math.floor(pad / 2);
      const padEnd = pad - padStart;
      actualStart.setUTCDate(start.getUTCDate() - padStart);
      actualEnd.setUTCDate(end.getUTCDate() + padEnd);
    }
  }

  const adjustedDiff = Math.round(
    (actualEnd.getTime() - actualStart.getTime()) / 86_400_000
  );
  const floorYmd = actualStart.toISOString().slice(0, 10);
  const ceilYmd = actualEnd.toISOString().slice(0, 10);
  const sameYear = actualStart.getUTCFullYear() === actualEnd.getUTCFullYear();
  const buckets: ServerIntervalBucket[] = [];

  const fmtShort = (dt: Date) =>
    dt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });

  const fmtMonthYear = (dt: Date) =>
    dt.toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });

  if (adjustedDiff <= 12) {
    for (
      let d = new Date(actualStart);
      d <= actualEnd;
      d.setUTCDate(d.getUTCDate() + 1)
    ) {
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString(
        "en-US",
        !padShortRanges && adjustedDiff === 0
          ? { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }
          : sameYear
            ? { month: "short", day: "numeric", timeZone: "UTC" }
            : {
                month: "short",
                day: "numeric",
                year: "2-digit",
                timeZone: "UTC",
              }
      );
      buckets.push({
        label,
        donorOverTimeLabel: label,
        startKey: key,
        endKey: key,
      });
    }
  } else if (adjustedDiff <= 95) {
    const chunkSize = Math.ceil(adjustedDiff / 12);
    const compactSameMonth = adjustedDiff <= 35;

    for (
      let d = new Date(actualStart);
      d <= actualEnd;
      d.setUTCDate(d.getUTCDate() + chunkSize)
    ) {
      const chunkEnd = new Date(d);
      chunkEnd.setUTCDate(chunkEnd.getUTCDate() + chunkSize - 1);
      if (chunkEnd > actualEnd) chunkEnd.setTime(actualEnd.getTime());

      const l1 = fmtShort(d);
      const l2 = fmtShort(chunkEnd);
      let lbl = l1;
      if (l1 !== l2) {
        const m1 = l1.split(" ")[0];
        const m2 = l2.split(" ")[0];
        lbl =
          compactSameMonth && m1 === m2
            ? `${l1} - ${l2.split(" ")[1]}`
            : `${l1} - ${l2}`;
      }

      buckets.push({
        label: lbl,
        donorOverTimeLabel: l2,
        startKey: d.toISOString().slice(0, 10),
        endKey: chunkEnd.toISOString().slice(0, 10),
      });
    }
  } else if (adjustedDiff <= 366) {
    let current = new Date(
      Date.UTC(actualStart.getUTCFullYear(), actualStart.getUTCMonth(), 1)
    );
    while (current <= actualEnd) {
      const lbl = fmtMonthYear(current);
      const monthEnd = new Date(
        Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 0)
      );
      const sKey = current.toISOString().slice(0, 10);
      const eKey = monthEnd.toISOString().slice(0, 10);
      buckets.push({
        label: lbl,
        donorOverTimeLabel: lbl,
        startKey: sKey < floorYmd ? floorYmd : sKey,
        endKey: eKey > ceilYmd ? ceilYmd : eKey,
      });
      current = new Date(
        Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1)
      );
    }
  } else {
    let y = actualStart.getUTCFullYear();
    let q = Math.floor(actualStart.getUTCMonth() / 3) + 1;
    const endY = actualEnd.getUTCFullYear();
    const endQ = Math.floor(actualEnd.getUTCMonth() / 3) + 1;

    while (y < endY || (y === endY && q <= endQ)) {
      const qStartDate = new Date(Date.UTC(y, (q - 1) * 3, 1));
      const qEndDate = new Date(Date.UTC(y, q * 3, 0));
      const qStart = qStartDate.toISOString().slice(0, 10);
      const qEnd = qEndDate.toISOString().slice(0, 10);
      const startMonthLbl = fmtMonthYear(qStartDate);
      const endMonthLbl = fmtMonthYear(qEndDate);

      buckets.push({
        label: useWpQuarterRangeLabel
          ? `${startMonthLbl} - ${endMonthLbl}`
          : `Q${q} ${y}`,
        donorOverTimeLabel: endMonthLbl,
        startKey: qStart < floorYmd ? floorYmd : qStart,
        endKey: qEnd > ceilYmd ? ceilYmd : qEnd,
      });
      q += 1;
      if (q > 4) {
        q = 1;
        y += 1;
      }
    }
  }

  return buckets;
}

function buildRevenueChartSeries(
  allPaidItems: ServerPaidItem[],
  startYmd: string,
  endYmd: string
): { date: string; revenue: number }[] {
  const buckets = buildServerIntervalBuckets(startYmd, endYmd, true, false);
  if (buckets.length === 0) return [];

  const totalsMicro5 = new Array<number>(buckets.length).fill(0);
  for (const item of allPaidItems) {
    const idx = buckets.findIndex(
      (b) => item.ymd >= b.startKey && item.ymd <= b.endKey
    );
    if (idx !== -1) {
      totalsMicro5[idx] += item.amountMicro5;
    }
  }

  return buckets.map((b, idx) => ({
    date: b.label,
    revenue: micro5ToExactNumber(totalsMicro5[idx]),
  }));
}

function buildRevenueBreakdownRows(
  rangePaidItems: ServerPaidItem[],
  startYmd: string,
  endYmd: string
) {
  const buckets = buildServerIntervalBuckets(startYmd, endYmd, false, false);
  if (buckets.length === 0) return [];

  const groups = buckets.map((b) => ({
    date: b.label,
    donors: new Set<string>(),
    amountsTotalMicro5: 0,
    gatewayFeeTotalMicro5: 0,
    platformFeeTotalMicro5: 0,
  }));

  for (const item of rangePaidItems) {
    const idx = buckets.findIndex(
      (b) => item.ymd >= b.startKey && item.ymd <= b.endKey
    );
    if (idx === -1) continue;

    const g = groups[idx];
    g.donors.add(item.donorKey);
    g.amountsTotalMicro5 += item.amountMicro5;
    g.gatewayFeeTotalMicro5 += item.gatewayFeeMicro5;
    g.platformFeeTotalMicro5 += item.platformFeeMicro5;
  }

  return [...groups].reverse().map((g) => {
    const processingFeesMicro5 =
      g.gatewayFeeTotalMicro5 + g.platformFeeTotalMicro5;
    const netDonationMicro5 = Math.max(
      0,
      g.amountsTotalMicro5 - processingFeesMicro5
    );
    return {
      date: g.date,
      donors: g.donors.size,
      total_donation: micro5ToExactNumber(g.amountsTotalMicro5),
      gateway_fee: micro5ToExactNumber(g.gatewayFeeTotalMicro5),
      platform_fee: micro5ToExactNumber(g.platformFeeTotalMicro5),
      processing_fees: micro5ToExactNumber(processingFeesMicro5),
      net_donation: micro5ToExactNumber(netDonationMicro5),
      net_donation_exact: micro5ToFixed5String(netDonationMicro5),
    };
  });
}

function computePreviousPeriodBounds(
  startYmd: string,
  endYmd: string
): { prevStartYmd: string; prevEndYmd: string } | null {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(startYmd) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(endYmd) ||
    startYmd > endYmd
  ) {
    return null;
  }
  const [sy, sm, sd] = startYmd.split("-").map(Number);
  const [ey, em, ed] = endYmd.split("-").map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  const spanDays =
    Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;

  const prevEnd = new Date(start);
  prevEnd.setUTCDate(prevEnd.getUTCDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setUTCDate(prevStart.getUTCDate() - (spanDays - 1));

  return {
    prevStartYmd: prevStart.toISOString().slice(0, 10),
    prevEndYmd: prevEnd.toISOString().slice(0, 10),
  };
}

function calcGrowthPercent(current: number, previous: number): number {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function buildAdminWpAnalyticsSections(params: {
  requestedType: string;
  allDates: boolean;
  startDate: string;
  endDate: string;
  campaignsList: any[];
  campaignsMap: Map<number, any>;
  preparedDonations: AdminPreparedDonation[];
  directoryById: Map<number, AdminDonorDirectoryEntry>;
  directoryByEmail: Map<string, AdminDonorDirectoryEntry>;
}) {
  const {
    requestedType,
    allDates,
    startDate,
    endDate,
    campaignsList,
    campaignsMap,
    preparedDonations,
    directoryById,
    directoryByEmail,
  } = params;

  const filterStart =
    !allDates && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : "";
  const filterEnd =
    !allDates && /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : "";
  const hasDateBounds = Boolean(filterStart || filterEnd);

  const inRangeDonations = preparedDonations.filter((d) => {
    if (!hasDateBounds) return true;
    if (!d.ymd) return false;
    if (filterStart && d.ymd < filterStart) return false;
    if (filterEnd && d.ymd > filterEnd) return false;
    return true;
  });

  const todayYmd = new Date().toISOString().slice(0, 10);
  let earliestYmd: string | null = null;
  let latestYmd: string | null = null;
  for (const d of preparedDonations) {
    if (!d.ymd) continue;
    if (!earliestYmd || d.ymd < earliestYmd) earliestYmd = d.ymd;
    if (!latestYmd || d.ymd > latestYmd) latestYmd = d.ymd;
  }

  const defaultYearStart = `${new Date().getUTCFullYear()}-01-01`;
  const rawEffectiveStart = filterStart || earliestYmd || defaultYearStart;
  const effectiveEndYmd =
    filterEnd || (latestYmd && latestYmd > todayYmd ? latestYmd : todayYmd);
  const safeStartYmd =
    rawEffectiveStart <= effectiveEndYmd ? rawEffectiveStart : defaultYearStart;

  const buildMetrics = () => {
    let grossMicro5 = 0;
    let netMicro5 = 0;
    const donorsSet = new Set<string>();

    for (const d of inRangeDonations) {
      grossMicro5 += d.amountMicro5;
      netMicro5 += d.netMicro5;
      donorsSet.add(d.canonicalDonorKey);
    }

    const count = inRangeDonations.length;
    const grossDollars = micro5ToExactNumber(grossMicro5);
    const netDollars = micro5ToExactNumber(netMicro5);
    const avgGrossMicro5 = count > 0 ? Math.trunc(grossMicro5 / count) : 0;
    const avgNetMicro5 = count > 0 ? Math.trunc(netMicro5 / count) : 0;
    const avgGrossDollars = count > 0 ? micro5ToExactNumber(avgGrossMicro5) : 0;
    const avgNetDollars = count > 0 ? micro5ToExactNumber(avgNetMicro5) : 0;
    const donorCount = donorsSet.size;

    let grossGrowth = donorCount > 0 ? 100 : 0;
    let netGrowth = donorCount > 0 ? 100 : 0;
    let avgGrowth = donorCount > 0 ? 100 : 0;
    let donorGrowth = donorCount > 0 ? 100 : 0;

    if (filterStart && filterEnd) {
      const prev = computePreviousPeriodBounds(filterStart, filterEnd);
      if (prev) {
        let prevGrossMicro5 = 0;
        let prevNetMicro5 = 0;
        let prevCount = 0;
        const prevDonors = new Set<string>();

        for (const d of preparedDonations) {
          if (
            d.ymd &&
            d.ymd >= prev.prevStartYmd &&
            d.ymd <= prev.prevEndYmd
          ) {
            prevGrossMicro5 += d.amountMicro5;
            prevNetMicro5 += d.netMicro5;
            prevCount += 1;
            prevDonors.add(d.canonicalDonorKey);
          }
        }

        const prevGross = micro5ToExactNumber(prevGrossMicro5);
        const prevNet = micro5ToExactNumber(prevNetMicro5);
        const prevAvg =
          prevCount > 0
            ? micro5ToExactNumber(Math.trunc(prevGrossMicro5 / prevCount))
            : 0;

        grossGrowth = calcGrowthPercent(grossDollars, prevGross);
        netGrowth = calcGrowthPercent(netDollars, prevNet);
        avgGrowth = calcGrowthPercent(avgGrossDollars, prevAvg);
        donorGrowth = calcGrowthPercent(donorCount, prevDonors.size);
      }
    }

    return {
      total_donation: {
        amount: grossDollars,
        exact: micro5ToFixed5String(grossMicro5),
        growth: grossGrowth,
      },
      net_donation: {
        amount: netDollars,
        exact: micro5ToFixed5String(netMicro5),
        growth: netGrowth,
      },
      average_donation: {
        amount: avgGrossDollars,
        exact: micro5ToFixed5String(avgGrossMicro5),
        net_amount: avgNetDollars,
        net_exact: micro5ToFixed5String(avgNetMicro5),
        growth: avgGrowth,
      },
      total_donors: {
        amount: donorCount,
        growth: donorGrowth,
      },
      total_donations: {
        amount: count,
        growth: 0,
      },
    };
  };

  const buildRevenueChart = () => {
    const buckets = buildServerIntervalBuckets(
      safeStartYmd,
      effectiveEndYmd,
      true,
      true
    );
    if (buckets.length === 0) return [];

    const grossByIdx = new Array<number>(buckets.length).fill(0);
    const netByIdx = new Array<number>(buckets.length).fill(0);
    const sourceList = buckets.length > 1 ? preparedDonations : inRangeDonations;

    for (const d of sourceList) {
      if (!d.ymd) continue;
      const idx = buckets.findIndex(
        (b) => d.ymd! >= b.startKey && d.ymd! <= b.endKey
      );
      if (idx !== -1) {
        grossByIdx[idx] += d.amountMicro5;
        netByIdx[idx] += d.netMicro5;
      }
    }

    return buckets.map((b, idx) => ({
      date: b.label,
      revenue: micro5ToExactNumber(grossByIdx[idx]),
      revenue_exact: micro5ToFixed5String(grossByIdx[idx]),
      net_revenue: micro5ToExactNumber(netByIdx[idx]),
      net_revenue_exact: micro5ToFixed5String(netByIdx[idx]),
    }));
  };

  const buildRevenueBreakdown = () => {
    const buckets = buildServerIntervalBuckets(
      safeStartYmd,
      effectiveEndYmd,
      false,
      true
    );
    if (buckets.length === 0) return [];

    const groups = buckets.map((b) => ({
      date: b.label,
      donors: new Set<string>(),
      grossMicro5: 0,
      netMicro5: 0,
    }));

    for (const d of inRangeDonations) {
      if (!d.ymd) continue;
      const idx = buckets.findIndex(
        (b) => d.ymd! >= b.startKey && d.ymd! <= b.endKey
      );
      if (idx === -1) continue;

      groups[idx].donors.add(d.canonicalDonorKey);
      groups[idx].grossMicro5 += d.amountMicro5;
      groups[idx].netMicro5 += d.netMicro5;
    }

    return groups.map((g) => ({
      date: g.date,
      number_of_contributors: g.donors.size,
      total_contributions: micro5ToExactNumber(g.grossMicro5),
      total_contributions_exact: micro5ToFixed5String(g.grossMicro5),
      pledged_amount: null,
      net_payout: micro5ToExactNumber(g.netMicro5),
      net_payout_exact: micro5ToFixed5String(g.netMicro5),
    }));
  };

  const buildDonorOverTime = () => {
    const buckets = buildServerIntervalBuckets(
      safeStartYmd,
      effectiveEndYmd,
      true,
      true
    );
    if (buckets.length === 0) return [];

    const chronological = [...preparedDonations]
      .filter((d) => Boolean(d.ymd))
      .sort((a, b) => a.sortTs - b.sortTs || a.id - b.id);

    const cumulativeCountByDonor = new Map<string, number>();
    let cursor = 0;

    return buckets.map((b) => {
      while (
        cursor < chronological.length &&
        chronological[cursor].ymd! < b.startKey
      ) {
        const dk = chronological[cursor].canonicalDonorKey;
        cumulativeCountByDonor.set(
          dk,
          (cumulativeCountByDonor.get(dk) || 0) + 1
        );
        cursor += 1;
      }

      const activeInBucket = new Set<string>();
      while (
        cursor < chronological.length &&
        chronological[cursor].ymd! <= b.endKey
      ) {
        const dk = chronological[cursor].canonicalDonorKey;
        cumulativeCountByDonor.set(
          dk,
          (cumulativeCountByDonor.get(dk) || 0) + 1
        );
        activeInBucket.add(dk);
        cursor += 1;
      }

      let firstTimeTotal = 0;
      let recurringTotal = 0;
      for (const dk of activeInBucket) {
        if ((cumulativeCountByDonor.get(dk) || 0) <= 1) {
          firstTimeTotal += 1;
        } else {
          recurringTotal += 1;
        }
      }

      return {
        date: b.donorOverTimeLabel,
        first_time_total: firstTimeTotal,
        recurring_total: recurringTotal,
        total: firstTimeTotal + recurringTotal,
      };
    });
  };

  const buildTopCampaigns = () => {
    const byCamp = new Map<
      number,
      {
        grossMicro5: number;
        netMicro5: number;
        count: number;
        donors: Set<string>;
      }
    >();

    for (const d of inRangeDonations) {
      let entry = byCamp.get(d.campaignId);
      if (!entry) {
        entry = {
          grossMicro5: 0,
          netMicro5: 0,
          count: 0,
          donors: new Set<string>(),
        };
        byCamp.set(d.campaignId, entry);
      }
      entry.grossMicro5 += d.amountMicro5;
      entry.netMicro5 += d.netMicro5;
      entry.count += 1;
      entry.donors.add(d.canonicalDonorKey);
    }

    return Array.from(byCamp.entries())
      .filter(([, stats]) => stats.count > 0)
      .sort(
        (a, b) =>
          b[1].grossMicro5 - a[1].grossMicro5 ||
          b[1].count - a[1].count ||
          b[1].donors.size - a[1].donors.size
      )
      .slice(0, 5)
      .map(([cid, stats]) => {
        const camp = campaignsMap.get(cid) ?? {};
        const parsedImages = safeParse(camp?.images);
        const goalAmount = Number(camp?.goal_amount ?? camp?.goal ?? 0);
        const hasGoal =
          camp?.has_goal === undefined || camp?.has_goal === null
            ? goalAmount > 0
            : isTruthyFlag(camp.has_goal);

        return {
          id: String(cid),
          title: String(camp?.title || `Campaign #${cid}`),
          status: String(camp?.status || "published"),
          has_goal: hasGoal,
          goal_type: String(camp?.goal_type || "raised-amount"),
          goal_amount: goalAmount,
          number_of_contributors: String(stats.donors.size),
          number_of_contributions: stats.count,
          fund_raised: micro5ToExactNumber(stats.grossMicro5),
          fund_raised_exact: micro5ToFixed5String(stats.grossMicro5),
          net_raised: micro5ToExactNumber(stats.netMicro5),
          net_raised_exact: micro5ToFixed5String(stats.netMicro5),
          images: Array.isArray(parsedImages) ? parsedImages : [],
        };
      });
  };

  const buildTopDonors = () => {
    const groups = new Map<
      string,
      {
        id: string;
        firstName: string;
        lastName: string;
        email: string;
        username: string | null;
        phone: string | null;
        latestDate: string | null;
        latestTs: number;
        grossMicro5: number;
        netMicro5: number;
        count: number;
      }
    >();

    for (const d of inRangeDonations) {
      const donorObj =
        d.parsedDonor &&
        typeof d.parsedDonor === "object" &&
        !Array.isArray(d.parsedDonor)
          ? d.parsedDonor
          : {};

      const resolvedId =
        (d.canonicalDonorKey.startsWith("id:")
          ? parseServerDonorId(d.canonicalDonorKey.slice(3))
          : null) ??
        parseServerDonorId(d.row?.donor_id) ??
        parseServerDonorId(donorObj?.id ?? donorObj?.ID ?? donorObj?.user_id);

      const rawEmail =
        normalizeServerDonorEmail(donorObj?.email ?? donorObj?.user_email) ||
        normalizeServerDonorEmail(d.row?.joined_donor_email) ||
        normalizeServerDonorEmail(d.row?.joined_user_email) ||
        (d.canonicalDonorKey.startsWith("email:")
          ? d.canonicalDonorKey.slice(6)
          : null);

      const dirProfile =
        (resolvedId ? directoryById.get(resolvedId) : undefined) ??
        (rawEmail ? directoryByEmail.get(rawEmail) : undefined);

      const finalId = resolvedId ?? (dirProfile?.id || 0);
      const donorIdStr = finalId > 0 ? String(finalId) : "";
      const email = dirProfile?.email || rawEmail || "";

      const candFirst = cleanText(
        dirProfile?.first_name ||
          donorObj?.first_name ||
          d.row?.joined_donor_first_name
      );
      const candLast = cleanText(
        dirProfile?.last_name ||
          donorObj?.last_name ||
          d.row?.joined_donor_last_name
      );

      let firstName = SERVER_PLACEHOLDER_NAMES.has(candFirst.toLowerCase())
        ? ""
        : candFirst;
      let lastName = SERVER_PLACEHOLDER_NAMES.has(candLast.toLowerCase())
        ? ""
        : candLast;

      if (!firstName && !lastName) {
        const full = cleanText(
          donorObj?.display_name ||
            donorObj?.name ||
            d.row?.joined_user_name
        );
        if (full && !SERVER_PLACEHOLDER_NAMES.has(full.toLowerCase())) {
          const parts = full.split(/\s+/).filter(Boolean);
          firstName = parts[0] || "";
          lastName = parts.slice(1).join(" ");
        } else {
          firstName = d.isAnonymous ? "Anonymous" : "Guest";
        }
      }

      const username =
        dirProfile?.username ||
        cleanText(
          donorObj?.username ||
            d.row?.joined_donor_username ||
            d.row?.joined_user_username
        ) ||
        null;
      const phone =
        dirProfile?.phone ||
        cleanText(donorObj?.phone || d.row?.joined_donor_phone) ||
        null;

      const existing = groups.get(d.canonicalDonorKey);
      if (!existing) {
        groups.set(d.canonicalDonorKey, {
          id: donorIdStr,
          firstName,
          lastName,
          email,
          username,
          phone,
          latestDate: d.createdAt || null,
          latestTs: d.sortTs,
          grossMicro5: d.amountMicro5,
          netMicro5: d.netMicro5,
          count: 1,
        });
      } else {
        existing.grossMicro5 += d.amountMicro5;
        existing.netMicro5 += d.netMicro5;
        existing.count += 1;
        if (!existing.id && donorIdStr) existing.id = donorIdStr;
        if (!existing.email && email) existing.email = email;
        if (
          (!existing.firstName ||
            SERVER_PLACEHOLDER_NAMES.has(existing.firstName.toLowerCase())) &&
          firstName &&
          !SERVER_PLACEHOLDER_NAMES.has(firstName.toLowerCase())
        ) {
          existing.firstName = firstName;
          existing.lastName = lastName;
        }
        if (d.sortTs > existing.latestTs) {
          existing.latestTs = d.sortTs;
          existing.latestDate = d.createdAt || existing.latestDate;
        }
      }
    }

    return Array.from(groups.values())
      .sort(
        (a, b) => b.grossMicro5 - a.grossMicro5 || b.count - a.count
      )
      .slice(0, 5)
      .map((item) => ({
        id: item.id,
        first_name: item.firstName,
        last_name: item.lastName,
        email: item.email,
        username: item.username,
        phone: item.phone,
        image: null,
        billing_address: null,
        joined_at: null,
        is_verified: null,
        is_fundraiser: null,
        latest_donation_date: item.latestDate,
        total_contributions: micro5ToExactNumber(item.grossMicro5),
        total_contributions_exact: micro5ToFixed5String(item.grossMicro5),
        net_contributions: micro5ToExactNumber(item.netMicro5),
        net_contributions_exact: micro5ToFixed5String(item.netMicro5),
        number_of_contributions: item.count,
        created_by: null,
      }));
  };

  const buildRecentContributions = () => {
    return [...inRangeDonations]
      .sort((a, b) => b.sortTs - a.sortTs || b.id - a.id)
      .slice(0, 6)
      .map((d) => {
        const camp = campaignsMap.get(d.campaignId) ?? {};
        const parsedRowCamp = safeParse(d.row?.campaign);
        const campImages = safeParse(camp?.images);

        const campaignObj =
          parsedRowCamp &&
          typeof parsedRowCamp === "object" &&
          !Array.isArray(parsedRowCamp)
            ? parsedRowCamp
            : {
                id: String(d.campaignId),
                slug: String(camp?.slug || ""),
                title: String(camp?.title || `Campaign #${d.campaignId}`),
                status: String(camp?.status || "published"),
                fund_raised: Number(camp?.fund_raised || 0),
                goal_type: String(camp?.goal_type || "raised-amount"),
                goal_amount: Number(camp?.goal_amount || 0),
                images: Array.isArray(campImages) ? campImages : [],
                start_date: camp?.start_date || null,
                author: safeParse(camp?.author),
                fundraiser: safeParse(camp?.fundraiser),
                is_launched: isTruthyFlag(camp?.is_launched),
              };

        const joinedEmail =
          normalizeServerDonorEmail(d.row?.joined_donor_email) ||
          normalizeServerDonorEmail(d.row?.joined_user_email);

        const donorObj =
          d.parsedDonor &&
          typeof d.parsedDonor === "object" &&
          !Array.isArray(d.parsedDonor)
            ? {
                ...d.parsedDonor,
                email: d.parsedDonor.email || joinedEmail || null,
              }
            : {
                id: d.row?.donor_id ? String(d.row.donor_id) : "0",
                first_name:
                  cleanText(d.row?.joined_donor_first_name) || "Guest",
                last_name: cleanText(d.row?.joined_donor_last_name),
                email: joinedEmail || null,
              };

        return {
          ...d.row,
          id: String(d.id > 0 ? d.id : d.uid),
          uid: d.uid,
          donor_key: d.canonicalDonorKey,
          campaign_id: d.campaignId,
          campaign: campaignObj,
          fund: safeParse(d.row?.fund),
          donor: donorObj,
          amount: micro5ToExactNumber(d.amountMicro5),
          gateway_fee: d.row?.gateway_fee ?? 0,
          platform_fee: d.row?.platform_fee ?? 0,
          net_amount: micro5ToExactNumber(d.netMicro5),
          net_amount_exact: micro5ToFixed5String(d.netMicro5),
          status: "completed",
          payment_method: safeParse(d.row?.payment_method),
          is_anonymous: d.isAnonymous,
          is_manual: d.isManual,
          created_at: d.createdAt,
          updated_at: d.updatedAt,
        };
      });
  };

  switch (requestedType) {
    case "metrics":
      return buildMetrics();
    case "revenue-chart":
      return buildRevenueChart();
    case "revenue-breakdown":
      return buildRevenueBreakdown();
    case "donor-over-time":
      return buildDonorOverTime();
    case "top-campaigns":
      return buildTopCampaigns();
    case "top-donors":
      return buildTopDonors();
    case "recent-contributions":
      return buildRecentContributions();
    case "role-analytics":
    default: {
      // Include both the 7 WP-compatible sections AND hydrated `campaigns` + `donations`
      const hydratedDonations = preparedDonations.map((d) => {
        const camp = campaignsMap.get(d.campaignId) ?? {};
        const joinedEmail =
          normalizeServerDonorEmail(d.row?.joined_donor_email) ||
          normalizeServerDonorEmail(d.row?.joined_user_email);
        const donorObj =
          d.parsedDonor &&
          typeof d.parsedDonor === "object" &&
          !Array.isArray(d.parsedDonor)
            ? joinedEmail && !d.parsedDonor.email
              ? { ...d.parsedDonor, email: joinedEmail }
              : d.parsedDonor
            : d.row?.donor_id && joinedEmail
              ? { id: d.row.donor_id, email: joinedEmail }
              : d.parsedDonor;

        return {
          id: d.id > 0 ? d.id : d.uid,
          uid: d.uid,
          donor_key: d.canonicalDonorKey,
          campaign_id: d.campaignId,
          campaign_title: camp?.title || null,
          campaign_goal: Number(camp?.goal_amount || 0),
          donor_id: d.row?.donor_id ?? 0,
          donor: donorObj,
          amount: micro5ToExactNumber(d.amountMicro5),
          gateway_fee: d.row?.gateway_fee ?? 0,
          platform_fee: d.row?.platform_fee ?? 0,
          net_amount: micro5ToExactNumber(d.netMicro5),
          net_amount_exact: micro5ToFixed5String(d.netMicro5),
          status: "completed",
          payment_status: d.row?.payment_status || "paid",
          is_anonymous: d.isAnonymous,
          created_at: d.createdAt,
        };
      });

      return {
        metrics: buildMetrics(),
        revenue_chart: buildRevenueChart(),
        revenue_breakdown: buildRevenueBreakdown(),
        donor_over_time: buildDonorOverTime(),
        top_campaigns: buildTopCampaigns(),
        top_donors: buildTopDonors(),
        recent_contributions: buildRecentContributions(),
        campaigns: campaignsList,
        donations: hydratedDonations,
      };
    }
  }
}

async function getEdgeEnv(): Promise<{ db: any; kv: KVNamespace | null }> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    const typed = env as Record<string, any> | undefined;
    return {
      db: typed?.growfund_db ?? null,
      kv: (typed?.HIILBOX_CACHE as KVNamespace | undefined) ?? null,
    };
  } catch {
    return { db: null, kv: null };
  }
}

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const strippedPrefix = base64.replace(/^data:[^,]+,/, "");
  const cleaned = strippedPrefix.replace(/\s+/g, "");
  const binaryString = atob(cleaned);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function buildWithdrawalMultipartBody(params: {
  withdrawalRequestId: number | string;
  action: string;
  fileBytes: Uint8Array;
  fileName: string;
  mimeType: string;
}): { body: ArrayBuffer; contentType: string } {
  const boundary =
    "----HiilBoxBoundary" +
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 10);
  const encoder = new TextEncoder();
  const safeName = params.fileName.replace(/[\r\n"]/g, "_") || "invoice.png";
  const safeMime = params.mimeType || "application/octet-stream";

  const preamble = encoder.encode(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="withdrawal_request_id"\r\n\r\n` +
      `${params.withdrawalRequestId}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="action"\r\n\r\n` +
      `${params.action}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="attachment"; filename="${safeName}"\r\n` +
      `Content-Type: ${safeMime}\r\n\r\n`
  );
  const epilogue = encoder.encode(`\r\n--${boundary}--\r\n`);

  const combined = new Uint8Array(
    preamble.byteLength + params.fileBytes.byteLength + epilogue.byteLength
  );
  combined.set(preamble, 0);
  combined.set(params.fileBytes, preamble.byteLength);
  combined.set(epilogue, preamble.byteLength + params.fileBytes.byteLength);

  return {
    body: toExactArrayBuffer(combined),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

async function proxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
  method: "GET" | "POST" | "DELETE"
) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  if (dashboardRole(auth.user) !== "admin") {
    return NextResponse.json(
      {
        success: false,
        message: "Forbidden.",
      },
      { status: 403 }
    );
  }

  const { path } = await context.params;
  const backendPath = (path || []).join("/");
  if (!backendPath || !ALLOWED.some((pattern) => pattern.test(backendPath))) {
    return NextResponse.json(
      { success: false, message: "Unsupported admin endpoint." },
      { status: 404 }
    );
  }

  const { db, kv } = await getEdgeEnv();
  const bypassD1 = req.nextUrl.searchParams.get("bypass_d1") === "1";

  // Pre-read JSON text body once if POST /analytics so D1 and WP fallback can share it safely
  const preReadAnalyticsBodyText =
    method === "POST" && backendPath === "analytics"
      ? await req.text().catch(() => "")
      : null;

  // =========================================================
  // ⚡ D1 INTERCEPT 0: STALE RECORDS AUDIT & CLEANUP MANAGER
  // =========================================================
  if (
    backendPath === "d1-stale-records" ||
    backendPath.startsWith("d1-stale-records/")
  ) {
    return handleAdminStaleRecordsRequest({
      req,
      method,
      backendPath,
      db,
      kv,
      apiBase,
      userAuthorization: auth.authorization,
      getSystemToken,
      growfundJson,
    });
  }

  // =========================================================
  // ⚡ D1 INTERCEPT 1: ADMIN DONATION DETAIL (`donations/:id`)
  // =========================================================
  const donationDetailMatch = backendPath.match(/^donations\/(\d+)$/);

  if (method === "GET" && donationDetailMatch && db && !bypassD1) {
    try {
      const donationId = Number(donationDetailMatch[1]);

      if (Number.isSafeInteger(donationId) && donationId > 0) {
        const donationStmt = db
          .prepare(`
            SELECT
              d.*,
              c.title AS joined_campaign_title,
              c.slug AS joined_campaign_slug,
              c.status AS joined_campaign_status,
              c.images AS joined_campaign_images,
              c.start_date AS joined_campaign_start_date,
              c.goal_amount AS joined_campaign_goal_amount,
              c.fund_raised AS joined_campaign_fund_raised,
              c.author AS joined_campaign_author,
              c.fundraiser AS joined_campaign_fundraiser,
              dn.first_name AS joined_donor_first_name,
              dn.last_name AS joined_donor_last_name,
              dn.email AS joined_donor_email,
              dn.phone AS joined_donor_phone,
              dn.is_verified AS joined_donor_is_verified,
              dn.billing_address AS joined_donor_billing_address
            FROM donations d
            LEFT JOIN campaigns c ON d.campaign_id = c.id
            LEFT JOIN donors dn ON d.donor_id > 0 AND d.donor_id = dn.id
            WHERE d.id = ?
            LIMIT 1
          `)
          .bind(donationId);

        const activityStmt = db
          .prepare(`
            SELECT a.*, c.title AS campaign_title, c.slug AS campaign_slug
            FROM activities a
            LEFT JOIN campaigns c ON a.campaign_id = c.id
            WHERE a.donation_id = ?
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT 100
          `)
          .bind(donationId);

        const [donationRes, activityRes] = await db.batch([
          donationStmt,
          activityStmt,
        ]);
        const row = donationRes?.results?.[0];

        if (row) {
          const parsedCampaign = safeParse(row.campaign);
          const joinedImages = safeParse(row.joined_campaign_images);
          const joinedAuthor = safeParse(row.joined_campaign_author);
          const joinedFundraiser = safeParse(row.joined_campaign_fundraiser);

          const baseCampaign =
            parsedCampaign && typeof parsedCampaign === "object"
              ? parsedCampaign
              : {};

          const campaign =
            row.campaign_id || Object.keys(baseCampaign).length > 0
              ? {
                  ...baseCampaign,
                  id: baseCampaign.id ?? row.campaign_id,
                  title:
                    baseCampaign.title ||
                    row.joined_campaign_title ||
                    `Campaign #${row.campaign_id}`,
                  slug: baseCampaign.slug || row.joined_campaign_slug || "",
                  status:
                    baseCampaign.status ||
                    row.joined_campaign_status ||
                    "published",
                  images:
                    Array.isArray(baseCampaign.images) &&
                    baseCampaign.images.length > 0
                      ? baseCampaign.images
                      : Array.isArray(joinedImages)
                        ? joinedImages
                        : [],
                  start_date:
                    baseCampaign.start_date ??
                    row.joined_campaign_start_date ??
                    null,
                  goal_amount: Number(
                    row.joined_campaign_goal_amount ??
                      baseCampaign.goal_amount ??
                      0
                  ),
                  fund_raised: Number(
                    row.joined_campaign_fund_raised ??
                      baseCampaign.fund_raised ??
                      0
                  ),
                  author: baseCampaign.author ?? joinedAuthor ?? null,
                  fundraiser:
                    baseCampaign.fundraiser ?? joinedFundraiser ?? null,
                }
              : null;

          const parsedDonor = safeParse(row.donor);
          const hasRegisteredJoin = Number(row.donor_id || 0) > 0;
          const donorObj =
            parsedDonor && typeof parsedDonor === "object"
              ? {
                  ...parsedDonor,
                  first_name:
                    parsedDonor.first_name ??
                    (hasRegisteredJoin ? row.joined_donor_first_name : null),
                  last_name:
                    parsedDonor.last_name ??
                    (hasRegisteredJoin ? row.joined_donor_last_name : null),
                  email:
                    parsedDonor.email ??
                    (hasRegisteredJoin ? row.joined_donor_email : null),
                  phone:
                    parsedDonor.phone ??
                    (hasRegisteredJoin ? row.joined_donor_phone : null),
                  is_verified:
                    parsedDonor.is_verified !== undefined &&
                    parsedDonor.is_verified !== null
                      ? isTruthyFlag(parsedDonor.is_verified)
                      : hasRegisteredJoin &&
                          row.joined_donor_is_verified !== null &&
                          row.joined_donor_is_verified !== undefined
                        ? isTruthyFlag(row.joined_donor_is_verified)
                        : false,
                  billing_address:
                    parsedDonor.billing_address !== undefined &&
                    parsedDonor.billing_address !== null
                      ? parsedDonor.billing_address
                      : hasRegisteredJoin
                        ? safeParse(row.joined_donor_billing_address) ?? null
                        : null,
                }
              : hasRegisteredJoin
                ? {
                    id: String(row.donor_id),
                    first_name: row.joined_donor_first_name ?? "",
                    last_name: row.joined_donor_last_name ?? "",
                    email: row.joined_donor_email ?? null,
                    phone: row.joined_donor_phone ?? null,
                    is_verified: isTruthyFlag(row.joined_donor_is_verified),
                    billing_address:
                      safeParse(row.joined_donor_billing_address) ?? null,
                  }
                : null;

          const activities = (activityRes?.results || []).map((act: any) => ({
            ...act,
            data: safeParse(act.data),
            meta: safeParse(act.meta),
            campaign_title: act.campaign_title || null,
          }));

          const donation = {
            ...row,
            campaign,
            donor: donorObj,
            fund: safeParse(row.fund),
            payment_method: safeParse(row.payment_method),
            is_anonymous: isTruthyFlag(row.is_anonymous),
            is_manual: isTruthyFlag(row.is_manual),
            activities,
          };

          return NextResponse.json(
            {
              success: true,
              data: donation,
              activities,
            },
            {
              status: 200,
              headers: D1_EDGE_HEADERS,
            }
          );
        }
      }
    } catch (error) {
      console.error("D1 DONATION DETAIL FAILED, FALLING BACK TO WP:", error);
    }
  }

  // =========================================================
  // ⚡ D1 INTERCEPT 2A: ADMIN CAMPAIGN DETAIL (`campaigns/:id`)
  // =========================================================
  const campaignDetailMatch = backendPath.match(/^campaigns\/(\d+)$/);

  if (method === "GET" && campaignDetailMatch && db && !bypassD1) {
    try {
      const campaignId = Number(campaignDetailMatch[1]);

      if (Number.isSafeInteger(campaignId) && campaignId > 0) {
        const row = await db
          .prepare(`SELECT * FROM campaigns WHERE id = ? LIMIT 1`)
          .bind(campaignId)
          .first();

        if (row) {
          const hydratedCampaign = {
            ...row,
            images: safeParse(row.images) ?? [],
            video: safeParse(row.video),
            tags: safeParse(row.tags) ?? [],
            collaborators: safeParse(row.collaborators) ?? [],
            rewards: safeParse(row.rewards) ?? [],
            tribute_options: safeParse(row.tribute_options) ?? [],
            author: safeParse(row.author),
            fundraiser: safeParse(row.fundraiser),
            suggested_options: safeParse(row.suggested_options) ?? [],
            default_fund: safeParse(row.default_fund),
            fund_choices: safeParse(row.fund_choices) ?? [],
            faqs: safeParse(row.faqs) ?? [],
            is_featured: isTruthyFlag(row.is_featured),
            has_goal: isTruthyFlag(row.has_goal),
            is_paused: isTruthyFlag(row.is_paused),
            is_hidden: isTruthyFlag(row.is_hidden),
            is_launched: isTruthyFlag(row.is_launched),
            is_ended: isTruthyFlag(row.is_ended),
            allow_custom_donation: isTruthyFlag(row.allow_custom_donation),
            has_tribute: isTruthyFlag(row.has_tribute),
          };

          return NextResponse.json(
            {
              success: true,
              data: hydratedCampaign,
            },
            {
              status: 200,
              headers: D1_EDGE_HEADERS,
            }
          );
        }
      }
    } catch (error) {
      console.error("D1 CAMPAIGN DETAIL FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ===================================================================
  // ⚡ D1 INTERCEPT 2B: ADMIN CAMPAIGN OVERVIEW (`campaigns/:id/overview`)
  // ===================================================================
  const campaignOverviewMatch = backendPath.match(
    /^campaigns\/(\d+)\/overview$/
  );

  if (method === "GET" && campaignOverviewMatch && db && !bypassD1) {
    try {
      const campaignId = Number(campaignOverviewMatch[1]);

      if (Number.isSafeInteger(campaignId) && campaignId > 0) {
        const sp = req.nextUrl.searchParams;
        const allDates = sp.get("all_dates") === "1";
        const requestedStart = sp.get("start_date")?.trim() || "";
        const requestedEnd = sp.get("end_date")?.trim() || "";

        const [campaignRes, donationsRes] = await db.batch([
          db
            .prepare(`
              SELECT
                id, title, slug, images, is_featured, category, sub_category,
                start_date, end_date, location, status, has_goal, goal_type,
                goal_amount, number_of_contributors, number_of_contributions,
                is_paused, is_hidden, author, fundraiser, is_launched, is_ended,
                fund_raised, preview_url
              FROM campaigns
              WHERE id = ?
              LIMIT 1
            `)
            .bind(campaignId),
          db
            .prepare(`
              SELECT
                d.id, d.uid, d.transaction_id, d.campaign_id, d.donor_id, d.donor,
                d.amount, d.gateway_fee, d.platform_fee, d.tip_amount,
                d.status, d.payment_status, d.payment_method, d.is_anonymous, d.is_manual,
                d.created_at,
                dn.email AS joined_donor_email,
                u.email AS joined_user_email
              FROM donations d
              LEFT JOIN donors dn ON d.donor_id > 0 AND d.donor_id = dn.id
              LEFT JOIN users u ON d.donor_id > 0 AND d.donor_id = u.id
              WHERE d.campaign_id = ?
                AND LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed')
              ORDER BY d.created_at DESC, d.id DESC
            `)
            .bind(campaignId),
        ]);

        const campaignRow = campaignRes?.results?.[0];

        if (campaignRow) {
          const filterStart =
            !allDates && /^\d{4}-\d{2}-\d{2}$/.test(requestedStart)
              ? requestedStart
              : "";
          const filterEnd =
            !allDates && /^\d{4}-\d{2}-\d{2}$/.test(requestedEnd)
              ? requestedEnd
              : "";
          const hasDateBounds = Boolean(filterStart || filterEnd);

          const rawDonations = donationsRes?.results || [];
          const parsedRows = rawDonations.map((row: any) => ({
            row,
            parsedDonor: safeParse(row.donor),
            isCompleted: isPaidDonationRow(row),
          }));

          const resolveDonorKey = buildServerDonorKeyResolver(
            parsedRows.filter((entry: any) => entry.isCompleted)
          );

          let amountsTotalMicro5 = 0;
          let gatewayFeeTotalMicro5 = 0;
          let platformFeeTotalMicro5 = 0;
          let paidCount = 0;
          let earliestPaidYmd: string | null = null;
          const uniqueDonors = new Set<string>();
          const allPaidItems: ServerPaidItem[] = [];
          const rangePaidItems: ServerPaidItem[] = [];

          const hydratedDonations = parsedRows.map(
            (
              entry: { row: any; parsedDonor: any; isCompleted: boolean },
              idx: number
            ) => {
              const { row, parsedDonor, isCompleted } = entry;
              const amountMicro5 = toAmountMicro5(row.amount);
              const { gatewayFeeMicro5, platformFeeMicro5 } =
                resolveRowFeesMicro5(row);
              const processingFeesMicro5 = gatewayFeeMicro5 + platformFeeMicro5;
              const rowNetMicro5 = Math.max(
                0,
                amountMicro5 - processingFeesMicro5
              );

              if (isCompleted) {
                const donorKey = resolveDonorKey(row, parsedDonor, idx);
                const ymd = extractYmd(row.created_at);

                if (ymd) {
                  const paidItem: ServerPaidItem = {
                    ymd,
                    donorKey,
                    amountMicro5,
                    gatewayFeeMicro5,
                    platformFeeMicro5,
                  };

                  allPaidItems.push(paidItem);
                  if (!earliestPaidYmd || ymd < earliestPaidYmd) {
                    earliestPaidYmd = ymd;
                  }

                  if (
                    (!filterStart || ymd >= filterStart) &&
                    (!filterEnd || ymd <= filterEnd)
                  ) {
                    amountsTotalMicro5 += amountMicro5;
                    gatewayFeeTotalMicro5 += gatewayFeeMicro5;
                    platformFeeTotalMicro5 += platformFeeMicro5;
                    paidCount += 1;
                    uniqueDonors.add(donorKey);
                    rangePaidItems.push(paidItem);
                  }
                } else if (!hasDateBounds) {
                  amountsTotalMicro5 += amountMicro5;
                  gatewayFeeTotalMicro5 += gatewayFeeMicro5;
                  platformFeeTotalMicro5 += platformFeeMicro5;
                  paidCount += 1;
                  uniqueDonors.add(donorKey);
                }
              }

              return {
                ...row,
                amount: micro5ToExactNumber(amountMicro5),
                gateway_fee: row.gateway_fee ?? 0,
                platform_fee: row.platform_fee ?? 0,
                tip_amount: row.tip_amount ?? 0,
                processing_fees: micro5ToExactNumber(processingFeesMicro5),
                net_amount: micro5ToExactNumber(rowNetMicro5),
                donor: parsedDonor,
                payment_method: safeParse(row.payment_method),
                is_anonymous: isTruthyFlag(row.is_anonymous),
                is_manual: isTruthyFlag(row.is_manual),
              };
            }
          );

          const hydratedCampaign = {
            ...campaignRow,
            images: safeParse(campaignRow.images) ?? [],
            author: safeParse(campaignRow.author),
            fundraiser: safeParse(campaignRow.fundraiser),
            is_featured: isTruthyFlag(campaignRow.is_featured),
            has_goal: isTruthyFlag(campaignRow.has_goal),
            is_paused: isTruthyFlag(campaignRow.is_paused),
            is_hidden: isTruthyFlag(campaignRow.is_hidden),
            is_launched: isTruthyFlag(campaignRow.is_launched),
            is_ended: isTruthyFlag(campaignRow.is_ended),
            ...(!hasDateBounds
              ? {
                  number_of_contributors: uniqueDonors.size,
                  number_of_contributions: paidCount,
                }
              : {}),
          };

          const todayYmd = new Date().toISOString().slice(0, 10);
          const campaignStartYmd = extractYmd(campaignRow.start_date);
          const defaultYearStartYmd = `${new Date().getUTCFullYear()}-01-01`;

          const effectiveStart =
            filterStart ||
            earliestPaidYmd ||
            (campaignStartYmd && campaignStartYmd <= todayYmd
              ? campaignStartYmd
              : defaultYearStartYmd);
          const effectiveEnd = filterEnd || todayYmd;

          const processingFeesTotalMicro5 =
            gatewayFeeTotalMicro5 + platformFeeTotalMicro5;
          const netDonationTotalMicro5 = Math.max(
            0,
            amountsTotalMicro5 - processingFeesTotalMicro5
          );

          const totalDonation = micro5ToExactNumber(amountsTotalMicro5);
          const gatewayFeeTotal = micro5ToExactNumber(gatewayFeeTotalMicro5);
          const platformFeeTotal = micro5ToExactNumber(platformFeeTotalMicro5);
          const processingFeesTotal = micro5ToExactNumber(
            processingFeesTotalMicro5
          );
          const netDonation = micro5ToExactNumber(netDonationTotalMicro5);
          const netDonationExact = micro5ToFixed5String(netDonationTotalMicro5);
          const averageDonation =
            paidCount > 0 ? totalDonation / paidCount : 0;

          const revenueChartData = buildRevenueChartSeries(
            allPaidItems,
            effectiveStart,
            effectiveEnd
          );
          const revenueBreakdown = buildRevenueBreakdownRows(
            rangePaidItems,
            effectiveStart,
            effectiveEnd
          );

          return NextResponse.json(
            {
              success: true,
              data: {
                campaign_id: campaignId,
                currency: "USD",
                start_date: filterStart || effectiveStart,
                end_date: filterEnd || effectiveEnd,
                donations: paidCount,
                donation_count: paidCount,
                total_donations: paidCount,
                total_donation: totalDonation,
                gateway_fee: gatewayFeeTotal,
                platform_fee: platformFeeTotal,
                processing_fees: processingFeesTotal,
                net_donation: netDonation,
                net_donation_exact: netDonationExact,
                average_donation: averageDonation,
                total_donors: uniqueDonors.size,
                metrics: {
                  total_donation: totalDonation,
                  gateway_fee: gatewayFeeTotal,
                  platform_fee: platformFeeTotal,
                  processing_fees: processingFeesTotal,
                  net_donation: netDonationExact,
                  average_donation: averageDonation,
                  total_donors: uniqueDonors.size,
                  total_donations: paidCount,
                },
                revenue_chart_data: revenueChartData,
                revenue_breakdown: revenueBreakdown,
                campaign: hydratedCampaign,
                donation_rows: hydratedDonations,
              },
            },
            {
              status: 200,
              headers: D1_EDGE_HEADERS,
            }
          );
        }
      }
    } catch (error) {
      console.error(
        "🔥 D1 CAMPAIGN OVERVIEW INTERCEPT FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }

  // ==========================================
  // ⚡ D1 INTERCEPT 3: ADMIN CAMPAIGNS LIST
  // ==========================================
  if (method === "GET" && backendPath === "campaigns" && db && !bypassD1) {
    try {
      const sp = req.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(
        1000,
        Math.max(1, Number(sp.get("per_page") || 100))
      );
      const offset = (page - 1) * perPage;

      const status = sp.get("status")?.trim().toLowerCase();
      const search = sp.get("search")?.trim();
      const fundraiserId = Number(sp.get("fundraiser_id") || 0);
      const startDate = sp.get("start_date")?.trim();
      const endDate = sp.get("end_date")?.trim();

      const conditions: string[] = [];
      const bindings: any[] = [];

      if (status && status !== "all") {
        if (status === "trash" || status === "trashed") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) IN ('trash', 'trashed')`
          );
        } else if (status === "end" || status === "ended") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) NOT IN ('trash', 'trashed') AND COALESCE(c.is_ended, 0) = 1`
          );
        } else if (status === "hide" || status === "hidden") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) NOT IN ('trash', 'trashed') AND COALESCE(c.is_hidden, 0) = 1`
          );
        } else if (status === "visible") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) NOT IN ('trash', 'trashed') AND COALESCE(c.is_hidden, 0) = 0`
          );
        } else if (status === "pause" || status === "paused") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) NOT IN ('trash', 'trashed') AND COALESCE(c.is_paused, 0) = 1`
          );
        } else if (status === "resume" || status === "resumed") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) NOT IN ('trash', 'trashed') AND COALESCE(c.is_paused, 0) = 0`
          );
        } else if (status === "pending") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) IN ('pending', 'review', 'submitted', 'awaiting_review', 'inactive')`
          );
        } else if (status === "declined") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) IN ('declined', 'denied', 'rejected')`
          );
        } else if (status === "cancelled" || status === "canceled") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) IN ('cancelled', 'canceled')`
          );
        } else if (status === "completed" || status === "complete") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) IN ('completed', 'complete')`
          );
        } else if (status === "funded") {
          conditions.push(`LOWER(COALESCE(c.status, '')) = 'funded'`);
        } else if (status === "published") {
          conditions.push(
            `LOWER(COALESCE(c.status, '')) IN ('published', 'publish', 'active', 'approved', 'launched')`
          );
        } else {
          conditions.push(`LOWER(COALESCE(c.status, '')) = ?`);
          bindings.push(status);
        }
      } else {
        conditions.push(
          `LOWER(COALESCE(c.status, '')) NOT IN ('trash', 'trashed')`
        );
      }

      if (fundraiserId > 0) {
        conditions.push(`CAST(COALESCE(
          NULLIF(json_extract(c.fundraiser, '$.id'), ''),
          NULLIF(json_extract(c.author, '$.id'), '')
        ) AS INTEGER) = ?`);
        bindings.push(fundraiserId);
      }

      if (search) {
        const like = `%${search}%`;
        conditions.push(
          `(CAST(c.id AS TEXT) LIKE ? OR COALESCE(c.title, '') LIKE ? OR COALESCE(c.slug, '') LIKE ?)`
        );
        bindings.push(like, like, like);
      }

      appendDateRange(conditions, bindings, "c.start_date", startDate, endDate);

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const countStmt = db
        .prepare(`SELECT COUNT(*) as total FROM campaigns c ${whereClause}`)
        .bind(...bindings);

      const rowsStmt = db
        .prepare(`
          SELECT
            c.id,
            c.title,
            c.slug,
            c.images,
            c.is_featured,
            c.category,
            c.sub_category,
            c.start_date,
            c.end_date,
            c.location,
            c.status,
            c.has_goal,
            c.goal_type,
            c.goal_amount,
            c.number_of_contributors,
            c.number_of_contributions,
            c.is_backed,
            c.is_paused,
            c.is_hidden,
            c.last_decline_reason,
            c.author,
            c.fundraiser,
            c.is_launched,
            c.is_ended,
            c.fund_raised,
            c.preview_url,
            COALESCE(dc.paid_donations_count, 0) AS paid_donations_count
          FROM campaigns c
          LEFT JOIN (
            SELECT
              campaign_id,
              COUNT(*) AS paid_donations_count
            FROM donations
            WHERE ${completedDonationSqlPredicate()}
            GROUP BY campaign_id
          ) dc ON dc.campaign_id = c.id
          ${whereClause}
          ORDER BY c.id DESC
          LIMIT ? OFFSET ?
        `)
        .bind(...bindings, perPage, offset);

      const [countRes, rowsRes] = await db.batch([countStmt, rowsStmt]);
      const total = Number(countRes?.results?.[0]?.total || 0);
      const results = rowsRes?.results || [];

      const hydrated = results.map((row: any) => {
        const paidCount = Number(row.paid_donations_count ?? 0);
        return {
          ...row,
          images: safeParse(row.images) ?? [],
          author: safeParse(row.author),
          fundraiser: safeParse(row.fundraiser),
          paid_donations_count: paidCount,
          donations_count: paidCount,
        };
      });

      const pageMeta = {
        page,
        current_page: page,
        per_page: perPage,
        total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
        last_page: Math.max(1, Math.ceil(total / perPage)),
      };

      return NextResponse.json(
        {
          success: true,
          data: hydrated,
          total,
          pagination: pageMeta,
          paginated: pageMeta,
        },
        {
          status: 200,
          headers: D1_EDGE_HEADERS,
        }
      );
    } catch (error) {
      console.error("🔥 D1 CAMPAIGNS INTERCEPT CRASHED:", error);
    }
  }

  // =========================================================
  // ⚡ D1 INTERCEPT 4: CAMPAIGN UPDATES (`campaign_updates`)
  // =========================================================
  if (
    method === "GET" &&
    backendPath === "campaign/updates/paginated" &&
    db &&
    !bypassD1
  ) {
    try {
      const sp = req.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(
        200,
        Math.max(1, Number(sp.get("per_page") || 50))
      );
      const offset = (page - 1) * perPage;
      const campaignId = Number(sp.get("campaign_id") || 0);

      const conditions: string[] = [];
      const bindings: any[] = [];

      if (campaignId > 0) {
        conditions.push(`campaign_id = ?`);
        bindings.push(campaignId);
      }

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const [countRes, rowsRes] = await db.batch([
        db
          .prepare(
            `SELECT COUNT(*) as total FROM campaign_updates ${whereClause}`
          )
          .bind(...bindings),
        db
          .prepare(
            `SELECT * FROM campaign_updates ${whereClause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
          )
          .bind(...bindings, perPage, offset),
      ]);

      const total = Number(countRes?.results?.[0]?.total || 0);
      const hydrated = (rowsRes?.results || []).map((row: any) => ({
        ...row,
        image: safeParse(row.image) ?? [],
        created_by_image: safeParse(row.created_by_image),
        author_name: row.created_by_name || "",
      }));

      const pageMeta = {
        page,
        current_page: page,
        per_page: perPage,
        total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
        last_page: Math.max(1, Math.ceil(total / perPage)),
      };

      return NextResponse.json(
        {
          success: true,
          data: hydrated,
          total,
          pagination: pageMeta,
          paginated: pageMeta,
        },
        {
          status: 200,
          headers: D1_EDGE_HEADERS,
        }
      );
    } catch (error) {
      console.error(
        "🔥 D1 CAMPAIGN UPDATES INTERCEPT FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }

  const campaignUpdateDetailMatch = backendPath.match(
    /^campaign\/update\/(\d+)\/detail$/
  );
  if (method === "GET" && campaignUpdateDetailMatch && db && !bypassD1) {
    try {
      const updateId = Number(campaignUpdateDetailMatch[1]);
      if (Number.isSafeInteger(updateId) && updateId > 0) {
        const row = await db
          .prepare(`SELECT * FROM campaign_updates WHERE id = ? LIMIT 1`)
          .bind(updateId)
          .first();

        if (row) {
          return NextResponse.json(
            {
              success: true,
              data: {
                ...row,
                image: safeParse(row.image) ?? [],
                created_by_image: safeParse(row.created_by_image),
                author_name: row.created_by_name || "",
              },
            },
            {
              status: 200,
              headers: D1_EDGE_HEADERS,
            }
          );
        }
      }
    } catch (error) {
      console.error(
        "🔥 D1 CAMPAIGN UPDATE DETAIL FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }

  // ==========================================
  // ⚡ D1 INTERCEPT 5: ADMIN DONATIONS
  // ==========================================
  if (
    method === "GET" &&
    backendPath === "donations/paginated" &&
    db &&
    !bypassD1
  ) {
    try {
      const sp = req.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(
        1000,
        Math.max(1, Number(sp.get("per_page") || 10))
      );
      const offset = (page - 1) * perPage;

      const statusRaw = sp.get("status")?.trim().toLowerCase() || "";
      const campaignId = sp.get("campaign_id")?.trim();
      const campaignIdsRaw = sp.get("campaign_ids")?.trim();
      const fundraiserId = Number(sp.get("fundraiser_id") || 0);
      const userId = Number(sp.get("user_id") || sp.get("donor_id") || 0);
      const donorEmailParam = sp.get("donor_email")?.trim().toLowerCase() || "";
      const rawSearch = sp.get("search")?.trim();
      const search = rawSearch
        ? rawSearch.replace(/\bslsh\b/gi, "SOS")
        : undefined;
      const startDate = sp.get("start_date")?.trim();
      const endDate = sp.get("end_date")?.trim();
      const includeSummary =
        sp.get("include_summary") === "1" ||
        (perPage > 1 && sp.get("include_summary") !== "0");

      const statusConditions: string[] = [];
      const statusBindings: any[] = [];

      if (statusRaw && statusRaw !== "all") {
        const requestedStatuses = statusRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);

        if (
          requestedStatuses.length === 1 &&
          (requestedStatuses[0] === "trash" ||
            requestedStatuses[0] === "trashed")
        ) {
          statusConditions.push(
            `LOWER(COALESCE(d.status, '')) IN ('trash', 'trashed')`
          );
        } else {
          const statusList = requestedStatuses.filter(
            (st) => st !== "trash" && st !== "trashed"
          );

          if (statusList.length > 0) {
            const placeholders = statusList.map(() => "?").join(",");
            statusConditions.push(`
              LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed')
              AND LOWER(COALESCE(d.status, '')) IN (${placeholders})
            `);
            statusBindings.push(...statusList);
          } else {
            statusConditions.push(
              `LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed')`
            );
          }
        }
      } else {
        statusConditions.push(
          `LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed')`
        );
      }

      const baseConditions: string[] = [];
      const baseBindings: any[] = [];

      if (campaignIdsRaw) {
        const ids = campaignIdsRaw
          .split(",")
          .map((v) => Number(v.trim()))
          .filter((n) => Number.isFinite(n) && n > 0);
        if (ids.length > 0) {
          baseConditions.push(
            `d.campaign_id IN (${ids.map(() => "?").join(",")})`
          );
          baseBindings.push(...ids);
        } else {
          baseConditions.push(`1 = 0`);
        }
      } else if (campaignId && Number(campaignId) > 0) {
        baseConditions.push(`d.campaign_id = ?`);
        baseBindings.push(Number(campaignId));
      } else if (fundraiserId > 0) {
        baseConditions.push(`
          d.campaign_id IN (
            SELECT id FROM campaigns
            WHERE LOWER(COALESCE(status, '')) NOT IN ('trash', 'trashed')
              AND CAST(COALESCE(
                NULLIF(json_extract(fundraiser, '$.id'), ''),
                NULLIF(json_extract(author, '$.id'), '')
              ) AS INTEGER) = ?
          )
        `);
        baseBindings.push(fundraiserId);
      }

      if (userId > 0 || donorEmailParam) {
        const donorOrParts: string[] = [];

        if (userId > 0) {
          donorOrParts.push(`d.donor_id = ?`);
          donorOrParts.push(`
            CAST(COALESCE(
              NULLIF(json_extract(d.donor, '$.id'), ''),
              NULLIF(json_extract(d.donor, '$.ID'), ''),
              NULLIF(json_extract(d.donor, '$.user_id'), '')
            ) AS INTEGER) = ?
          `);
          baseBindings.push(userId, userId);

          if (!donorEmailParam) {
            donorOrParts.push(`
              LOWER(TRIM(COALESCE(
                NULLIF(json_extract(d.donor, '$.email'), ''),
                NULLIF(json_extract(d.donor, '$.user_email'), '')
              ))) = (SELECT LOWER(TRIM(email)) FROM donors WHERE id = ? LIMIT 1)
            `);
            baseBindings.push(userId);
          }
        }

        if (donorEmailParam) {
          donorOrParts.push(`
            LOWER(TRIM(COALESCE(
              NULLIF(json_extract(d.donor, '$.email'), ''),
              NULLIF(json_extract(d.donor, '$.user_email'), '')
            ))) = ?
          `);
          baseBindings.push(donorEmailParam);
        }

        baseConditions.push(`(${donorOrParts.join(" OR ")})`);
      }

      if (search) {
        const like = `%${search}%`;
        baseConditions.push(`(
          CAST(d.id AS TEXT) LIKE ? OR
          COALESCE(d.uid, '') LIKE ? OR
          COALESCE(d.transaction_id, '') LIKE ? OR
          COALESCE(d.original_currency, '') LIKE ? OR
          CAST(COALESCE(d.original_donation_amount, '') AS TEXT) LIKE ? OR
          COALESCE(d.donor, '') LIKE ? OR
          COALESCE(d.campaign, '') LIKE ? OR
          COALESCE(c.title, '') LIKE ?
        )`);
        baseBindings.push(like, like, like, like, like, like, like, like);
      }

      appendDateRange(
        baseConditions,
        baseBindings,
        "d.created_at",
        startDate,
        endDate
      );

      const allConditions = [...statusConditions, ...baseConditions];
      const allBindings = [...statusBindings, ...baseBindings];

      const whereClause =
        allConditions.length > 0
          ? `WHERE ${allConditions.join(" AND ")}`
          : "";
      const baseWhereClause =
        baseConditions.length > 0
          ? `WHERE ${baseConditions.join(" AND ")}`
          : "";
      const countJoin = search
        ? `LEFT JOIN campaigns c ON d.campaign_id = c.id`
        : "";

      const statements: any[] = [
        db
          .prepare(
            `SELECT COUNT(*) as total FROM donations d ${countJoin} ${whereClause}`
          )
          .bind(...allBindings),
        db
          .prepare(`
            SELECT
              d.*,
              c.title AS joined_campaign_title,
              c.images AS joined_campaign_images
            FROM donations d
            LEFT JOIN campaigns c ON d.campaign_id = c.id
            ${whereClause}
            ORDER BY d.id DESC
            LIMIT ? OFFSET ?
          `)
          .bind(...allBindings, perPage, offset),
      ];

      if (includeSummary) {
        statements.push(
          db
            .prepare(`
              SELECT
                COALESCE(SUM(CASE WHEN LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed') THEN 1 ELSE 0 END), 0) AS all_count,
                COALESCE(SUM(CASE WHEN LOWER(COALESCE(d.status, '')) = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count,
                COALESCE(SUM(CASE WHEN LOWER(COALESCE(d.status, '')) = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
                COALESCE(SUM(CASE WHEN LOWER(COALESCE(d.status, '')) = 'failed' THEN 1 ELSE 0 END), 0) AS failed_count
              FROM donations d
              ${countJoin}
              ${baseWhereClause}
            `)
            .bind(...baseBindings)
        );
      }

      const batchResults = await db.batch(statements);
      const total = Number(batchResults[0]?.results?.[0]?.total || 0);
      const results = batchResults[1]?.results || [];
      const summaryRow = includeSummary ? batchResults[2]?.results?.[0] : null;

      const hydrated = results.map((row: any) => {
        const parsedCampaign = safeParse(row.campaign);
        const joinedImages = safeParse(row.joined_campaign_images);

        const campaignObj =
          parsedCampaign && typeof parsedCampaign === "object"
            ? parsedCampaign
            : row.campaign_id
              ? {
                  id: row.campaign_id,
                  title:
                    row.joined_campaign_title || `Campaign #${row.campaign_id}`,
                  images: Array.isArray(joinedImages) ? joinedImages : [],
                }
              : null;

        return {
          ...row,
          campaign: campaignObj,
          donor: safeParse(row.donor),
          fund: safeParse(row.fund),
          payment_method: safeParse(row.payment_method),
        };
      });

      const pageMeta = {
        page,
        current_page: page,
        per_page: perPage,
        total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
        last_page: Math.max(1, Math.ceil(total / perPage)),
      };

      return NextResponse.json(
        {
          success: true,
          data: hydrated,
          total,
          pagination: pageMeta,
          paginated: pageMeta,
          ...(summaryRow
            ? {
                summary: {
                  all: Number(summaryRow.all_count ?? 0),
                  completed: Number(summaryRow.completed_count ?? 0),
                  pending: Number(summaryRow.pending_count ?? 0),
                  failed: Number(summaryRow.failed_count ?? 0),
                },
              }
            : {}),
        },
        {
          status: 200,
          headers: D1_EDGE_HEADERS,
        }
      );
    } catch (error) {
      console.error(
        "🔥 D1 DONATIONS INTERCEPT FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }

  // ==========================================
  // ⚡ D1 INTERCEPT 6: ADMIN WITHDRAWALS
  // ==========================================
  if (
    method === "GET" &&
    backendPath === "fundraiser/withdrawal/requests/paginated" &&
    db &&
    !bypassD1
  ) {
    try {
      const sp = req.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(
        500,
        Math.max(1, Number(sp.get("per_page") || 100))
      );
      const offset = (page - 1) * perPage;

      const status = sp.get("status")?.trim().toLowerCase();
      const search = sp.get("search")?.trim();
      const startDate = sp.get("start_date")?.trim();
      const endDate = sp.get("end_date")?.trim();
      const order =
        sp.get("order")?.trim().toUpperCase() === "ASC" ? "ASC" : "DESC";
      const orderbyRaw =
        sp.get("orderby")?.trim().toLowerCase() || "created_at";
      const orderMap: Record<string, string> = {
        id: "w.id",
        created_at: "w.created_at",
        amount: "w.amount",
        status: "w.status",
      };
      const orderCol = orderMap[orderbyRaw] || "w.created_at";

      const conditions: string[] = [];
      const bindings: any[] = [];

      if (status && status !== "all") {
        conditions.push(`LOWER(COALESCE(w.status, 'pending')) = ?`);
        bindings.push(status);
      }

      if (search) {
        const like = `%${search}%`;
        conditions.push(`(
          CAST(w.id AS TEXT) LIKE ? OR
          CAST(COALESCE(w.fundraiser_id, '') AS TEXT) LIKE ? OR
          COALESCE(w.method, '') LIKE ? OR
          COALESCE(w.fundraiser, '') LIKE ? OR
          COALESCE(f.first_name, '') LIKE ? OR
          COALESCE(f.last_name, '') LIKE ? OR
          COALESCE(f.email, '') LIKE ?
        )`);
        bindings.push(like, like, like, like, like, like, like);
      }

      appendDateRange(conditions, bindings, "w.created_at", startDate, endDate);

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      const countJoin = search
        ? `LEFT JOIN fundraisers f ON w.fundraiser_id = f.id`
        : "";

      const [countRes, rowsRes, summaryRes] = await db.batch([
        db
          .prepare(
            `SELECT COUNT(*) as total FROM withdrawal_requests w ${countJoin} ${whereClause}`
          )
          .bind(...bindings),
        db
          .prepare(`
            SELECT
              w.*,
              f.first_name AS joined_first_name,
              f.last_name AS joined_last_name,
              f.email AS joined_email,
              f.username AS joined_username
            FROM withdrawal_requests w
            LEFT JOIN fundraisers f ON w.fundraiser_id = f.id
            ${whereClause}
            ORDER BY ${orderCol} ${order}, w.id DESC
            LIMIT ? OFFSET ?
          `)
          .bind(...bindings, perPage, offset),
        db.prepare(`
          SELECT
            ROUND(COALESCE(SUM(CASE WHEN LOWER(COALESCE(status, 'pending')) IN ('pending', 'processing', 'review', 'submitted') THEN amount ELSE 0 END), 0), 2) AS total_pending,
            ROUND(COALESCE(SUM(CASE WHEN LOWER(COALESCE(status, 'pending')) IN ('approved', 'paid', 'completed', 'complete', 'success', 'successful') THEN amount ELSE 0 END), 0), 2) AS total_approved,
            COUNT(DISTINCT CASE WHEN LOWER(COALESCE(status, 'pending')) IN ('pending', 'processing', 'review', 'submitted') AND fundraiser_id > 0 THEN fundraiser_id END) AS total_pending_fundraisers
          FROM withdrawal_requests
        `),
      ]);

      const total = Number(countRes?.results?.[0]?.total || 0);
      const summaryRow = summaryRes?.results?.[0] || {};

      const hydratedRows = (rowsRes?.results || []).map((row: any) => {
        const parsedFundraiser = safeParse(row.fundraiser);
        const fundraiserObj =
          parsedFundraiser && typeof parsedFundraiser === "object"
            ? parsedFundraiser
            : row.fundraiser_id
              ? {
                  id: row.fundraiser_id,
                  first_name: row.joined_first_name || "",
                  last_name: row.joined_last_name || "",
                  email: row.joined_email || "",
                  username: row.joined_username || "",
                }
              : null;

        const hasAttachment = Boolean(
          row.has_attachment === true ||
            row.has_attachment === 1 ||
            row.has_attachment === "1" ||
            String(row.has_attachment ?? "").trim().toLowerCase() === "true" ||
            (typeof row.attachment === "string" &&
              row.attachment.trim() !== "" &&
              row.attachment.trim().toLowerCase() !== "null" &&
              row.attachment.trim() !== "0")
        );

        return {
          ...row,
          withdrawal_request_id: row.id,
          has_attachment: hasAttachment,
          fundraiser: fundraiserObj,
        };
      });

      const pageMeta = {
        page,
        current_page: page,
        per_page: perPage,
        total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
        last_page: Math.max(1, Math.ceil(total / perPage)),
      };

      return NextResponse.json(
        {
          success: true,
          data: hydratedRows,
          total,
          summary: {
            total_pending: Number(summaryRow.total_pending ?? 0),
            total_approved: Number(summaryRow.total_approved ?? 0),
            total_pending_fundraisers: Number(
              summaryRow.total_pending_fundraisers ?? 0
            ),
          },
          pagination: pageMeta,
          paginated: pageMeta,
        },
        {
          status: 200,
          headers: D1_EDGE_HEADERS,
        }
      );
    } catch (error) {
      console.error(
        "🔥 D1 WITHDRAWALS INTERCEPT FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }

  // ==========================================
  // ⚡ D1 INTERCEPT 7: ADMIN DONORS
  // ==========================================
  if (
    method === "GET" &&
    backendPath === "donors/paginated" &&
    db &&
    !bypassD1
  ) {
    try {
      const sp = req.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(
        1000,
        Math.max(1, Number(sp.get("per_page") || 100))
      );
      const offset = (page - 1) * perPage;

      const status = sp.get("status")?.trim().toLowerCase();
      const search = sp.get("search")?.trim();
      const startDate = sp.get("start_date")?.trim();
      const endDate = sp.get("end_date")?.trim();

      const conditions: string[] = [];
      const bindings: any[] = [];

      if (status && status !== "all") {
        if (status === "trash" || status === "trashed") {
          conditions.push(
            "LOWER(COALESCE(dn.status, 'active')) IN ('trash', 'trashed')"
          );
        } else {
          conditions.push("LOWER(COALESCE(dn.status, 'active')) = ?");
          bindings.push(status);
        }
      } else {
        conditions.push(
          "LOWER(COALESCE(dn.status, 'active')) NOT IN ('trash', 'trashed')"
        );
      }

      if (search) {
        const like = "%" + search + "%";
        conditions.push(
          "(" +
            "CAST(dn.id AS TEXT) LIKE ? OR " +
            "COALESCE(dn.first_name, '') LIKE ? OR " +
            "COALESCE(dn.last_name, '') LIKE ? OR " +
            "COALESCE(dn.email, '') LIKE ? OR " +
            "COALESCE(dn.username, '') LIKE ? OR " +
            "COALESCE(dn.phone, '') LIKE ?" +
            ")"
        );
        bindings.push(like, like, like, like, like, like);
      }

      appendDateRange(conditions, bindings, "dn.joined_at", startDate, endDate);

      const whereClause =
        conditions.length > 0 ? "WHERE " + conditions.join(" AND ") : "";

      const jsonRoot = String.fromCharCode(36);
      const pathId = "'" + jsonRoot + ".id'";
      const pathUpperId = "'" + jsonRoot + ".ID'";
      const pathUserId = "'" + jsonRoot + ".user_id'";
      const pathEmail = "'" + jsonRoot + ".email'";
      const pathUserEmail = "'" + jsonRoot + ".user_email'";

      const completedDonationsSql =
        "SELECT " +
        "d.id, " +
        "d.donor_id, " +
        "CASE WHEN json_valid(d.donor) THEN COALESCE(" +
        "NULLIF(json_extract(d.donor, " +
        pathId +
        "), ''), " +
        "NULLIF(json_extract(d.donor, " +
        pathUpperId +
        "), ''), " +
        "NULLIF(json_extract(d.donor, " +
        pathUserId +
        "), '')" +
        ") ELSE NULL END AS json_donor_id, " +
        "CASE WHEN json_valid(d.donor) THEN LOWER(TRIM(COALESCE(" +
        "NULLIF(json_extract(d.donor, " +
        pathEmail +
        "), ''), " +
        "NULLIF(json_extract(d.donor, " +
        pathUserEmail +
        "), '')" +
        "))) ELSE NULL END AS json_donor_email, " +
        "d.amount, " +
        "d.created_at " +
        "FROM donations d " +
        "WHERE " +
        completedDonationSqlPredicate("d") +
        " ORDER BY d.created_at DESC, d.id DESC";

      const [countRes, rowsRes, completedDonRes] = await db.batch([
        db
          .prepare("SELECT COUNT(*) as total FROM donors dn " + whereClause)
          .bind(...bindings),
        db
          .prepare(
            "SELECT dn.*, u.email AS joined_user_email " +
              "FROM donors dn " +
              "LEFT JOIN users u ON u.id = dn.id " +
              whereClause +
              " ORDER BY dn.id DESC LIMIT ? OFFSET ?"
          )
          .bind(...bindings, perPage, offset),
        db.prepare(completedDonationsSql),
      ]);

      const total = Number(countRes?.results?.[0]?.total || 0);

      interface LeanCompletedItem {
        dedupeKey: string;
        id: number;
        amountMicro5: number;
        amountDollars: number;
        createdAt: string;
        ts: number;
      }

      const byDonorId = new Map<number, LeanCompletedItem[]>();
      const byDonorEmail = new Map<string, LeanCompletedItem[]>();

      const pushToIdMap = (idVal: number, item: LeanCompletedItem) => {
        if (!Number.isSafeInteger(idVal) || idVal <= 0) return;
        const arr = byDonorId.get(idVal);
        if (arr) arr.push(item);
        else byDonorId.set(idVal, [item]);
      };

      const pushToEmailMap = (emailVal: string, item: LeanCompletedItem) => {
        if (!emailVal) return;
        const arr = byDonorEmail.get(emailVal);
        if (arr) arr.push(item);
        else byDonorEmail.set(emailVal, [item]);
      };

      const rawCompleted = completedDonRes?.results || [];
      for (let i = 0; i < rawCompleted.length; i += 1) {
        const d = rawCompleted[i];
        const dId = Number(d?.id ?? 0);
        const amountMicro5 = toAmountMicro5(d?.amount);
        const amountDollars = micro5ToExactNumber(amountMicro5);
        const createdAt = String(d?.created_at ?? "").trim();
        const normalizedDate =
          createdAt.includes(" ") && !createdAt.includes("T")
            ? createdAt.replace(" ", "T")
            : createdAt;
        const parsedTs = createdAt ? new Date(normalizedDate).getTime() : 0;

        const item: LeanCompletedItem = {
          dedupeKey: dId > 0 ? "id:" + String(dId) : "idx:" + String(i),
          id: dId,
          amountMicro5,
          amountDollars,
          createdAt,
          ts: Number.isNaN(parsedTs) ? 0 : parsedTs,
        };

        const colId = parseServerDonorId(d?.donor_id) ?? 0;
        const jsonId = parseServerDonorId(d?.json_donor_id) ?? 0;
        pushToIdMap(colId, item);
        if (jsonId > 0 && jsonId !== colId) {
          pushToIdMap(jsonId, item);
        }

        const jsonEmail = normalizeServerDonorEmail(d?.json_donor_email);
        if (jsonEmail) {
          pushToEmailMap(jsonEmail, item);
        }
      }

      const hydrated = (rowsRes?.results || []).map((row: any) => {
        const donorIdNum = Number(row?.id ?? 0);
        const primaryEmail = normalizeServerDonorEmail(row?.email) || "";
        const fallbackUserEmail =
          normalizeServerDonorEmail(row?.joined_user_email) || "";

        const candidateLists: (LeanCompletedItem[] | undefined)[] = [];
        if (donorIdNum > 0) {
          candidateLists.push(byDonorId.get(donorIdNum));
        }
        if (primaryEmail) {
          candidateLists.push(byDonorEmail.get(primaryEmail));
        }
        if (fallbackUserEmail && fallbackUserEmail !== primaryEmail) {
          candidateLists.push(byDonorEmail.get(fallbackUserEmail));
        }

        const seenDonations = new Set<string>();
        let completedCount = 0;
        let totalMicro5 = 0;
        let latestItem: LeanCompletedItem | null = null;

        for (let cIdx = 0; cIdx < candidateLists.length; cIdx += 1) {
          const list = candidateLists[cIdx];
          if (!list) continue;

          for (let j = 0; j < list.length; j += 1) {
            const entry = list[j];
            if (seenDonations.has(entry.dedupeKey)) continue;
            seenDonations.add(entry.dedupeKey);
            completedCount += 1;
            totalMicro5 += entry.amountMicro5;

            if (
              latestItem === null ||
              entry.ts > latestItem.ts ||
              (entry.ts === latestItem.ts && entry.id > latestItem.id)
            ) {
              latestItem = entry;
            }
          }
        }

        const totalGivenAmount = micro5ToExactNumber(totalMicro5);
        const { joined_user_email: _unusedEmail, ...cleanRow } = row;

        return {
          ...cleanRow,
          image: safeParse(row.image),
          billing_address: safeParse(row.billing_address),
          completed_combined_stats: true,
          number_of_contributions: completedCount,
          donations_count: completedCount,
          total_contributions: totalGivenAmount,
          total_given: totalGivenAmount,
          latest_donation_date: latestItem ? latestItem.createdAt : null,
          latest_donation: latestItem
            ? {
                amount: latestItem.amountDollars,
                currency: "USD",
                date: latestItem.createdAt,
              }
            : null,
        };
      });

      const pageMeta = {
        page,
        current_page: page,
        per_page: perPage,
        total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
        last_page: Math.max(1, Math.ceil(total / perPage)),
      };

      return NextResponse.json(
        {
          success: true,
          completed_combined_stats: true,
          data: hydrated,
          total,
          pagination: pageMeta,
          paginated: pageMeta,
        },
        {
          status: 200,
          headers: D1_EDGE_HEADERS,
        }
      );
    } catch (error) {
      console.error(
        "🔥 D1 DONORS INTERCEPT FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }

  // ==========================================
  // ⚡ D1 INTERCEPT 8: ADMIN FUNDRAISERS
  // ==========================================
  if (
    method === "GET" &&
    backendPath === "fundraisers/paginated" &&
    db &&
    !bypassD1
  ) {
    try {
      const sp = req.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(
        1000,
        Math.max(1, Number(sp.get("per_page") || 100))
      );
      const offset = (page - 1) * perPage;

      const status = sp.get("status")?.trim().toLowerCase();
      const search = sp.get("search")?.trim();
      const startDate = sp.get("start_date")?.trim();
      const endDate = sp.get("end_date")?.trim();

      const conditions: string[] = [];
      const bindings: any[] = [];

      if (status && status !== "all") {
        if (status === "pending") {
          conditions.push(`(
            LOWER(COALESCE(f.status, 'pending')) IN ('pending', 'review', 'submitted')
            OR (
              LOWER(COALESCE(f.status, '')) = 'inactive'
              AND (f.decline_reason IS NULL OR TRIM(f.decline_reason) IN ('', 'null', '{}'))
            )
          )`);
        } else if (status === "approved") {
          conditions.push(
            `LOWER(COALESCE(f.status, '')) IN ('approved', 'active')`
          );
        } else if (status === "declined") {
          conditions.push(`(
            LOWER(COALESCE(f.status, '')) IN ('declined', 'rejected', 'denied')
            OR (
              LOWER(COALESCE(f.status, '')) = 'inactive'
              AND f.decline_reason IS NOT NULL
              AND TRIM(f.decline_reason) NOT IN ('', 'null', '{}')
            )
          )`);
        } else if (status === "trash" || status === "trashed") {
          conditions.push(
            `LOWER(COALESCE(f.status, '')) IN ('trash', 'trashed')`
          );
        } else {
          conditions.push(`LOWER(COALESCE(f.status, 'pending')) = ?`);
          bindings.push(status);
        }
      } else {
        conditions.push(
          `LOWER(COALESCE(f.status, 'pending')) NOT IN ('trash', 'trashed')`
        );
      }

      if (search) {
        const like = `%${search}%`;
        conditions.push(`(
          CAST(f.id AS TEXT) LIKE ? OR
          COALESCE(f.first_name, '') LIKE ? OR
          COALESCE(f.last_name, '') LIKE ? OR
          COALESCE(f.email, '') LIKE ? OR
          COALESCE(f.username, '') LIKE ? OR
          COALESCE(f.phone, '') LIKE ?
        )`);
        bindings.push(like, like, like, like, like, like);
      }

      appendDateRange(conditions, bindings, "f.joined_at", startDate, endDate);

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const [countRes, rowsRes] = await db.batch([
        db
          .prepare(
            `SELECT COUNT(*) as total FROM fundraisers f ${whereClause}`
          )
          .bind(...bindings),
        db
          .prepare(`
            SELECT
              f.*,
              c_agg.live_campaign_count
            FROM fundraisers f
            LEFT JOIN (
              SELECT
                CAST(COALESCE(
                  NULLIF(json_extract(fundraiser, '$.id'), ''),
                  NULLIF(json_extract(author, '$.id'), '')
                ) AS INTEGER) AS owner_id,
                COUNT(*) AS live_campaign_count
              FROM campaigns
              WHERE LOWER(COALESCE(status, '')) NOT IN ('trash', 'trashed')
              GROUP BY owner_id
            ) c_agg ON c_agg.owner_id = f.id
            ${whereClause}
            ORDER BY f.id DESC
            LIMIT ? OFFSET ?
          `)
          .bind(...bindings, perPage, offset),
      ]);

      const total = Number(countRes?.results?.[0]?.total || 0);

      const hydratedRows = (rowsRes?.results || []).map((row: any) => ({
        ...row,
        image: safeParse(row.image),
        decline_reason: safeParse(row.decline_reason),
        total_campaign_created: Number(
          row.live_campaign_count ?? row.total_campaign_created ?? 0
        ),
      }));

      const pageMeta = {
        page,
        current_page: page,
        per_page: perPage,
        total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
        last_page: Math.max(1, Math.ceil(total / perPage)),
      };

      return NextResponse.json(
        {
          success: true,
          data: hydratedRows,
          total,
          pagination: pageMeta,
          paginated: pageMeta,
        },
        {
          status: 200,
          headers: D1_EDGE_HEADERS,
        }
      );
    } catch (error) {
      console.error(
        "🔥 D1 FUNDRAISERS INTERCEPT FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }

  // ==============================================================
  // ⚡ D1 INTERCEPT 9: PERSON OVERVIEW (FUNDRAISER & DONOR)
  // ==============================================================
  const overviewMatch = backendPath.match(
    /^(fundraiser|donor)\/(\d+)\/overview$/
  );
  if (method === "GET" && overviewMatch && db && !bypassD1) {
    try {
      const kind = overviewMatch[1] as "fundraiser" | "donor";
      const personId = Number(overviewMatch[2]);

      if (Number.isSafeInteger(personId) && personId > 0) {
        const tableName = kind === "fundraiser" ? "fundraisers" : "donors";
        const metaTable =
          kind === "fundraiser" ? "fundraiser_meta" : "donor_meta";
        const idCol = kind === "fundraiser" ? "fundraiser_id" : "donor_id";

        const [personRes, userRes, metaRes] = await db.batch([
          db
            .prepare(`SELECT * FROM ${tableName} WHERE id = ? LIMIT 1`)
            .bind(personId),
          db.prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`).bind(personId),
          db
            .prepare(`SELECT key, value FROM ${metaTable} WHERE ${idCol} = ?`)
            .bind(personId),
        ]);

        let personRow: any = personRes?.results?.[0] ?? null;

        if (!personRow) {
          const userRow: any = userRes?.results?.[0] ?? null;
          if (userRow) {
            const parts = String(userRow.name || "")
              .trim()
              .split(/\s+/);
            personRow = {
              id: userRow.id,
              username: userRow.username,
              email: userRow.email,
              first_name: parts[0] || "",
              last_name: parts.slice(1).join(" ") || "",
              display_name: userRow.name || "",
              joined_at: userRow.registered_date || null,
            };
          }
        }

        if (personRow) {
          const hydratedPerson = {
            ...personRow,
            image: safeParse(personRow.image),
            billing_address: safeParse(personRow.billing_address),
            decline_reason: safeParse(personRow.decline_reason),
          };

          const metaMap: Record<string, string> = {};
          for (const m of metaRes?.results || []) {
            if (m?.key) metaMap[String(m.key)] = String(m.value ?? "0");
          }

          const kpis =
            kind === "fundraiser"
              ? {
                  total_raised: Number(metaMap.total_raised ?? 0),
                  average_donation: Number(metaMap.average_donation ?? 0),
                  total_campaigns: Number(
                    metaMap.total_campaigns ??
                      personRow.total_campaign_created ??
                      0
                  ),
                  donations_received: Number(metaMap.donations_received ?? 0),
                }
              : {
                  total_donated: Number(
                    metaMap.total_donated ?? personRow.total_contributions ?? 0
                  ),
                  total_given: Number(
                    metaMap.total_donated ?? personRow.total_contributions ?? 0
                  ),
                  average_donation: Number(metaMap.average_donation ?? 0),
                  donated_campaigns: Number(metaMap.donated_campaigns ?? 0),
                  total_donations: Number(
                    metaMap.total_donations ??
                      personRow.number_of_contributions ??
                      0
                  ),
                };

          return NextResponse.json(
            {
              success: true,
              data: {
                ...hydratedPerson,
                [kind]: hydratedPerson,
                meta: metaMap,
                ...kpis,
              },
            },
            {
              status: 200,
              headers: D1_EDGE_HEADERS,
            }
          );
        }
      }
    } catch (error) {
      console.error(
        "🔥 D1 OVERVIEW INTERCEPT FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }

  // ==============================================================
  // ⚡ D1 INTERCEPT 10: ADMIN ACTIVITIES (FUNDRAISER, DONOR, DONATION)
  // ==============================================================
  const personActivitiesMatch = backendPath.match(
    /^(fundraiser|donor)\/(\d+)\/activities$/
  );
  if (
    method === "GET" &&
    db &&
    !bypassD1 &&
    (backendPath === "activities/paginated" ||
      Boolean(personActivitiesMatch) ||
      (backendPath === "donation/activities" &&
        /^\d+$/.test(req.nextUrl.searchParams.get("donation_id") || "") &&
        Number(req.nextUrl.searchParams.get("donation_id")) > 0))
  ) {
    try {
      const sp = req.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(
        200,
        Math.max(1, Number(sp.get("per_page") || 20))
      );
      const offset = (page - 1) * perPage;

      const conditions: string[] = [];
      const bindings: any[] = [];

      const donationId = Number(sp.get("donation_id") || 0);
      if (Number.isSafeInteger(donationId) && donationId > 0) {
        conditions.push("a.donation_id = ?");
        bindings.push(donationId);
      } else if (backendPath === "donation/activities") {
        conditions.push("1 = 0");
      }

      const campaignIdsRaw = sp.get("campaign_ids")?.trim() || "";
      let fundraiserOwnerId = Number(sp.get("fundraiser_id") || 0);
      let donorUserId = Number(sp.get("user_id") || 0);
      const donorEmailParam = sp.get("donor_email")?.trim().toLowerCase() || "";
      const typeFilter = sp.get("type")?.trim();

      if (personActivitiesMatch) {
        const kind = personActivitiesMatch[1];
        const targetId = Number(personActivitiesMatch[2]);
        if (kind === "donor") {
          donorUserId = targetId;
        } else {
          fundraiserOwnerId = targetId;
        }
      }

      if (campaignIdsRaw) {
        const ids = campaignIdsRaw
          .split(",")
          .map((v) => Number(v.trim()))
          .filter((n) => Number.isFinite(n) && n > 0);

        if (ids.length > 0) {
          conditions.push(
            `a.campaign_id IN (${ids.map(() => "?").join(",")})`
          );
          bindings.push(...ids);
        } else {
          conditions.push(`1 = 0`);
        }
      } else if (fundraiserOwnerId > 0) {
        conditions.push(`
          a.campaign_id IN (
            SELECT id FROM campaigns
            WHERE LOWER(COALESCE(status, '')) NOT IN ('trash', 'trashed')
              AND CAST(COALESCE(
                NULLIF(json_extract(fundraiser, '$.id'), ''),
                NULLIF(json_extract(author, '$.id'), '')
              ) AS INTEGER) = ?
          )
        `);
        bindings.push(fundraiserOwnerId);
      }

      let needsDonationJoinForCount = false;

      if (donorUserId > 0 || donorEmailParam) {
        needsDonationJoinForCount = true;
        const donorActParts: string[] = [];

        if (donorUserId > 0) {
          donorActParts.push(`a.user_id = ?`);
          donorActParts.push(`d.donor_id = ?`);
          donorActParts.push(`
            CAST(COALESCE(
              NULLIF(json_extract(d.donor, '$.id'), ''),
              NULLIF(json_extract(d.donor, '$.ID'), ''),
              NULLIF(json_extract(d.donor, '$.user_id'), '')
            ) AS INTEGER) = ?
          `);
          bindings.push(donorUserId, donorUserId, donorUserId);

          if (!donorEmailParam) {
            donorActParts.push(`
              LOWER(TRIM(COALESCE(
                NULLIF(json_extract(d.donor, '$.email'), ''),
                NULLIF(json_extract(d.donor, '$.user_email'), '')
              ))) = (SELECT LOWER(TRIM(email)) FROM donors WHERE id = ? LIMIT 1)
            `);
            bindings.push(donorUserId);
          }
        }

        if (donorEmailParam) {
          donorActParts.push(`
            LOWER(TRIM(COALESCE(
              NULLIF(json_extract(d.donor, '$.email'), ''),
              NULLIF(json_extract(d.donor, '$.user_email'), '')
            ))) = ?
          `);
          bindings.push(donorEmailParam);
        }

        conditions.push(`(${donorActParts.join(" OR ")})`);
        conditions.push(`LOWER(COALESCE(a.type, '')) IN (
          'donation-created',
          'donation-completed',
          'donation-cancelled',
          'donation-failed'
        )`);
      }

      if (typeFilter && typeFilter !== "all") {
        conditions.push(`LOWER(COALESCE(a.type, '')) = ?`);
        bindings.push(typeFilter.toLowerCase());
      }

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      const countJoin = needsDonationJoinForCount
        ? `LEFT JOIN donations d ON a.donation_id = d.id`
        : "";

      const [countRes, rowsRes] = await db.batch([
        db
          .prepare(
            `SELECT COUNT(*) as total FROM activities a ${countJoin} ${whereClause}`
          )
          .bind(...bindings),
        db
          .prepare(`
            SELECT
              a.*,
              c.title AS campaign_title,
              c.slug AS campaign_slug
            FROM activities a
            ${countJoin}
            LEFT JOIN campaigns c ON a.campaign_id = c.id
            ${whereClause}
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT ? OFFSET ?
          `)
          .bind(...bindings, perPage, offset),
      ]);

      const total = Number(countRes?.results?.[0]?.total || 0);
      const hydrated = (rowsRes?.results || []).map((row: any) => ({
        ...row,
        data: safeParse(row.data),
        meta: safeParse(row.meta),
        campaign_title: row.campaign_title || null,
      }));

      const pageMeta = {
        page,
        current_page: page,
        per_page: perPage,
        count: hydrated.length,
        total,
        overall: total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
        last_page: Math.max(1, Math.ceil(total / perPage)),
        has_more: page * perPage < total,
      };

      return NextResponse.json(
        {
          success: true,
          data: hydrated,
          ...pageMeta,
          pagination: pageMeta,
          paginated: pageMeta,
        },
        {
          status: 200,
          headers: D1_EDGE_HEADERS,
        }
      );
    } catch (error) {
      console.error(
        "🔥 D1 ACTIVITIES INTERCEPT FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }

  // ==========================================
  // ⚡ D1 INTERCEPT 11: ADMIN USERS
  // ==========================================
  if (
    method === "GET" &&
    backendPath === "users/paginated" &&
    db &&
    !bypassD1
  ) {
    try {
      const sp = req.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(
        1000,
        Math.max(1, Number(sp.get("per_page") || 10))
      );
      const offset = (page - 1) * perPage;

      const roleParam = sp.getAll("roles[]")[0] || sp.get("role") || "";
      const search = sp.get("search")?.trim();
      const startDate = sp.get("start_date")?.trim();
      const endDate = sp.get("end_date")?.trim();

      const orderbyRaw =
        sp.get("orderby")?.trim().toLowerCase() || "user_registered";
      const order =
        sp.get("order")?.trim().toUpperCase() === "ASC" ? "ASC" : "DESC";

      const orderMap: Record<string, string> = {
        id: "id",
        user_login: "username",
        display_name: "name",
        user_email: "email",
        user_registered: "registered_date",
      };
      const orderColumn = orderMap[orderbyRaw] || "registered_date";

      const conditions: string[] = [];
      const bindings: any[] = [];

      if (roleParam && roleParam !== "all") {
        if (roleParam === "__none__") {
          conditions.push(`TRIM(COALESCE(role, '')) = ''`);
        } else {
          conditions.push(`LOWER(TRIM(COALESCE(role, ''))) = ?`);
          bindings.push(roleParam.toLowerCase());
        }
      }

      if (search) {
        const like = `%${search.replace(/^#(?=\d+$)/, "")}%`;
        conditions.push(`(
          CAST(id AS TEXT) LIKE ? OR
          COALESCE(name, '') LIKE ? OR
          COALESCE(username, '') LIKE ? OR
          COALESCE(email, '') LIKE ?
        )`);
        bindings.push(like, like, like, like);
      }

      appendDateRange(
        conditions,
        bindings,
        "registered_date",
        startDate,
        endDate
      );

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const [countRes, overallRes, rowsRes] = await db.batch([
        db
          .prepare(`SELECT COUNT(*) as total FROM users ${whereClause}`)
          .bind(...bindings),
        db.prepare(`SELECT COUNT(*) as overall FROM users`),
        db
          .prepare(
            `SELECT * FROM users ${whereClause} ORDER BY ${orderColumn} ${order}, id DESC LIMIT ? OFFSET ?`
          )
          .bind(...bindings, perPage, offset),
      ]);

      const total = Number(countRes?.results?.[0]?.total || 0);
      const overall = Number(overallRes?.results?.[0]?.overall || total);
      const results = rowsRes?.results || [];

      const pageMeta = {
        page,
        current_page: page,
        per_page: perPage,
        count: results.length,
        total,
        overall,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
        last_page: Math.max(1, Math.ceil(total / perPage)),
        has_more: page * perPage < total,
      };

      return NextResponse.json(
        {
          success: true,
          data: results,
          ...pageMeta,
          pagination: pageMeta,
          paginated: pageMeta,
        },
        {
          status: 200,
          headers: D1_EDGE_HEADERS,
        }
      );
    } catch (error) {
      console.error("🔥 D1 USERS INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==========================================
  // ⚡ D1 INTERCEPT 12: ADMIN KYC
  // ==========================================
  if (
    method === "GET" &&
    backendPath === "fundraiser/kyc/paginated" &&
    db &&
    !bypassD1
  ) {
    try {
      const sp = req.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(
        1000,
        Math.max(1, Number(sp.get("per_page") || 100))
      );
      const offset = (page - 1) * perPage;

      const kycStatus = sp.get("kyc_status")?.trim().toLowerCase();
      const growfundStatus = sp.get("growfund_status")?.trim().toLowerCase();
      const search = sp.get("search")?.trim();
      const startDate = sp.get("start_date")?.trim();
      const endDate = sp.get("end_date")?.trim();

      const orderbyRaw = sp.get("orderby")?.trim().toLowerCase() || "user_id";
      const order =
        sp.get("order")?.trim().toUpperCase() === "ASC" ? "ASC" : "DESC";
      const kycOrderMap: Record<string, string> = {
        user_id: "user_id",
        user_registered: "submitted_date",
        submitted_date: "submitted_date",
        email: "email",
        kyc_status: "kyc_status",
        growfund_status: "growfund_status",
      };
      const orderCol = kycOrderMap[orderbyRaw] || "user_id";

      const conditions: string[] = [];
      const bindings: any[] = [];

      if (kycStatus && kycStatus !== "all") {
        conditions.push(`LOWER(COALESCE(kyc_status, '')) = ?`);
        bindings.push(kycStatus);
      }

      if (growfundStatus && growfundStatus !== "all") {
        conditions.push(`LOWER(COALESCE(growfund_status, '')) = ?`);
        bindings.push(growfundStatus);
      }

      if (search) {
        const like = `%${search}%`;
        conditions.push(`(
          CAST(user_id AS TEXT) LIKE ? OR
          COALESCE(first_name, '') LIKE ? OR
          COALESCE(last_name, '') LIKE ? OR
          COALESCE(email, '') LIKE ? OR
          COALESCE(gfcm_kyc_org_name, '') LIKE ? OR
          COALESCE(gfcm_kyc_contact_phone, '') LIKE ?
        )`);
        bindings.push(like, like, like, like, like, like);
      }

      appendDateRange(
        conditions,
        bindings,
        "submitted_date",
        startDate,
        endDate
      );

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const [countRes, rowsRes, summaryRes] = await db.batch([
        db
          .prepare(
            `SELECT COUNT(*) as total FROM fundraiser_kyc ${whereClause}`
          )
          .bind(...bindings),
        db
          .prepare(
            `SELECT * FROM fundraiser_kyc ${whereClause} ORDER BY ${orderCol} ${order}, user_id DESC LIMIT ? OFFSET ?`
          )
          .bind(...bindings, perPage, offset),
        db.prepare(`
          SELECT
            COALESCE(SUM(CASE WHEN LOWER(TRIM(COALESCE(kyc_status, ''))) = 'submitted' THEN 1 ELSE 0 END), 0) AS submitted,
            COALESCE(SUM(CASE WHEN LOWER(TRIM(COALESCE(kyc_status, ''))) = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
            COALESCE(SUM(CASE WHEN LOWER(TRIM(COALESCE(growfund_status, ''))) = 'inactive' THEN 1 ELSE 0 END), 0) AS rejected,
            COUNT(*) AS overall
          FROM fundraiser_kyc
        `),
      ]);

      const total = Number(countRes?.results?.[0]?.total || 0);
      const results = rowsRes?.results || [];
      const summaryRow = summaryRes?.results?.[0] || {};
      const overall = Number(summaryRow.overall ?? total);

      const pageMeta = {
        page,
        current_page: page,
        per_page: perPage,
        total,
        overall,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
        last_page: Math.max(1, Math.ceil(total / perPage)),
      };

      return NextResponse.json(
        {
          success: true,
          data: results,
          total,
          overall,
          summary: {
            submitted: Number(summaryRow.submitted ?? 0),
            pending: Number(summaryRow.pending ?? 0),
            rejected: Number(summaryRow.rejected ?? 0),
          },
          pagination: pageMeta,
          paginated: pageMeta,
        },
        {
          status: 200,
          headers: D1_EDGE_HEADERS,
        }
      );
    } catch (error) {
      console.error("🔥 D1 KYC INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==============================================================
  // ⚡ D1 INTERCEPT 13: ADMIN ANALYTICS (GET & POST WP-COMPATIBLE)
  // ==============================================================
  if ((method === "GET" || method === "POST") && backendPath === "analytics") {
    const sp = req.nextUrl.searchParams;
    let bodyParams: Record<string, unknown> = {};
    if (preReadAnalyticsBodyText) {
      try {
        const parsed = JSON.parse(preReadAnalyticsBodyText);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          bodyParams = parsed as Record<string, unknown>;
        }
      } catch {
        // Ignore invalid JSON
      }
    }

    const pickParam = (key: string): string => {
      const fromQuery = sp.get(key);
      if (fromQuery !== null && fromQuery.trim() !== "") {
        return fromQuery.trim();
      }
      const fromBody = bodyParams[key];
      return fromBody !== undefined && fromBody !== null
        ? String(fromBody).trim()
        : "";
    };

    const type = pickParam("type");
    const allDates = pickParam("all_dates") === "1";
    const rawStartDate = pickParam("start_date");
    const rawEndDate = pickParam("end_date");
    const requestedCampaignId = Number(pickParam("campaign_id") || 0);

    if (db && !bypassD1) {
      try {
        // 13A. Admin Dashboard Overview (`type=dashboard-overview`)
        if (type === "dashboard-overview") {
          const startDate = rawStartDate || "2020-01-01";
          const endDate = rawEndDate || "2099-12-31";
          const fetchStart = pickParam("fetch_start") || startDate;
          const fetchEnd = pickParam("fetch_end") || endDate;

          const cConds = [
            `LOWER(COALESCE(status, '')) NOT IN ('trash', 'trashed')`,
          ];
          const cBinds: any[] = [];
          appendDateRange(cConds, cBinds, "start_date", fetchStart, fetchEnd);

          const dConds = [completedDonationSqlPredicate("d")];
          const dBinds: any[] = [];
          appendDateRange(dConds, dBinds, "d.created_at", fetchStart, fetchEnd);

          const dnConds = [
            `LOWER(COALESCE(status, 'active')) NOT IN ('trash', 'trashed')`,
          ];
          const dnBinds: any[] = [];
          appendDateRange(dnConds, dnBinds, "joined_at", fetchStart, fetchEnd);

          const fConds = [
            `LOWER(COALESCE(status, 'pending')) NOT IN ('trash', 'trashed')`,
          ];
          const fBinds: any[] = [];
          appendDateRange(fConds, fBinds, "joined_at", fetchStart, fetchEnd);

          const rangeConds = [completedDonationSqlPredicate("d")];
          const rangeBinds: any[] = [];
          appendDateRange(
            rangeConds,
            rangeBinds,
            "d.created_at",
            startDate,
            endDate
          );

          const [allCampsRes, campRes, donRes, donorRes, fundRes, rangeDonRes] =
            await db.batch([
              db.prepare(
                `SELECT id, title, slug, status, has_goal, goal_type, goal_amount, fund_raised, images, start_date, author, fundraiser, is_launched
                 FROM campaigns
                 WHERE LOWER(COALESCE(status, '')) NOT IN ('trash', 'trashed')`
              ),
              db
                .prepare(
                  `SELECT id, title, goal_amount, status, start_date FROM campaigns WHERE ${cConds.join(" AND ")}`
                )
                .bind(...cBinds),
              db
                .prepare(`
                  SELECT
                    d.id, d.uid, d.campaign_id, d.donor_id, d.donor, d.is_anonymous,
                    d.amount, d.gateway_fee, d.processing_fee, d.platform_fee,
                    d.tip_amount, d.payment_method, d.status, d.payment_status, d.created_at,
                    dn.email AS joined_donor_email,
                    u.email AS joined_user_email
                  FROM donations d
                  LEFT JOIN donors dn ON d.donor_id > 0 AND d.donor_id = dn.id
                  LEFT JOIN users u ON d.donor_id > 0 AND d.donor_id = u.id
                  WHERE ${dConds.join(" AND ")}
                `)
                .bind(...dBinds),
              db
                .prepare(
                  `SELECT id, joined_at FROM donors WHERE ${dnConds.join(" AND ")}`
                )
                .bind(...dnBinds),
              db
                .prepare(
                  `SELECT id, joined_at FROM fundraisers WHERE ${fConds.join(" AND ")}`
                )
                .bind(...fBinds),
              db
                .prepare(`
                  SELECT
                    d.*,
                    dn.first_name AS joined_donor_first_name,
                    dn.last_name AS joined_donor_last_name,
                    dn.email AS joined_donor_email,
                    u.email AS joined_user_email
                  FROM donations d
                  LEFT JOIN donors dn ON d.donor_id > 0 AND d.donor_id = dn.id
                  LEFT JOIN users u ON d.donor_id > 0 AND d.donor_id = u.id
                  WHERE ${rangeConds.join(" AND ")}
                  ORDER BY d.created_at DESC, d.id DESC
                `)
                .bind(...rangeBinds),
            ]);

          const allCampsList = allCampsRes?.results || [];
          const allCampsMap = new Map<number, any>();
          for (const c of allCampsList) {
            const cid = Number(c?.id ?? 0);
            if (cid > 0) allCampsMap.set(cid, c);
          }

          const rawRangeDons = (rangeDonRes?.results || []).filter(
            (r: any) =>
              isPaidDonationRow(r) && allCampsMap.has(Number(r?.campaign_id || 0))
          );
          const parsedRangeEntries = rawRangeDons.map((r: any) => ({
            row: r,
            parsedDonor: safeParse(r.donor),
          }));
          const rangeResolver = buildServerDonorKeyResolver(parsedRangeEntries);

          const preparedRange: AdminPreparedDonation[] = parsedRangeEntries.map(
            (entry: { row: any; parsedDonor: any }, idx: number) => {
              const r = entry.row;
              const amtMicro5 = toAmountMicro5(r.amount);
              const { gatewayFeeMicro5, platformFeeMicro5 } =
                resolveRowFeesMicro5(r);
              const netMicro5 = Math.max(
                0,
                amtMicro5 - (gatewayFeeMicro5 + platformFeeMicro5)
              );
              const createdAt = String(r.created_at || "");
              return {
                row: r,
                parsedDonor: entry.parsedDonor,
                id: Number(r.id || 0),
                uid: String(r.uid || ""),
                dedupeKey: `id:${r.id ?? idx}`,
                campaignId: Number(r.campaign_id || 0),
                ymd: extractYmd(createdAt),
                createdAt,
                updatedAt: String(r.updated_at || createdAt),
                sortTs: parseTimestamp(createdAt),
                amountMicro5: amtMicro5,
                gatewayFeeMicro5,
                platformFeeMicro5,
                netMicro5,
                isAnonymous: isTruthyFlag(r.is_anonymous),
                isManual: isTruthyFlag(r.is_manual),
                canonicalDonorKey: rangeResolver(r, entry.parsedDonor, idx),
              };
            }
          );

          const topCampaigns = buildAdminWpAnalyticsSections({
            requestedType: "top-campaigns",
            allDates: false,
            startDate,
            endDate,
            campaignsList: allCampsList,
            campaignsMap: allCampsMap,
            preparedDonations: preparedRange,
            directoryById: new Map(),
            directoryByEmail: new Map(),
          });

          const recentContributions = buildAdminWpAnalyticsSections({
            requestedType: "recent-contributions",
            allDates: false,
            startDate,
            endDate,
            campaignsList: allCampsList,
            campaignsMap: allCampsMap,
            preparedDonations: preparedRange,
            directoryById: new Map(),
            directoryByEmail: new Map(),
          });

          const leanDonations = (donRes?.results || [])
            .filter(isPaidDonationRow)
            .map((r: any) => {
              const parsedDonor = safeParse(r.donor);
              const joinedEmail =
                normalizeServerDonorEmail(r.joined_donor_email) ||
                normalizeServerDonorEmail(r.joined_user_email);
              const donorObj =
                parsedDonor &&
                typeof parsedDonor === "object" &&
                !Array.isArray(parsedDonor)
                  ? joinedEmail && !parsedDonor.email
                    ? { ...parsedDonor, email: joinedEmail }
                    : parsedDonor
                  : r.donor_id && joinedEmail
                    ? { id: r.donor_id, email: joinedEmail }
                    : parsedDonor;

              return {
                ...r,
                donor: donorObj,
                payment_method: safeParse(r.payment_method),
                is_anonymous: isTruthyFlag(r.is_anonymous),
              };
            });

          return NextResponse.json(
            {
              success: true,
              data: {
                campaigns: campRes?.results || [],
                donations: leanDonations,
                donors: donorRes?.results || [],
                fundraisers: fundRes?.results || [],
                top_campaigns: topCampaigns,
                recent_contributions: recentContributions,
              },
            },
            {
              status: 200,
              headers: D1_EDGE_HEADERS,
            }
          );
        }

        // 13B. All 7 Native WP Analytics Types + `role-analytics`
        if (type === "role-analytics" || NATIVE_WP_ANALYTICS_TYPES.has(type)) {
          const campSql =
            requestedCampaignId > 0
              ? `SELECT * FROM campaigns WHERE id = ? AND LOWER(TRIM(COALESCE(status, ''))) NOT IN ('trash', 'trashed')`
              : `SELECT * FROM campaigns WHERE LOWER(TRIM(COALESCE(status, ''))) NOT IN ('trash', 'trashed') ORDER BY id DESC`;
          const campBinds =
            requestedCampaignId > 0 ? [requestedCampaignId] : [];

          const donSql =
            `SELECT
               d.*,
               dn.first_name AS joined_donor_first_name,
               dn.last_name AS joined_donor_last_name,
               dn.email AS joined_donor_email,
               dn.phone AS joined_donor_phone,
               dn.username AS joined_donor_username,
               u.name AS joined_user_name,
               u.email AS joined_user_email,
               u.username AS joined_user_username
             FROM donations d
             INNER JOIN campaigns c ON d.campaign_id = c.id
             LEFT JOIN donors dn ON d.donor_id > 0 AND d.donor_id = dn.id
             LEFT JOIN users u ON d.donor_id > 0 AND d.donor_id = u.id
             WHERE LOWER(TRIM(COALESCE(c.status, ''))) NOT IN ('trash', 'trashed')
               AND ${completedDonationSqlPredicate("d")}` +
            (requestedCampaignId > 0 ? ` AND d.campaign_id = ?` : "") +
            ` ORDER BY d.created_at DESC, d.id DESC`;
          const donBinds =
            requestedCampaignId > 0 ? [requestedCampaignId] : [];

          const [campRes, donRes] = await db.batch([
            db.prepare(campSql).bind(...campBinds),
            db.prepare(donSql).bind(...donBinds),
          ]);

          const campaignsList = (campRes?.results || []).map((c: any) => ({
            ...c,
            id: Number(c.id),
            images: safeParse(c.images) ?? [],
            author: safeParse(c.author),
            fundraiser: safeParse(c.fundraiser),
            has_goal:
              c.has_goal === undefined || c.has_goal === null
                ? Number(c.goal_amount || 0) > 0
                : isTruthyFlag(c.has_goal),
            is_ended: isTruthyFlag(c.is_ended),
            is_paused: isTruthyFlag(c.is_paused),
            is_hidden: isTruthyFlag(c.is_hidden),
            is_launched: isTruthyFlag(c.is_launched),
          }));

          const campaignsMap = new Map<number, any>();
          for (const c of campaignsList) {
            if (c.id > 0) campaignsMap.set(c.id, c);
          }

          const rawPaidRows = (donRes?.results || []).filter(
            (r: any) =>
              isPaidDonationRow(r) &&
              campaignsMap.has(Number(r?.campaign_id || 0))
          );

          // Batch lookup guest emails in `users` & `donors` so guest + registered donations link 100%
          const parsedEntries = rawPaidRows.map((r: any) => ({
            row: r,
            parsedDonor: safeParse(r.donor),
          }));

          const candidateEmails = new Set<string>();
          for (const entry of parsedEntries) {
            for (const tok of extractServerDonorTokens(
              entry.row,
              entry.parsedDonor
            )) {
              if (tok.startsWith("email:")) {
                candidateEmails.add(tok.slice(6));
              }
            }
          }

          const directoryById = new Map<number, AdminDonorDirectoryEntry>();
          const directoryByEmail = new Map<string, AdminDonorDirectoryEntry>();

          if (candidateEmails.size > 0) {
            const lookupStmts: Array<{ kind: "users" | "donors"; stmt: any }> =
              [];
            for (const emailChunk of chunkArray(
              Array.from(candidateEmails),
              40
            )) {
              const ph = emailChunk.map(() => "?").join(",");
              lookupStmts.push({
                kind: "users",
                stmt: db
                  .prepare(
                    `SELECT id, username, name, email FROM users WHERE LOWER(TRIM(email)) IN (${ph})`
                  )
                  .bind(...emailChunk),
              });
              lookupStmts.push({
                kind: "donors",
                stmt: db
                  .prepare(
                    `SELECT id, first_name, last_name, email, username, phone FROM donors WHERE LOWER(COALESCE(status, 'active')) NOT IN ('trash', 'trashed') AND LOWER(TRIM(email)) IN (${ph})`
                  )
                  .bind(...emailChunk),
              });
            }

            const lookupRes = await db.batch(lookupStmts.map((s) => s.stmt));
            for (let i = 0; i < lookupStmts.length; i += 1) {
              if (lookupStmts[i].kind !== "users") continue;
              for (const u of lookupRes[i]?.results || []) {
                const uid = parseServerDonorId(u?.id) ?? 0;
                if (!uid) continue;
                const full = cleanText(u?.name);
                const parts = full ? full.split(/\s+/).filter(Boolean) : [];
                const em = normalizeServerDonorEmail(u?.email) || "";
                const entry: AdminDonorDirectoryEntry = {
                  id: uid,
                  first_name: parts[0] || "",
                  last_name: parts.slice(1).join(" "),
                  email: em,
                  username: cleanText(u?.username) || null,
                  phone: null,
                };
                directoryById.set(uid, entry);
                if (em) directoryByEmail.set(em, entry);
              }
            }

            for (let i = 0; i < lookupStmts.length; i += 1) {
              if (lookupStmts[i].kind !== "donors") continue;
              for (const dn of lookupRes[i]?.results || []) {
                const did = parseServerDonorId(dn?.id) ?? 0;
                if (!did) continue;
                const prior = directoryById.get(did);
                const em =
                  normalizeServerDonorEmail(dn?.email) || prior?.email || "";
                const entry: AdminDonorDirectoryEntry = {
                  id: did,
                  first_name:
                    cleanText(dn?.first_name) || prior?.first_name || "",
                  last_name:
                    cleanText(dn?.last_name) || prior?.last_name || "",
                  email: em,
                  username:
                    cleanText(dn?.username) || prior?.username || null,
                  phone: cleanText(dn?.phone) || prior?.phone || null,
                };
                directoryById.set(did, entry);
                if (em) directoryByEmail.set(em, entry);
              }
            }
          }

          const resolveKey = buildServerDonorKeyResolver(
            parsedEntries,
            directoryById,
            directoryByEmail
          );

          const seenDonationKeys = new Set<string>();
          const preparedDonations: AdminPreparedDonation[] = [];

          for (let i = 0; i < parsedEntries.length; i += 1) {
            const { row, parsedDonor } = parsedEntries[i];
            const idNum = parseServerDonorId(row?.id) ?? 0;
            const uidStr = cleanText(row?.uid);
            const dedupeKey =
              idNum > 0
                ? `id:${idNum}`
                : uidStr
                  ? `uid:${uidStr}`
                  : `idx:${i}`;
            if (seenDonationKeys.has(dedupeKey)) continue;
            seenDonationKeys.add(dedupeKey);

            const amountMicro5 = toAmountMicro5(row?.amount);
            const { gatewayFeeMicro5, platformFeeMicro5 } =
              resolveRowFeesMicro5(row);
            const netMicro5 = Math.max(
              0,
              amountMicro5 - (gatewayFeeMicro5 + platformFeeMicro5)
            );
            const createdAt = cleanText(row?.created_at);

            preparedDonations.push({
              row,
              parsedDonor,
              id: idNum,
              uid: uidStr,
              dedupeKey,
              campaignId: Number(row?.campaign_id || 0),
              ymd: extractYmd(createdAt),
              createdAt,
              updatedAt: cleanText(row?.updated_at) || createdAt,
              sortTs: parseTimestamp(createdAt),
              amountMicro5,
              gatewayFeeMicro5,
              platformFeeMicro5,
              netMicro5,
              isAnonymous: isTruthyFlag(row?.is_anonymous),
              isManual: isTruthyFlag(row?.is_manual),
              canonicalDonorKey: resolveKey(row, parsedDonor, i),
            });
          }

          const sectionData = buildAdminWpAnalyticsSections({
            requestedType: type,
            allDates,
            startDate: rawStartDate,
            endDate: rawEndDate,
            campaignsList,
            campaignsMap,
            preparedDonations,
            directoryById,
            directoryByEmail,
          });

          return NextResponse.json(
            {
              success: true,
              data: sectionData,
              message: "Analytics Fetched Successfuly.",
            },
            {
              status: 200,
              headers: D1_EDGE_HEADERS,
            }
          );
        }
      } catch (error) {
        console.error(
          "🔥 D1 ANALYTICS INTERCEPT FAILED, FALLING BACK TO WP:",
          error
        );
      }
    }

    // Safe WP Fallback when `type === "role-analytics"` (never forwards `type=role-analytics` to WP!)
    if (type === "role-analytics") {
      const apiKey =
        process.env.GROWFUND_CLIENT_API_KEY ||
        process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
        "";
      const wpHeaders: Record<string, string> = {
        Accept: "application/json",
        Authorization: auth.authorization,
        ...(apiKey ? { "X-API-Key": apiKey } : {}),
      };

      const todayIso = new Date().toISOString().slice(0, 10);
      const fbStart = !allDates && rawStartDate ? rawStartDate : "2020-01-01";
      const fbEnd = !allDates && rawEndDate ? rawEndDate : todayIso;

      const wpTypes = [
        "metrics",
        "revenue-chart",
        "revenue-breakdown",
        "donor-over-time",
        "top-campaigns",
        "top-donors",
        "recent-contributions",
      ] as const;

      const settled = await Promise.all(
        wpTypes.map((t) => {
          const qs = new URLSearchParams({
            type: t,
            start_date: fbStart,
            end_date: fbEnd,
          });
          if (requestedCampaignId > 0) {
            qs.set("campaign_id", String(requestedCampaignId));
          }
          return growfundJson(
            `${apiBase}/analytics?${qs.toString()}`,
            { method: "GET", headers: wpHeaders },
            10_000
          );
        })
      );

      const pickData = (idx: number, fallbackVal: any) => {
        const item = settled[idx];
        const rec =
          item.response.ok && item.data && typeof item.data === "object"
            ? (item.data as Record<string, any>)
            : null;
        return rec && rec.data !== undefined ? rec.data : fallbackVal;
      };

      const rawRecent = pickData(6, []);
      const completedRecent = Array.isArray(rawRecent)
        ? rawRecent.filter(isPaidDonationRow)
        : [];

      return NextResponse.json(
        {
          success: true,
          data: {
            metrics: pickData(0, null),
            revenue_chart: pickData(1, []),
            revenue_breakdown: pickData(2, []),
            donor_over_time: pickData(3, []),
            top_campaigns: pickData(4, []),
            top_donors: pickData(5, []),
            recent_contributions: completedRecent,
          },
          message: "Analytics Fetched Successfuly.",
        },
        { status: 200, headers: WP_FALLBACK_HEADERS }
      );
    }
  }

  // =========================================================
  // WORDPRESS PROXY FALLBACK (Mutations & Non-D1 Endpoints)
  // =========================================================
  const target = new URL(`${apiBase}/${backendPath}`);
  req.nextUrl.searchParams.forEach((value, key) => {
    if (
      key === "campaign_ids" ||
      key === "donor_email" ||
      key === "include_summary" ||
      key === "all_dates" ||
      key === "fetch_start" ||
      key === "fetch_end" ||
      key === "bypass_d1" ||
      (key === "fundraiser_id" &&
        (backendPath === "donations/paginated" ||
          backendPath === "activities/paginated"))
    ) {
      return;
    }

    if (key === "status" && value.includes(",")) {
      target.searchParams.append("status", "all");
      return;
    }

    target.searchParams.append(key, value);
  });

  const apiKey =
    process.env.GROWFUND_CLIENT_API_KEY ||
    process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
    "";
  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: auth.authorization,
  };

  const needsSystemToken =
    method === "GET" &&
    /^(campaigns(?:\/|$)|users(?:\/|$)|activities(?:\/|$))/.test(backendPath);

  if (needsSystemToken) {
    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          message:
            "GrowFund API key is not configured on the frontend server. Set GROWFUND_CLIENT_API_KEY in the deployment environment.",
        },
        { status: 500 }
      );
    }

    try {
      const sysToken = await getSystemToken(req.nextUrl.origin, {
        kvOverride: kv,
      });
      headers.Authorization = `Bearer ${sysToken}`;
      headers["X-API-Key"] = apiKey;
    } catch (error) {
      return NextResponse.json(
        {
          success: false,
          message:
            error instanceof Error
              ? error.message
              : "Unable to obtain GrowFund system token.",
        },
        { status: 502 }
      );
    }
  } else if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  const incomingContentType = req.headers.get("content-type") || "";
  const isMultipartOrBinary =
    incomingContentType.toLowerCase().includes("multipart/form-data") ||
    incomingContentType.toLowerCase().includes("application/octet-stream");

  let body: BodyInit | undefined;
  let sendViaDirectBinaryFetch = false;
  let withdrawalMutationMeta: {
    id?: number;
    action?: string;
    hasAttachment?: boolean;
  } | null = null;

  if (method !== "GET") {
    if (isMultipartOrBinary) {
      const rawBuffer = await req.arrayBuffer();
      if (rawBuffer.byteLength > 0) {
        body = rawBuffer;
        headers["Content-Type"] = incomingContentType;
        sendViaDirectBinaryFetch = true;

        if (backendPath === "fundraiser/withdrawal/request/update-status") {
          const bytes = new Uint8Array(rawBuffer);
          const headText = new TextDecoder().decode(
            bytes.subarray(0, Math.min(bytes.byteLength, 2048))
          );
          const idMatch = headText.match(
            /name="withdrawal_request_id"\r?\n\r?\n(\d+)/
          );
          const actionMatch = headText.match(
            /name="action"\r?\n\r?\n(approve|decline)/
          );
          const hasFilePart = /name="attachment";\s*filename="[^"]+"/.test(
            headText
          );
          withdrawalMutationMeta = {
            id: idMatch ? Number(idMatch[1]) : undefined,
            action: actionMatch ? actionMatch[1] : undefined,
            hasAttachment: hasFilePart,
          };
        }
      }
    } else {
      const textBody =
        preReadAnalyticsBodyText !== null
          ? preReadAnalyticsBodyText
          : await req.text();
      if (textBody) {
        let convertedToMultipart = false;

        if (backendPath === "fundraiser/withdrawal/request/update-status") {
          try {
            const parsed = JSON.parse(textBody);
            const reqId =
              Number(parsed?.withdrawal_request_id || 0) || undefined;
            const act =
              typeof parsed?.action === "string" ? parsed.action : undefined;
            const base64File =
              typeof parsed?.attachment_base64 === "string"
                ? parsed.attachment_base64.trim()
                : "";

            withdrawalMutationMeta = {
              id: reqId,
              action: act,
              hasAttachment: Boolean(base64File),
            };

            if (reqId && act === "approve" && base64File) {
              const fileBytes = decodeBase64ToUint8Array(base64File);
              const multipart = buildWithdrawalMultipartBody({
                withdrawalRequestId: reqId,
                action: act,
                fileBytes,
                fileName:
                  typeof parsed?.attachment_name === "string" &&
                  parsed.attachment_name.trim()
                    ? parsed.attachment_name.trim()
                    : "invoice.png",
                mimeType:
                  typeof parsed?.attachment_type === "string" &&
                  parsed.attachment_type.trim()
                    ? parsed.attachment_type.trim()
                    : "image/png",
              });

              body = multipart.body;
              headers["Content-Type"] = multipart.contentType;
              sendViaDirectBinaryFetch = true;
              convertedToMultipart = true;
            } else if (reqId && act === "approve") {
              body = JSON.stringify({
                withdrawal_request_id: reqId,
                action: "approve",
              });
              headers["Content-Type"] = "application/json";
              convertedToMultipart = true;
            }
          } catch {
            // Fall through to standard text forwarding
          }
        }

        if (!convertedToMultipart) {
          body = textBody;
          headers["Content-Type"] = incomingContentType || "application/json";
        }
      }
    }
  }

  const sendUpstream = async () => {
    if (!sendViaDirectBinaryFetch) {
      return growfundJson(target.toString(), {
        method,
        headers,
        body,
      });
    }

    const directRes = await fetch(target.toString(), {
      method,
      headers,
      body,
    });
    const rawText = await directRes.text();
    let parsedData: any = null;
    try {
      parsedData = rawText ? JSON.parse(rawText.trim()) : {};
    } catch {
      parsedData = {
        success: directRes.ok,
        message: rawText || `Upstream status ${directRes.status}`,
      };
    }
    return { response: directRes, data: parsedData };
  };

  try {
    let { response, data }: { response: any; data: any } = await sendUpstream();

    if (
      needsSystemToken &&
      apiKey &&
      (response.status === 401 || response.status === 403)
    ) {
      try {
        const refreshedToken = await getSystemToken(req.nextUrl.origin, {
          forceRefresh: true,
          kvOverride: kv,
        });
        headers.Authorization = `Bearer ${refreshedToken}`;
        ({ response, data } = await sendUpstream());
      } catch {
        // Keep original 401/403 response if refresh also fails
      }
    }

    // Write-through status & attachment flag to D1 so the Withdrawals table updates immediately
    if (
      db &&
      response.ok &&
      data?.success !== false &&
      backendPath === "fundraiser/withdrawal/request/update-status" &&
      withdrawalMutationMeta?.id &&
      (withdrawalMutationMeta.action === "approve" ||
        withdrawalMutationMeta.action === "decline")
    ) {
      const nextD1Status =
        withdrawalMutationMeta.action === "approve" ? "approved" : "rejected";
      try {
        if (
          withdrawalMutationMeta.action === "approve" &&
          withdrawalMutationMeta.hasAttachment
        ) {
          try {
            await db
              .prepare(
                `UPDATE withdrawal_requests SET status = ?, has_attachment = 1 WHERE id = ?`
              )
              .bind(nextD1Status, withdrawalMutationMeta.id)
              .run();
          } catch {
            try {
              await db
                .prepare(
                  `UPDATE withdrawal_requests SET status = ?, attachment = COALESCE(NULLIF(attachment, ''), 'attached') WHERE id = ?`
                )
                .bind(nextD1Status, withdrawalMutationMeta.id)
                .run();
            } catch {
              await db
                .prepare(
                  `UPDATE withdrawal_requests SET status = ? WHERE id = ?`
                )
                .bind(nextD1Status, withdrawalMutationMeta.id)
                .run();
            }
          }
        } else {
          await db
            .prepare(`UPDATE withdrawal_requests SET status = ? WHERE id = ?`)
            .bind(nextD1Status, withdrawalMutationMeta.id)
            .run();
        }
      } catch (d1Err) {
        console.warn("D1 withdrawal write-through skipped:", d1Err);
      }
    }

    const record =
      data && typeof data === "object" && !Array.isArray(data)
        ? (data as Record<string, unknown>)
        : null;

    if (
      !response.ok &&
      /api key/i.test(
        String(
          record?.message ||
            (record?.data as Record<string, unknown> | undefined)?.message ||
            ""
        )
      ) &&
      !apiKey
    ) {
      return NextResponse.json(
        {
          ...(record ?? {}),
          message:
            "GrowFund API key is not configured on the frontend server. Set GROWFUND_CLIENT_API_KEY in the deployment environment.",
        },
        { status: response.status }
      );
    }

    // Filter out non-completed rows if WP fallback served `recent-contributions`
    if (
      response.ok &&
      backendPath === "analytics" &&
      req.nextUrl.searchParams.get("type") === "recent-contributions" &&
      record &&
      Array.isArray(record.data)
    ) {
      return NextResponse.json(
        {
          ...record,
          data: record.data.filter(isPaidDonationRow),
        },
        { status: response.status, headers: WP_FALLBACK_HEADERS }
      );
    }

    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    console.error("🔥 PROXY CRASHED:", error);
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Admin request failed.",
      },
      { status: 500 }
    );
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    return await proxy(req, context, "GET");
  } catch (error) {
    console.error("💥 FATAL GET ERROR:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    return await proxy(req, context, "POST");
  } catch (error) {
    console.error("💥 FATAL POST ERROR:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    return await proxy(req, context, "DELETE");
  } catch (error) {
    console.error("💥 FATAL DELETE ERROR:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}