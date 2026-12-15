import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import {
  apiBase,
  combinedHeaders,
  getSystemToken,
  growfundJson,
  requireUser,
} from "../campaigns/_server";
import {
  buildFundraiserSqlMatch,
  extractRows,
  isAdminUser,
  isListedAsFundraiser,
  isTruthyFlag,
  ownedCampaigns,
  safeParseJson,
} from "../_owned";

const WP_TIMEOUT_MS = 10_000;

// Set to `true` only if your D1 sync script stores raw integer cents in `donations.amount`
const D1_AMOUNT_IS_CENTS = false;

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

const COMPLETED_STATUSES = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_STATUSES = new Set([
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
  "trash",
  "trashed",
]);

const PLACEHOLDER_EMAILS = new Set([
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

const PLACEHOLDER_LOCAL_PARTS = new Set([
  "guest",
  "anonymous",
  "noemail",
  "no-email",
  "noreply",
  "no-reply",
]);

const PLACEHOLDER_NAMES = new Set([
  "anonymous",
  "guest",
  "guest donor",
  "unknown",
  "unknown donor",
  "—",
  "-",
]);

interface AnalyticsIntervalBucket {
  label: string;
  donorOverTimeLabel: string;
  startKey: string;
  endKey: string;
}

interface PreparedCompletedDonation {
  row: any;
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
  opaqueDonorKey: string;
}

interface DonorDirectoryEntry {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  username: string | null;
  phone: string | null;
}

/* -------------------------------------------------------------------------- */
/*       5-Decimal Exact Financial Helpers (10^-5 Units, No Rounding Up)      */
/* -------------------------------------------------------------------------- */

function isSimpleDecimal(input: string): boolean {
  if (!input) return false;
  let dotCount = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === ".") {
      dotCount += 1;
      if (dotCount > 1) return false;
    } else {
      const code = ch.charCodeAt(0);
      if (code < 48 || code > 57) return false;
    }
  }
  return input !== ".";
}

function decimalToScaledInt(value: unknown, decimals: number): number {
  if (value === null || value === undefined || value === "") return 0;

  let str = "";
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/^[-+]/, "");
    if (!trimmed) return 0;
    if (isSimpleDecimal(trimmed)) {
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

  const parts = str.split(".");
  const wholePart = parts[0] || "0";
  const rawFrac = parts[1] || "";
  const scaledFrac: string = rawFrac.slice(0, decimals).padEnd(decimals, "0");
  const wholeNum: number = Number(wholePart) || 0;
  const fracNum: number = Number(scaledFrac) || 0;
  return wholeNum * Math.pow(10, decimals) + fracNum;
}

function toAmountMicro5(rawAmount: unknown): number {
  return decimalToScaledInt(rawAmount, D1_AMOUNT_IS_CENTS ? 3 : 5);
}

function toFeeMicro5(rawFee: unknown): number {
  return decimalToScaledInt(rawFee, 3);
}

function micro5ToFixed5String(micro5: number): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return String(whole) + "." + frac;
}

function micro5ToExactNumber(micro5: number): number {
  return Number(micro5ToFixed5String(micro5));
}

/**
 * Extracts checkout-recorded gateway & platform fees in 10^-5 micro5 units:
 * 1. Uses D1 `gateway_fee` / `platform_fee` columns (minor units / cents) when present.
 * 2. Falls back to parsing `[GFCM fees] Total Gateway Fee: $X | Platform Fee: $Y` from `notes`
 *    when rows come from WordPress REST API fallback (`DonationDTO`).
 */
function resolveFeesMicro5(row: any): {
  gatewayFeeMicro5: number;
  platformFeeMicro5: number;
} {
  const hasDirectCols =
    (row?.gateway_fee !== undefined && row?.gateway_fee !== null) ||
    (row?.platform_fee !== undefined && row?.platform_fee !== null);

  if (hasDirectCols) {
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

/* -------------------------------------------------------------------------- */
/*                     Data, Date & Donor Identity Helpers                    */
/* -------------------------------------------------------------------------- */

function firstVal(record: any, ...keys: string[]): any {
  for (const key of keys) {
    const parts = key.split(".");
    let current = record;
    for (const part of parts) {
      if (typeof current === "string" && current.trim().startsWith("{")) {
        current = safeParseJson(current);
      }
      current = current?.[part];
    }
    if (current !== undefined && current !== null && current !== "") {
      return current;
    }
  }
  return undefined;
}

function cleanText(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = String(val).trim();
  if (!str) return "";
  const lower = str.toLowerCase();
  if (lower === "null" || lower === "undefined") return "";
  return str;
}

function parsePositiveInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") {
    return null;
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return null;
  const n = Number(str);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function normalizeValidEmail(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().toLowerCase();
  if (!cleaned || PLACEHOLDER_EMAILS.has(cleaned)) return null;

  const atIdx = cleaned.indexOf("@");
  if (atIdx <= 0 || atIdx === cleaned.length - 1) return null;

  const localPart = cleaned.slice(0, atIdx);
  const domain = cleaned.slice(atIdx + 1);
  if (
    !domain.includes(".") ||
    domain.startsWith(".") ||
    domain.endsWith(".") ||
    PLACEHOLDER_LOCAL_PARTS.has(localPart)
  ) {
    return null;
  }

  return cleaned;
}

function isIsoYmd(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function extractYmd(raw: unknown): string | null {
  if (!raw) return null;
  const str = String(raw).trim();
  const m = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

function parseTimestamp(raw: unknown): number {
  if (!raw) return 0;
  const str = String(raw).trim();
  if (!str) return 0;
  if (isIsoYmd(str)) {
    const t = new Date(`${str}T00:00:00Z`).getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const t = new Date(normalized).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function dateRawOf(row: any): string {
  return String(
    firstVal(
      row,
      "created_at",
      "date_created",
      "date",
      "created",
      "paid_at",
      "completed_at"
    ) ?? ""
  ).trim();
}

function campaignIdOf(row: any): number {
  const n = Number(firstVal(row, "campaign_id", "campaign.id", "fund_id") ?? 0);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

/**
 * Primary donation `status` takes priority over `payment_status`.
 */
function isCompletedDonation(row: any): boolean {
  if (!row || typeof row !== "object") return false;
  if (row?.is_trashed === true || row?.is_deleted === true) return false;

  const rawStatus = String(firstVal(row, "status", "donation_status") ?? "")
    .trim()
    .toLowerCase();
  const payStatus = String(
    firstVal(row, "payment_status", "order_status") ?? ""
  )
    .trim()
    .toLowerCase();

  if (
    rawStatus === "trash" ||
    rawStatus === "trashed" ||
    payStatus === "trash" ||
    payStatus === "trashed"
  ) {
    return false;
  }

  if (rawStatus) {
    if (NON_COMPLETED_STATUSES.has(rawStatus)) return false;
    if (COMPLETED_STATUSES.has(rawStatus)) return true;
  }

  if (payStatus) {
    if (NON_COMPLETED_STATUSES.has(payStatus)) return false;
    if (COMPLETED_STATUSES.has(payStatus)) return true;
  }

  return false;
}

function extractDonorTokens(row: any): string[] {
  const donorObj = safeParseJson(row?.donor);
  const userObj = safeParseJson(row?.user);
  const d =
    donorObj && typeof donorObj === "object" && !Array.isArray(donorObj)
      ? donorObj
      : null;
  const u =
    userObj && typeof userObj === "object" && !Array.isArray(userObj)
      ? userObj
      : null;
  const dBilling = safeParseJson(d?.billing_address);
  const rowBilling = safeParseJson(row?.billing_address);

  const tokens: string[] = [];
  const seen = new Set<string>();

  const idCandidates = [
    row?.donor_id,
    d?.id,
    d?.ID,
    d?.donor_id,
    d?.user_id,
    u?.id,
    u?.ID,
    u?.user_id,
  ];

  const emailCandidates = [
    d?.email,
    d?.user_email,
    d?.donor_email,
    d?.billing_email,
    dBilling?.email,
    u?.email,
    u?.user_email,
    row?.donor_email,
    row?.email,
    row?.user_email,
    row?.billing_email,
    rowBilling?.email,
    row?.joined_donor_email,
    row?.joined_user_email,
  ];

  for (const c of idCandidates) {
    const id = parsePositiveInt(c);
    if (id !== null) {
      const tok = `id:${id}`;
      if (!seen.has(tok)) {
        seen.add(tok);
        tokens.push(tok);
      }
    }
  }

  for (const c of emailCandidates) {
    const em = normalizeValidEmail(c);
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

function hashOpaqueDonorKey(scopeKey: string, canonicalRoot: string): string {
  const salt =
    process.env.GROWFUND_CLIENT_API_KEY ||
    process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
    "hiilbox-donor-key";
  const input = `${salt}:${scopeKey}:${canonicalRoot}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `dk_${hex1}${hex2}`;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/* -------------------------------------------------------------------------- */
/*          WordPress-Matched Analytics Interval Bucket Builder               */
/* -------------------------------------------------------------------------- */

function buildWpCompatibleBuckets(
  startYmd: string,
  endYmd: string,
  padShortRanges: boolean
): AnalyticsIntervalBucket[] {
  if (!isIsoYmd(startYmd) || !isIsoYmd(endYmd)) return [];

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
  const buckets: AnalyticsIntervalBucket[] = [];

  const fmtMonthDay = (dt: Date) =>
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

      const l1 = fmtMonthDay(d);
      const l2 = fmtMonthDay(chunkEnd);
      let label = l1;
      if (l1 !== l2) {
        const m1 = l1.split(" ")[0];
        const m2 = l2.split(" ")[0];
        label =
          compactSameMonth && m1 === m2
            ? `${l1} - ${l2.split(" ")[1]}`
            : `${l1} - ${l2}`;
      }

      buckets.push({
        label,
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
      const label = fmtMonthYear(current);
      const monthEnd = new Date(
        Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 0)
      );
      const sKey = current.toISOString().slice(0, 10);
      const eKey = monthEnd.toISOString().slice(0, 10);
      buckets.push({
        label,
        donorOverTimeLabel: label,
        startKey: sKey < floorYmd ? floorYmd : sKey,
        endKey: eKey > ceilYmd ? ceilYmd : eKey,
      });
      current = new Date(
        Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1)
      );
    }
  } else {
    // Matches WordPress quarterly labels: "Jan 2025 - Mar 2025" (and "Mar 2025" for donor-over-time)
    let y = actualStart.getUTCFullYear();
    let q = Math.floor(actualStart.getUTCMonth() / 3) + 1;
    const endY = actualEnd.getUTCFullYear();
    const endQ = Math.floor(actualEnd.getUTCMonth() / 3) + 1;

    while (y < endY || (y === endY && q <= endQ)) {
      const qStartDate = new Date(Date.UTC(y, (q - 1) * 3, 1));
      const qEndDate = new Date(Date.UTC(y, q * 3, 0));
      const qStartKey = qStartDate.toISOString().slice(0, 10);
      const qEndKey = qEndDate.toISOString().slice(0, 10);

      const startMonthLabel = fmtMonthYear(qStartDate);
      const endMonthLabel = fmtMonthYear(qEndDate);

      buckets.push({
        label: `${startMonthLabel} - ${endMonthLabel}`,
        donorOverTimeLabel: endMonthLabel,
        startKey: qStartKey < floorYmd ? floorYmd : qStartKey,
        endKey: qEndKey > ceilYmd ? ceilYmd : qEndKey,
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

function computePreviousPeriodBounds(
  startYmd: string,
  endYmd: string
): { prevStartYmd: string; prevEndYmd: string } | null {
  if (!isIsoYmd(startYmd) || !isIsoYmd(endYmd) || startYmd > endYmd) {
    return null;
  }
  const [sy, sm, sd] = startYmd.split("-").map(Number);
  const [ey, em, ed] = endYmd.split("-").map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  const spanDays = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;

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
  if (previous <= 0) {
    return current > 0 ? 100 : 0;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/* -------------------------------------------------------------------------- */
/*          Unified Analytics Dataset Builder (D1 & WP Fallback Shared)       */
/* -------------------------------------------------------------------------- */

function prepareCompletedDonations(params: {
  scopeKey: string;
  rawDonations: any[];
  allowedCampaignIds: Set<number> | null;
  directoryByEmail: Map<string, DonorDirectoryEntry>;
  directoryById: Map<number, DonorDirectoryEntry>;
}): PreparedCompletedDonation[] {
  const {
    scopeKey,
    rawDonations,
    allowedCampaignIds,
    directoryByEmail,
    directoryById,
  } = params;

  const seenKeys = new Set<string>();
  const filteredRaw: Array<{ row: any; id: number; uid: string; key: string; cid: number }> = [];

  for (let i = 0; i < rawDonations.length; i += 1) {
    const row = rawDonations[i];
    if (!isCompletedDonation(row)) continue;

    const cid = campaignIdOf(row);
    if (cid <= 0) continue;
    if (allowedCampaignIds && !allowedCampaignIds.has(cid)) continue;

    const id = parsePositiveInt(row?.id ?? row?.donation_id) ?? 0;
    const uid = cleanText(row?.uid);
    const key =
      id > 0
        ? `id:${id}`
        : uid
          ? `uid:${uid}`
          : `tx:${String(row?.transaction_id ?? i)}`;

    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    filteredRaw.push({ row, id, uid, key, cid });
  }

  // Build Union-Find graph over directory profiles + completed donations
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

  for (const [id, entry] of directoryById.entries()) {
    if (id <= 0) continue;
    const idTok = `id:${id}`;
    ensure(idTok);
    const em = normalizeValidEmail(entry.email);
    if (em) union(idTok, `email:${em}`);
  }

  for (const [em, entry] of directoryByEmail.entries()) {
    const validEm = normalizeValidEmail(em);
    if (!validEm) continue;
    const emTok = `email:${validEm}`;
    ensure(emTok);
    if (entry.id > 0) union(`id:${entry.id}`, emTok);
  }

  for (const item of filteredRaw) {
    const tokens = extractDonorTokens(item.row);
    for (let t = 0; t < tokens.length; t += 1) {
      ensure(tokens[t]);
      if (t > 0) union(tokens[0], tokens[t]);
    }
  }

  return filteredRaw.map((item) => {
    const { row, id, uid, key, cid } = item;
    const tokens = extractDonorTokens(row);
    const canonicalDonorKey =
      tokens.length > 0 ? find(tokens[0]) : `anon:${key}`;
    const opaqueDonorKey =
      tokens.length > 0
        ? hashOpaqueDonorKey(scopeKey, canonicalDonorKey)
        : `dk_anon_${id > 0 ? id : uid || key}`;

    const amountMicro5 = toAmountMicro5(
      firstVal(
        row,
        "amount",
        "donation_amount",
        "total",
        "gross_amount",
        "order_total"
      )
    );
    const { gatewayFeeMicro5, platformFeeMicro5 } = resolveFeesMicro5(row);
    const netMicro5 = Math.max(
      0,
      amountMicro5 - (gatewayFeeMicro5 + platformFeeMicro5)
    );
    const createdAt = dateRawOf(row);
    const updatedAt = cleanText(row?.updated_at) || createdAt;
    const ymd = extractYmd(createdAt);

    return {
      row,
      id,
      uid,
      dedupeKey: key,
      campaignId: cid,
      ymd,
      createdAt,
      updatedAt,
      sortTs: parseTimestamp(createdAt),
      amountMicro5,
      gatewayFeeMicro5,
      platformFeeMicro5,
      netMicro5,
      isAnonymous: isTruthyFlag(row?.is_anonymous ?? row?.anonymous),
      isManual: isTruthyFlag(row?.is_manual),
      canonicalDonorKey,
      opaqueDonorKey,
    };
  });
}

function buildOverviewBundleFromPrepared(
  rawCampaigns: any[],
  preparedDonations: PreparedCompletedDonation[]
) {
  const campaignStats = new Map<
    number,
    {
      count: number;
      netMicro5: number;
      grossMicro5: number;
      donors: Set<string>;
    }
  >();

  const leanDonations = preparedDonations.map((d, idx) => {
    let agg = campaignStats.get(d.campaignId);
    if (!agg) {
      agg = {
        count: 0,
        netMicro5: 0,
        grossMicro5: 0,
        donors: new Set<string>(),
      };
      campaignStats.set(d.campaignId, agg);
    }
    agg.count += 1;
    agg.netMicro5 += d.netMicro5;
    agg.grossMicro5 += d.amountMicro5;
    agg.donors.add(d.opaqueDonorKey);

    return {
      id: d.id > 0 ? d.id : d.uid || String(idx + 1),
      uid: d.uid,
      campaign_id: d.campaignId,
      donor_key: d.opaqueDonorKey,
      amount: micro5ToExactNumber(d.amountMicro5),
      gateway_fee: d.row?.gateway_fee ?? 0,
      platform_fee: d.row?.platform_fee ?? 0,
      net_amount: micro5ToExactNumber(d.netMicro5),
      net_amount_exact: micro5ToFixed5String(d.netMicro5),
      status: "completed",
      created_at: d.createdAt,
    };
  });

  const hydratedCampaigns = rawCampaigns
    .filter((c: any) => {
      const st = String(c?.status ?? "").trim().toLowerCase();
      return st !== "trash" && st !== "trashed";
    })
    .map((c: any) => {
      const cid = Number(c?.id ?? 0);
      const agg = campaignStats.get(cid);
      const netMicro5 = agg ? agg.netMicro5 : 0;
      const count = agg ? agg.count : 0;
      const donorCount = agg ? agg.donors.size : 0;
      const parsedImages = safeParseJson(c?.images);
      const goalVal = Number(c?.goal_amount ?? c?.goal ?? 0);

      return {
        id: cid,
        title: String(c?.title || "Campaign #" + String(cid)),
        slug: String(c?.slug || ""),
        status: String(c?.status || "unknown"),
        secondary_status: c?.secondary_status
          ? String(c.secondary_status)
          : null,
        currency: String(c?.currency ?? c?.currency_code ?? "USD").toUpperCase(),
        has_goal:
          c?.has_goal === undefined || c?.has_goal === null
            ? goalVal > 0
            : isTruthyFlag(c.has_goal),
        goal_type: String(c?.goal_type || "raised-amount"),
        goal_amount: goalVal,
        fund_raised: Number(c?.fund_raised ?? c?.raised_amount ?? 0),
        net_raised: micro5ToExactNumber(netMicro5),
        net_raised_exact: micro5ToFixed5String(netMicro5),
        paid_donations_count: count,
        number_of_contributions: count,
        paid_donors_count: donorCount,
        number_of_contributors: donorCount,
        images: Array.isArray(parsedImages) ? parsedImages : [],
        start_date: c?.start_date ?? c?.created_at ?? null,
        end_date: c?.end_date ?? null,
        is_featured: isTruthyFlag(c?.is_featured),
        is_paused: isTruthyFlag(c?.is_paused),
        is_hidden: isTruthyFlag(c?.is_hidden),
        is_launched: isTruthyFlag(c?.is_launched),
        is_ended: isTruthyFlag(c?.is_ended),
      };
    });

  return {
    campaigns: hydratedCampaigns,
    donations: leanDonations,
  };
}

function buildWpAnalyticsResponses(params: {
  requestedType: string;
  isAdmin: boolean;
  allDates: boolean;
  startDate: string;
  endDate: string;
  campaignsMap: Map<number, any>;
  preparedDonations: PreparedCompletedDonation[];
  directoryById: Map<number, DonorDirectoryEntry>;
  directoryByEmail: Map<string, DonorDirectoryEntry>;
}) {
  const {
    requestedType,
    isAdmin,
    allDates,
    startDate,
    endDate,
    campaignsMap,
    preparedDonations,
    directoryById,
    directoryByEmail,
  } = params;

  const filterStart = !allDates && isIsoYmd(startDate) ? startDate : "";
  const filterEnd = !allDates && isIsoYmd(endDate) ? endDate : "";
  const hasDateFilter = Boolean(filterStart || filterEnd);

  const inRangeDonations = preparedDonations.filter((d) => {
    if (!hasDateFilter) return true;
    if (!d.ymd) return false;
    if (filterStart && d.ymd < filterStart) return false;
    if (filterEnd && d.ymd > filterEnd) return false;
    return true;
  });

  // Resolve effective date window for interval charts/tables
  const todayYmd = new Date().toISOString().slice(0, 10);
  let earliestYmd: string | null = null;
  let latestYmd: string | null = null;

  for (const d of preparedDonations) {
    if (!d.ymd) continue;
    if (!earliestYmd || d.ymd < earliestYmd) earliestYmd = d.ymd;
    if (!latestYmd || d.ymd > latestYmd) latestYmd = d.ymd;
  }

  const defaultYearStart = `${new Date().getUTCFullYear()}-01-01`;
  const effectiveStartYmd =
    filterStart || earliestYmd || defaultYearStart;
  const effectiveEndYmd =
    filterEnd ||
    (latestYmd && latestYmd > todayYmd ? latestYmd : todayYmd);
  const safeStartYmd =
    effectiveStartYmd <= effectiveEndYmd
      ? effectiveStartYmd
      : defaultYearStart;

  // 1. Metrics (`type = "metrics"`)
  const buildMetrics = () => {
    let grossMicro5 = 0;
    let netMicro5 = 0;
    const donorsSet = new Set<string>();

    for (const d of inRangeDonations) {
      grossMicro5 += d.amountMicro5;
      netMicro5 += d.netMicro5;
      donorsSet.add(d.opaqueDonorKey);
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
      const prevBounds = computePreviousPeriodBounds(filterStart, filterEnd);
      if (prevBounds) {
        let prevGrossMicro5 = 0;
        let prevNetMicro5 = 0;
        let prevCount = 0;
        const prevDonors = new Set<string>();

        for (const d of preparedDonations) {
          if (
            d.ymd &&
            d.ymd >= prevBounds.prevStartYmd &&
            d.ymd <= prevBounds.prevEndYmd
          ) {
            prevGrossMicro5 += d.amountMicro5;
            prevNetMicro5 += d.netMicro5;
            prevCount += 1;
            prevDonors.add(d.opaqueDonorKey);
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

  // 2. Revenue Chart (`type = "revenue-chart"`)
  const buildRevenueChart = () => {
    const buckets = buildWpCompatibleBuckets(safeStartYmd, effectiveEndYmd, true);
    if (buckets.length === 0) return [];

    const grossByIdx = new Array<number>(buckets.length).fill(0);
    const netByIdx = new Array<number>(buckets.length).fill(0);

    // Populate padded context days from `preparedDonations` when short ranges are padded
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

  // 3. Revenue Breakdown (`type = "revenue-breakdown"`) — exact WP schema!
  const buildRevenueBreakdown = () => {
    const buckets = buildWpCompatibleBuckets(
      safeStartYmd,
      effectiveEndYmd,
      false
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

      groups[idx].donors.add(d.opaqueDonorKey);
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

  // 4. Donor Over Time (`type = "donor-over-time"`) — exact WP schema!
  const buildDonorOverTime = () => {
    const buckets = buildWpCompatibleBuckets(safeStartYmd, effectiveEndYmd, true);
    if (buckets.length === 0) return [];

    // Sort all completed donations chronologically to track cumulative contributions per unique donor
    const chronological = [...preparedDonations]
      .filter((d) => Boolean(d.ymd))
      .sort((a, b) => a.sortTs - b.sortTs || a.id - b.id);

    const cumulativeCountByDonor = new Map<string, number>();
    let cursor = 0;

    return buckets.map((b) => {
      // Advance any donations prior to `b.startKey`
      while (
        cursor < chronological.length &&
        chronological[cursor].ymd! < b.startKey
      ) {
        const dk = chronological[cursor].opaqueDonorKey;
        cumulativeCountByDonor.set(
          dk,
          (cumulativeCountByDonor.get(dk) || 0) + 1
        );
        cursor += 1;
      }

      const activeDonorsInBucket = new Set<string>();
      while (
        cursor < chronological.length &&
        chronological[cursor].ymd! <= b.endKey
      ) {
        const dk = chronological[cursor].opaqueDonorKey;
        cumulativeCountByDonor.set(
          dk,
          (cumulativeCountByDonor.get(dk) || 0) + 1
        );
        activeDonorsInBucket.add(dk);
        cursor += 1;
      }

      let firstTimeTotal = 0;
      let recurringTotal = 0;
      for (const dk of activeDonorsInBucket) {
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

  // 5. Top Campaigns (`type = "top-campaigns"`) — only campaigns with completed donations in range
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
      entry.donors.add(d.opaqueDonorKey);
    }

    return Array.from(byCamp.entries())
      .filter(([, stats]) => stats.count > 0)
      .sort((a, b) => {
        const primaryDiff = isAdmin
          ? b[1].grossMicro5 - a[1].grossMicro5
          : b[1].netMicro5 - a[1].netMicro5;
        if (primaryDiff !== 0) return primaryDiff;
        return (
          b[1].count - a[1].count || b[1].donors.size - a[1].donors.size
        );
      })
      .slice(0, 5)
      .map(([cid, stats]) => {
        const camp = campaignsMap.get(cid) ?? {};
        const parsedImages = safeParseJson(camp?.images);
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

  // 6. Top Donors (`type = "top-donors"`) — privacy-safe for fundraisers
  const buildTopDonors = () => {
    const donorGroups = new Map<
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
      const maskAnon = !isAdmin && d.isAnonymous;
      // Separate anonymous gifts from public gifts in Top Donors for non-admins so identity is never inferred
      const groupKey = maskAnon
        ? `anon:${d.opaqueDonorKey}`
        : `pub:${d.opaqueDonorKey}`;

      let firstName = "";
      let lastName = "";
      let email = "";
      let donorIdStr = "";
      let username: string | null = null;
      let phone: string | null = null;

      if (maskAnon) {
        firstName = "Anonymous";
      } else {
        const parsedDonor = safeParseJson(d.row?.donor);
        const donorObj =
          parsedDonor &&
          typeof parsedDonor === "object" &&
          !Array.isArray(parsedDonor)
            ? parsedDonor
            : {};

        const resolvedId =
          (d.canonicalDonorKey.startsWith("id:")
            ? parsePositiveInt(d.canonicalDonorKey.slice(3))
            : null) ??
          parsePositiveInt(d.row?.donor_id) ??
          parsePositiveInt(donorObj?.id ?? donorObj?.ID ?? donorObj?.user_id);

        const rawEmail =
          normalizeValidEmail(donorObj?.email ?? donorObj?.user_email) ||
          normalizeValidEmail(d.row?.joined_donor_email) ||
          normalizeValidEmail(d.row?.joined_user_email) ||
          (d.canonicalDonorKey.startsWith("email:")
            ? d.canonicalDonorKey.slice(6)
            : null);

        const dirProfile =
          (resolvedId ? directoryById.get(resolvedId) : undefined) ??
          (rawEmail ? directoryByEmail.get(rawEmail) : undefined);

        const finalId = resolvedId ?? (dirProfile?.id || 0);
        donorIdStr = finalId > 0 ? String(finalId) : "";
        email = dirProfile?.email || rawEmail || "";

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

        firstName = PLACEHOLDER_NAMES.has(candFirst.toLowerCase())
          ? ""
          : candFirst;
        lastName = PLACEHOLDER_NAMES.has(candLast.toLowerCase())
          ? ""
          : candLast;

        if (!firstName && !lastName) {
          const full = cleanText(
            donorObj?.display_name ||
              donorObj?.name ||
              d.row?.joined_user_name
          );
          if (full && !PLACEHOLDER_NAMES.has(full.toLowerCase())) {
            const parts = full.split(/\s+/).filter(Boolean);
            firstName = parts[0] || "";
            lastName = parts.slice(1).join(" ");
          } else {
            firstName = d.isAnonymous ? "Anonymous" : "Guest";
          }
        }

        username =
          dirProfile?.username ||
          cleanText(
            donorObj?.username ||
              d.row?.joined_donor_username ||
              d.row?.joined_user_username
          ) ||
          null;
        phone =
          dirProfile?.phone ||
          cleanText(donorObj?.phone || d.row?.joined_donor_phone) ||
          null;
      }

      const existing = donorGroups.get(groupKey);
      if (!existing) {
        donorGroups.set(groupKey, {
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
            PLACEHOLDER_NAMES.has(existing.firstName.toLowerCase())) &&
          firstName &&
          !PLACEHOLDER_NAMES.has(firstName.toLowerCase())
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

    return Array.from(donorGroups.values())
      .sort((a, b) => {
        const diff = isAdmin
          ? b.grossMicro5 - a.grossMicro5
          : b.netMicro5 - a.netMicro5;
        return diff !== 0 ? diff : b.count - a.count;
      })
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

  // 7. Recent Contributions (`type = "recent-contributions"`) — strictly completed donations
  const buildRecentContributions = () => {
    return [...inRangeDonations]
      .sort((a, b) => b.sortTs - a.sortTs || b.id - a.id)
      .slice(0, 6)
      .map((d) => {
        const camp = campaignsMap.get(d.campaignId) ?? {};
        const parsedRowCamp = safeParseJson(d.row?.campaign);
        const campImages = safeParseJson(camp?.images);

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
                author: safeParseJson(camp?.author),
                fundraiser: safeParseJson(camp?.fundraiser),
                is_launched: isTruthyFlag(camp?.is_launched),
              };

        const maskAnon = !isAdmin && d.isAnonymous;
        const parsedDonor = safeParseJson(d.row?.donor);
        let donorObj: any;

        if (maskAnon) {
          donorObj = {
            id: "0",
            first_name: "Anonymous",
            last_name: "",
            email: null,
            username: null,
            phone: null,
            image: null,
            billing_address: null,
            joined_at: null,
            is_verified: false,
            created_by: null,
          };
        } else if (
          parsedDonor &&
          typeof parsedDonor === "object" &&
          !Array.isArray(parsedDonor)
        ) {
          const joinedEmail =
            normalizeValidEmail(d.row?.joined_donor_email) ||
            normalizeValidEmail(d.row?.joined_user_email);
          donorObj = {
            ...parsedDonor,
            email: parsedDonor.email || joinedEmail || null,
          };
        } else {
          donorObj = {
            id: d.row?.donor_id ? String(d.row.donor_id) : "0",
            first_name: cleanText(d.row?.joined_donor_first_name) || "Guest",
            last_name: cleanText(d.row?.joined_donor_last_name),
            email:
              normalizeValidEmail(d.row?.joined_donor_email) ||
              normalizeValidEmail(d.row?.joined_user_email) ||
              null,
          };
        }

        return {
          id: String(d.id > 0 ? d.id : d.uid),
          uid: d.uid,
          donor_key: d.opaqueDonorKey,
          campaign_id: d.campaignId,
          campaign: campaignObj,
          fund: safeParseJson(d.row?.fund),
          donor: donorObj,
          amount: micro5ToExactNumber(d.amountMicro5),
          gateway_fee: d.row?.gateway_fee ?? 0,
          platform_fee: d.row?.platform_fee ?? 0,
          net_amount: micro5ToExactNumber(d.netMicro5),
          net_amount_exact: micro5ToFixed5String(d.netMicro5),
          notes: d.row?.notes ?? null,
          status: "completed",
          transaction_id: d.row?.transaction_id ?? null,
          payment_method: safeParseJson(d.row?.payment_method),
          payment_status: d.row?.payment_status || "paid",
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
    default:
      return {
        metrics: buildMetrics(),
        revenue_chart: buildRevenueChart(),
        revenue_breakdown: buildRevenueBreakdown(),
        donor_over_time: buildDonorOverTime(),
        top_campaigns: buildTopCampaigns(),
        top_donors: buildTopDonors(),
        recent_contributions: buildRecentContributions(),
      };
  }
}

async function getD1Database(): Promise<any> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return (env as Record<string, any> | undefined)?.growfund_db ?? null;
  } catch {
    return null;
  }
}

async function loadD1ScopedAnalyticsData(params: {
  db: any;
  isAdmin: boolean;
  userId: number;
  requestedCampaignId: number;
}): Promise<{
  ok: boolean;
  forbidden?: boolean;
  campaigns: any[];
  campaignsMap: Map<number, any>;
  rawDonations: any[];
  directoryById: Map<number, DonorDirectoryEntry>;
  directoryByEmail: Map<string, DonorDirectoryEntry>;
}> {
  const { db, isAdmin, userId, requestedCampaignId } = params;

  const empty = {
    ok: false,
    campaigns: [],
    campaignsMap: new Map<number, any>(),
    rawDonations: [],
    directoryById: new Map<number, DonorDirectoryEntry>(),
    directoryByEmail: new Map<string, DonorDirectoryEntry>(),
  };

  let campaignsSql =
    "SELECT " +
    "c.id, c.title, c.slug, c.images, c.status, c.has_goal, c.goal_type, " +
    "c.goal_amount, c.fund_raised, c.start_date, c.end_date, " +
    "c.is_featured, c.is_paused, c.is_hidden, c.is_launched, c.is_ended, " +
    "c.author, c.fundraiser " +
    "FROM campaigns c " +
    "WHERE LOWER(TRIM(COALESCE(c.status, ''))) NOT IN ('trash', 'trashed')";
  const campBinds: any[] = [];

  if (!isAdmin) {
    campaignsSql += " AND " + buildFundraiserSqlMatch("c.fundraiser");
    campBinds.push(userId, userId);
  }
  if (requestedCampaignId > 0) {
    campaignsSql += " AND c.id = ?";
    campBinds.push(requestedCampaignId);
  }
  campaignsSql += " ORDER BY c.id DESC";

  let donationsSql =
    "SELECT " +
    "d.id, d.uid, d.transaction_id, d.campaign_id, d.donor_id, d.donor, d.fund, " +
    "d.is_anonymous, d.is_manual, d.amount, d.gateway_fee, d.platform_fee, " +
    "d.notes, d.status, d.payment_status, d.payment_method, d.created_at, d.updated_at, " +
    "dn.first_name AS joined_donor_first_name, " +
    "dn.last_name AS joined_donor_last_name, " +
    "dn.email AS joined_donor_email, " +
    "dn.phone AS joined_donor_phone, " +
    "dn.username AS joined_donor_username, " +
    "u.name AS joined_user_name, " +
    "u.email AS joined_user_email, " +
    "u.username AS joined_user_username " +
    "FROM donations d " +
    "INNER JOIN campaigns c ON d.campaign_id = c.id " +
    "LEFT JOIN donors dn ON d.donor_id > 0 AND d.donor_id = dn.id " +
    "LEFT JOIN users u ON d.donor_id > 0 AND d.donor_id = u.id " +
    "WHERE LOWER(TRIM(COALESCE(c.status, ''))) NOT IN ('trash', 'trashed') " +
    "AND LOWER(TRIM(COALESCE(d.status, ''))) NOT IN ('trash', 'trashed', 'pending', 'processing', 'on-hold', 'unpaid', 'failed', 'cancelled', 'canceled', 'declined', 'rejected', 'refunded')";
  const donBinds: any[] = [];

  if (!isAdmin) {
    donationsSql += " AND " + buildFundraiserSqlMatch("c.fundraiser");
    donBinds.push(userId, userId);
  }
  if (requestedCampaignId > 0) {
    donationsSql += " AND d.campaign_id = ?";
    donBinds.push(requestedCampaignId);
  }
  donationsSql += " ORDER BY d.created_at DESC, d.id DESC";

  const [campRes, donRes, probeRes] = await db.batch([
    db.prepare(campaignsSql).bind(...campBinds),
    db.prepare(donationsSql).bind(...donBinds),
    db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
  ]);

  if (!probeRes?.results?.length) {
    return empty;
  }

  let scopedCampaigns = (campRes?.results || []).map((c: any) => ({
    ...c,
    id: Number(c.id),
    fundraiser: safeParseJson(c.fundraiser),
    author: safeParseJson(c.author),
  }));

  if (!isAdmin) {
    scopedCampaigns = scopedCampaigns.filter((c: any) =>
      isListedAsFundraiser(c, userId)
    );
    if (requestedCampaignId > 0 && scopedCampaigns.length === 0) {
      return { ...empty, ok: true, forbidden: true };
    }
  }

  const campaignsMap = new Map<number, any>();
  for (const c of scopedCampaigns) {
    if (c.id > 0) campaignsMap.set(c.id, c);
  }

  const rawDonations = (donRes?.results || []).filter((d: any) =>
    campaignsMap.has(campaignIdOf(d))
  );

  // Batch-resolve guest donation emails against `donors` and `users` so guest + registered gifts merge 100%
  const candidateEmails = new Set<string>();
  for (const d of rawDonations) {
    for (const tok of extractDonorTokens(d)) {
      if (tok.startsWith("email:")) {
        candidateEmails.add(tok.slice(6));
      }
    }
  }

  const directoryById = new Map<number, DonorDirectoryEntry>();
  const directoryByEmail = new Map<string, DonorDirectoryEntry>();

  if (candidateEmails.size > 0) {
    const lookupStmts: Array<{ kind: "users" | "donors"; stmt: any }> = [];
    for (const emailChunk of chunkArray(Array.from(candidateEmails), 40)) {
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
        const uid = parsePositiveInt(u?.id) ?? 0;
        if (!uid) continue;
        const full = cleanText(u?.name);
        const parts = full ? full.split(/\s+/).filter(Boolean) : [];
        const em = normalizeValidEmail(u?.email) || "";
        const entry: DonorDirectoryEntry = {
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
        const did = parsePositiveInt(dn?.id) ?? 0;
        if (!did) continue;
        const prior = directoryById.get(did);
        const em =
          normalizeValidEmail(dn?.email) || prior?.email || "";
        const entry: DonorDirectoryEntry = {
          id: did,
          first_name: cleanText(dn?.first_name) || prior?.first_name || "",
          last_name: cleanText(dn?.last_name) || prior?.last_name || "",
          email: em,
          username: cleanText(dn?.username) || prior?.username || null,
          phone: cleanText(dn?.phone) || prior?.phone || null,
        };
        directoryById.set(did, entry);
        if (em) directoryByEmail.set(em, entry);
      }
    }
  }

  return {
    ok: true,
    campaigns: scopedCampaigns,
    campaignsMap,
    rawDonations,
    directoryById,
    directoryByEmail,
  };
}

async function fetchWpFallbackDonationsForCampaigns(
  req: NextRequest,
  userAuthHeader: string,
  campaignIds: number[]
): Promise<any[]> {
  if (campaignIds.length === 0) return [];

  const apiKey =
    process.env.GROWFUND_CLIENT_API_KEY ||
    process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
    "";

  let sysHeaders: Record<string, string> | null = null;
  try {
    const sysToken = await getSystemToken(req.nextUrl.origin);
    sysHeaders = combinedHeaders(sysToken);
  } catch {
    sysHeaders = null;
  }

  const collected: any[] = [];
  let usedSys = false;

  if (sysHeaders) {
    usedSys = true;
    for (const cid of campaignIds) {
      for (let page = 1; page <= 25; page += 1) {
        const q = new URLSearchParams({
          campaign_id: String(cid),
          page: String(page),
          per_page: "100",
          orderby: "id",
          order: "desc",
        });
        const { response, data } = await growfundJson(
          `${apiBase}/donations/paginated?${q.toString()}`,
          { method: "GET", headers: sysHeaders },
          WP_TIMEOUT_MS
        );
        if (!response.ok) {
          if (page === 1 && collected.length === 0) {
            usedSys = false;
          }
          break;
        }
        const batch = extractRows(data);
        collected.push(...batch);
        if (batch.length < 100) break;
      }
      if (!usedSys) break;
    }
  }

  if (!usedSys) {
    for (let page = 1; page <= 25; page += 1) {
      const q = new URLSearchParams({
        page: String(page),
        per_page: "100",
        orderby: "id",
        order: "desc",
        status: "completed",
      });
      const { response, data } = await growfundJson(
        `${apiBase}/donations?${q.toString()}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: userAuthHeader,
            ...(apiKey ? { "X-API-Key": apiKey } : {}),
          },
        },
        WP_TIMEOUT_MS
      );
      if (!response.ok) break;
      const batch = extractRows(data);
      collected.push(...batch);
      if (batch.length < 100) break;
    }
  }

  return collected;
}

async function readAnalyticsRequestParams(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  let bodyObj: Record<string, unknown> = {};

  if (req.method === "POST") {
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        bodyObj = parsed as Record<string, unknown>;
      }
    } catch {
      // Ignore empty or non-JSON body when query params are used
    }
  }

  const pick = (key: string): string => {
    const fromQuery = sp.get(key);
    if (fromQuery !== null && fromQuery.trim() !== "") {
      return fromQuery.trim();
    }
    const fromBody = bodyObj[key];
    return fromBody !== undefined && fromBody !== null
      ? String(fromBody).trim()
      : "";
  };

  return {
    type: pick("type"),
    startDate: pick("start_date"),
    endDate: pick("end_date"),
    campaignId: Number(pick("campaign_id") || 0),
    allDates: pick("all_dates") === "1",
    bypassD1: pick("bypass_d1") === "1",
  };
}

async function handleAnalyticsRequest(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  const isAdmin = isAdminUser(auth.user);
  const {
    type,
    startDate,
    endDate,
    campaignId,
    allDates,
    bypassD1,
  } = await readAnalyticsRequestParams(req);

  const scopeKey = isAdmin
    ? campaignId > 0
      ? `admin:campaign:${campaignId}`
      : "admin:all"
    : campaignId > 0
      ? `fundraiser:${auth.userId}:campaign:${campaignId}`
      : `fundraiser:${auth.userId}`;

  try {
    // =========================================================================
    // ⚡ 1. D1 EDGE INTERCEPT (`fundraiser-overview`, `role-analytics` & 7 WP types)
    // =========================================================================
    const isSupportedD1Type =
      type === "fundraiser-overview" ||
      type === "role-analytics" ||
      NATIVE_WP_ANALYTICS_TYPES.has(type);

    if (!bypassD1 && isSupportedD1Type) {
      const db = await getD1Database();
      if (db) {
        try {
          const d1Data = await loadD1ScopedAnalyticsData({
            db,
            isAdmin,
            userId: auth.userId,
            requestedCampaignId: campaignId,
          });

          if (d1Data.ok) {
            if (d1Data.forbidden) {
              return NextResponse.json(
                {
                  success: false,
                  message: "You can only view analytics for your own campaigns.",
                },
                { status: 403 }
              );
            }

            const allowedIds = new Set<number>(d1Data.campaignsMap.keys());
            const preparedDonations = prepareCompletedDonations({
              scopeKey,
              rawDonations: d1Data.rawDonations,
              allowedCampaignIds: allowedIds,
              directoryByEmail: d1Data.directoryByEmail,
              directoryById: d1Data.directoryById,
            });

            if (type === "fundraiser-overview") {
              const bundle = buildOverviewBundleFromPrepared(
                d1Data.campaigns,
                preparedDonations
              );
              return NextResponse.json(
                { success: true, data: bundle },
                { status: 200, headers: D1_EDGE_HEADERS }
              );
            }

            const responseData = buildWpAnalyticsResponses({
              requestedType: type,
              isAdmin,
              allDates,
              startDate,
              endDate,
              campaignsMap: d1Data.campaignsMap,
              preparedDonations,
              directoryById: d1Data.directoryById,
              directoryByEmail: d1Data.directoryByEmail,
            });

            return NextResponse.json(
              {
                success: true,
                data: responseData,
                message: "Analytics Fetched Successfuly.",
              },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }
        } catch (d1Err) {
          console.error(
            "D1 DASHBOARD ANALYTICS INTERCEPT FAILED, FALLING BACK TO WP:",
            d1Err
          );
        }
      }
    }

    // =========================================================================
    // 2. WORDPRESS API FALLBACK (Zero custom parameters leaked upstream)
    // =========================================================================

    // 2A. Admin Native WP Analytics Passthrough
    if (isAdmin && NATIVE_WP_ANALYTICS_TYPES.has(type)) {
      const wpQs = new URLSearchParams({ type });
      if (!allDates && startDate) wpQs.set("start_date", startDate);
      if (!allDates && endDate) wpQs.set("end_date", endDate);
      if (campaignId > 0) wpQs.set("campaign_id", String(campaignId));

      const apiKey =
        process.env.GROWFUND_CLIENT_API_KEY ||
        process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
        "";

      const { response, data } = await growfundJson(
        `${apiBase}/analytics?${wpQs.toString()}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: auth.authorization,
            ...(apiKey ? { "X-API-Key": apiKey } : {}),
          },
        },
        WP_TIMEOUT_MS
      );

      const record =
        data && typeof data === "object" && !Array.isArray(data)
          ? (data as Record<string, unknown>)
          : null;

      // Filter out non-completed rows if WP returned `recent-contributions`
      if (
        response.ok &&
        type === "recent-contributions" &&
        record &&
        Array.isArray(record.data)
      ) {
        return NextResponse.json(
          {
            ...record,
            data: record.data.filter(isCompletedDonation),
          },
          { status: response.status, headers: WP_FALLBACK_HEADERS }
        );
      }

      return NextResponse.json(data, {
        status: response.status,
        headers: WP_FALLBACK_HEADERS,
      });
    }

    // 2B. Fundraiser Scoped WP Fallback (Strictly owned campaigns + PII-masked WP schema)
    const wpCampaigns = await ownedCampaigns(req, auth.userId);
    let strictWpCampaigns = (
      Array.isArray(wpCampaigns) ? wpCampaigns : []
    ).filter((c: any) => isListedAsFundraiser(c, auth.userId));

    if (campaignId > 0) {
      strictWpCampaigns = strictWpCampaigns.filter(
        (c: any) => Number(c?.id) === campaignId
      );
      if (!isAdmin && strictWpCampaigns.length === 0) {
        return NextResponse.json(
          {
            success: false,
            message: "You can only view analytics for your own campaigns.",
          },
          { status: 403 }
        );
      }
    }

    const wpCampaignsMap = new Map<number, any>();
    for (const c of strictWpCampaigns) {
      const cid = Number(c?.id ?? 0);
      if (cid > 0) wpCampaignsMap.set(cid, c);
    }

    const wpOwnedIds = Array.from(wpCampaignsMap.keys());
    const wpRawDonations =
      wpOwnedIds.length > 0
        ? await fetchWpFallbackDonationsForCampaigns(
            req,
            auth.authorization,
            wpOwnedIds
          )
        : [];

    const wpPrepared = prepareCompletedDonations({
      scopeKey,
      rawDonations: wpRawDonations,
      allowedCampaignIds: new Set<number>(wpOwnedIds),
      directoryByEmail: new Map(),
      directoryById: new Map(),
    });

    if (type === "fundraiser-overview") {
      const wpBundle = buildOverviewBundleFromPrepared(
        strictWpCampaigns,
        wpPrepared
      );
      return NextResponse.json(
        { success: true, data: wpBundle },
        { status: 200, headers: WP_FALLBACK_HEADERS }
      );
    }

    const wpResponseData = buildWpAnalyticsResponses({
      requestedType: type || "role-analytics",
      isAdmin,
      allDates,
      startDate,
      endDate,
      campaignsMap: wpCampaignsMap,
      preparedDonations: wpPrepared,
      directoryById: new Map(),
      directoryByEmail: new Map(),
    });

    return NextResponse.json(
      {
        success: true,
        data: wpResponseData,
        message: "Analytics Fetched Successfuly.",
      },
      { status: 200, headers: WP_FALLBACK_HEADERS }
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Unable to load analytics.",
      },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleAnalyticsRequest(req);
}

export async function POST(req: NextRequest) {
  return handleAnalyticsRequest(req);
}