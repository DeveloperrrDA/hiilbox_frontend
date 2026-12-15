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
  isListedAsFundraiser,
  isTruthyFlag,
  ownedCampaigns,
  safeParseJson,
} from "../_owned";

const WP_TIMEOUT_MS = 8_000;
const WP_EMAIL_LOOKUP_TIMEOUT_MS = 4_000;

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

const COMPLETED_STATUSES = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_PAYMENT_STATUSES = new Set([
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

const PLACEHOLDER_EMAIL_VALUES = new Set([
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

const PLACEHOLDER_EMAIL_LOCAL_PARTS = new Set([
  "guest",
  "anonymous",
  "noemail",
  "no-email",
  "noreply",
  "no-reply",
]);

interface OwnedCampaignInfo {
  id: number;
  title: string;
  slug: string;
  status: string;
  goal_amount: number;
  fund_raised: number;
  images: any[];
}

interface RegisteredDonorProfile {
  id: number;
  first_name: string;
  last_name: string;
  display_name: string;
  email: string;
  phone: string;
}

interface LookupStatementEntry {
  kind: "donors" | "users";
  stmt: any;
}

interface ExtractedDonationDonor {
  donorId: number;
  donorIds: number[];
  email: string;
  emails: string[];
  first_name: string;
  last_name: string;
  display_name: string;
  phone: string;
}

interface FundraiserDonationsSummary {
  total_donations: number;
  total_donors: number;
  unique_donors: number;
  total_donation: number;
  processing_fees: number;
  net_donation: number;
  net_donation_exact: string;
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

function resolveFeesMicro5(row: any): {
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

/* -------------------------------------------------------------------------- */
/*                               Data Helpers                                 */
/* -------------------------------------------------------------------------- */

function parsePositiveDonorId(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") {
    return null;
  }
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function normalizeValidDonorEmail(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().toLowerCase();
  if (!cleaned || PLACEHOLDER_EMAIL_VALUES.has(cleaned)) return null;

  const atIdx = cleaned.indexOf("@");
  if (atIdx <= 0 || atIdx === cleaned.length - 1) return null;

  const localPart = cleaned.slice(0, atIdx);
  const domain = cleaned.slice(atIdx + 1);
  if (
    !domain.includes(".") ||
    domain.startsWith(".") ||
    domain.endsWith(".") ||
    PLACEHOLDER_EMAIL_LOCAL_PARTS.has(localPart)
  ) {
    return null;
  }

  return cleaned;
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

function isIsoYmd(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function normalizeCurrencyCode(raw: unknown): string {
  const str = String(raw ?? "USD").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(str) ? str : "USD";
}

function nextDayIso(dateStr: string): string | null {
  if (!isIsoYmd(dateStr)) return null;
  const parts = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1));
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
    if (isIsoYmd(start)) {
      conditions.push(column + " >= ?");
      bindings.push(start);
    } else {
      conditions.push("DATE(" + column + ") >= DATE(?)");
      bindings.push(start);
    }
  }

  if (end) {
    const nextDay = nextDayIso(end);
    if (nextDay) {
      if (!start) {
        conditions.push(column + " >= '0000-01-01'");
      }
      conditions.push(column + " < ?");
      bindings.push(nextDay);
    } else {
      conditions.push("DATE(" + column + ") <= DATE(?)");
      bindings.push(end);
    }
  }
}

function parseTimestamp(raw: unknown): number {
  if (!raw) return 0;
  const str = String(raw).trim();
  if (!str) return 0;
  if (isIsoYmd(str)) {
    const t = new Date(str + "T00:00:00Z").getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const t = new Date(normalized).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function extractYmd(raw: unknown): string | null {
  if (!raw) return null;
  const str = String(raw).trim();
  if (str.length >= 10) {
    const head = str.slice(0, 10);
    if (isIsoYmd(head)) return head;
  }
  const ts = parseTimestamp(str);
  if (!ts) return null;
  return new Date(ts).toISOString().slice(0, 10);
}

function campaignIdOf(row: any): number {
  return Number(firstVal(row, "campaign_id", "campaign.id", "fund_id") ?? 0);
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
  );
}

function isAnonymousDonation(row: any): boolean {
  return isTruthyFlag(firstVal(row, "is_anonymous", "anonymous"));
}

function effectiveDonationStatus(row: any): string {
  if (row?.is_trashed === true || row?.is_deleted === true) {
    return "trashed";
  }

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
    return "trashed";
  }

  // Primary donation status takes priority so manual/admin-completed donations aren't downgraded
  if (rawStatus) {
    if (rawStatus === "refunded") return "refunded";
    if (rawStatus === "cancelled" || rawStatus === "canceled") {
      return "cancelled";
    }
    if (
      rawStatus === "failed" ||
      rawStatus === "declined" ||
      rawStatus === "rejected"
    ) {
      return "failed";
    }
    if (
      rawStatus === "pending" ||
      rawStatus === "processing" ||
      rawStatus === "on-hold" ||
      rawStatus === "unpaid"
    ) {
      return "pending";
    }
    if (COMPLETED_STATUSES.has(rawStatus)) {
      return "completed";
    }
  }

  if (payStatus === "refunded") return "refunded";
  if (payStatus === "cancelled" || payStatus === "canceled") {
    return "cancelled";
  }
  if (
    payStatus === "failed" ||
    payStatus === "declined" ||
    payStatus === "rejected"
  ) {
    return "failed";
  }
  if (payStatus && NON_COMPLETED_PAYMENT_STATUSES.has(payStatus)) {
    return "pending";
  }
  if (payStatus && COMPLETED_STATUSES.has(payStatus)) {
    return "completed";
  }

  return rawStatus || payStatus || "pending";
}

function extractRawDonationDonor(row: any): ExtractedDonationDonor {
  const parsedDonor = safeParseJson(row?.donor);
  const parsedUser = safeParseJson(row?.user);
  const d =
    parsedDonor && typeof parsedDonor === "object" && !Array.isArray(parsedDonor)
      ? parsedDonor
      : {};
  const u =
    parsedUser && typeof parsedUser === "object" && !Array.isArray(parsedUser)
      ? parsedUser
      : {};
  const dBilling = safeParseJson(d?.billing_address);
  const rowBilling = safeParseJson(row?.billing_address);

  const idCandidates = [
    row?.donor_id,
    d?.id,
    d?.ID,
    d?.donor_id,
    d?.user_id,
    u?.id,
    u?.ID,
    u?.user_id,
    row?.user_id,
  ];

  const donorIds: number[] = [];
  const seenIds = new Set<number>();
  for (const candidate of idCandidates) {
    const parsedId = parsePositiveDonorId(candidate);
    if (parsedId !== null && !seenIds.has(parsedId)) {
      seenIds.add(parsedId);
      donorIds.push(parsedId);
    }
  }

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

  const emails: string[] = [];
  const seenEmails = new Set<string>();
  for (const candidate of emailCandidates) {
    const validEmail = normalizeValidDonorEmail(candidate);
    if (validEmail !== null && !seenEmails.has(validEmail)) {
      seenEmails.add(validEmail);
      emails.push(validEmail);
    }
  }

  const firstName = String(
    firstVal(d, "first_name") ??
      firstVal(u, "first_name") ??
      firstVal(row, "donor_first_name", "first_name") ??
      ""
  ).trim();
  const lastName = String(
    firstVal(d, "last_name") ??
      firstVal(u, "last_name") ??
      firstVal(row, "donor_last_name", "last_name") ??
      ""
  ).trim();
  const combinedName = [firstName, lastName].filter(Boolean).join(" ").trim();
  const displayName = String(
    firstVal(d, "display_name", "name") ??
      firstVal(u, "display_name", "name") ??
      (combinedName || firstVal(row, "donor_name", "name") || "")
  ).trim();

  const phone = String(
    firstVal(d, "phone") ??
      firstVal(dBilling, "phone") ??
      firstVal(row, "donor_phone", "phone") ??
      ""
  ).trim();

  return {
    donorId: donorIds[0] ?? 0,
    donorIds,
    email: emails[0] ?? "",
    emails,
    first_name: firstName,
    last_name: lastName,
    display_name: displayName,
    phone,
  };
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function hydrateFundraiserDonations(
  fundraiserScopeId: number,
  rawDonations: any[],
  campaignMap: Map<number, OwnedCampaignInfo>,
  registeredById: Map<number, RegisteredDonorProfile>,
  registeredByEmail: Map<string, RegisteredDonorProfile>
): {
  rows: any[];
  summary: FundraiserDonationsSummary;
  campaignDonorCounts: Record<number, number>;
} {
  const scopeKey = `fundraiser:${fundraiserScopeId}`;
  const seenDonationKeys = new Set<string>();
  const preparedRows: Array<{
    row: any;
    rowIdNum: number;
    dedupeKey: string;
    cid: number;
    campInfo: OwnedCampaignInfo;
    effStatus: string;
    isAnon: boolean;
    info: ExtractedDonationDonor;
    tokens: string[];
  }> = [];

  for (let i = 0; i < rawDonations.length; i += 1) {
    const row = rawDonations[i];
    const effStatus = effectiveDonationStatus(row);
    if (effStatus === "trashed") continue;

    const cid = campaignIdOf(row);
    const campInfo = campaignMap.get(cid);
    if (!campInfo) continue;

    const rowIdNum = parsePositiveDonorId(row?.id ?? row?.donation_id) ?? 0;
    const dedupeKey =
      rowIdNum > 0
        ? "id:" + String(rowIdNum)
        : "uid:" + String(row?.uid ?? row?.transaction_id ?? i);
    if (seenDonationKeys.has(dedupeKey)) continue;
    seenDonationKeys.add(dedupeKey);

    const info = extractRawDonationDonor(row);
    const tokens = [
      ...info.donorIds.map((id) => "id:" + String(id)),
      ...info.emails.map((em) => "email:" + em),
    ];

    preparedRows.push({
      row,
      rowIdNum,
      dedupeKey,
      cid,
      campInfo,
      effStatus,
      isAnon: isAnonymousDonation(row),
      info,
      tokens,
    });
  }

  // Build Union-Find graph over directory profiles + completed donations
  const parent = new Map<string, string>();

  const ensureToken = (tok: string) => {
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
    ensureToken(a);
    ensureToken(b);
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

  for (const [id, profile] of registeredById.entries()) {
    if (id <= 0) continue;
    const idTok = "id:" + String(id);
    ensureToken(idTok);
    const validEmail = normalizeValidDonorEmail(profile.email);
    if (validEmail) {
      union(idTok, "email:" + validEmail);
    }
  }

  for (const [email, profile] of registeredByEmail.entries()) {
    const validEmail = normalizeValidDonorEmail(email);
    if (!validEmail) continue;
    const emTok = "email:" + validEmail;
    ensureToken(emTok);
    if (profile.id > 0) {
      union("id:" + String(profile.id), emTok);
    }
  }

  for (const item of preparedRows) {
    if (item.effStatus !== "completed") continue;
    for (let t = 0; t < item.tokens.length; t += 1) {
      ensureToken(item.tokens[t]);
      if (t > 0) {
        union(item.tokens[0], item.tokens[t]);
      }
    }
  }

  for (const item of preparedRows) {
    if (item.effStatus === "completed") continue;
    for (const tok of item.tokens) {
      ensureToken(tok);
    }
  }

  const componentIds = new Map<string, number[]>();
  const componentEmails = new Map<string, string[]>();

  for (const tok of parent.keys()) {
    const root = find(tok);
    if (tok.startsWith("id:")) {
      const num = Number(tok.slice(3));
      if (num > 0) {
        const list = componentIds.get(root);
        if (list) list.push(num);
        else componentIds.set(root, [num]);
      }
    } else if (tok.startsWith("email:")) {
      const em = tok.slice(6);
      if (em) {
        const list = componentEmails.get(root);
        if (list) list.push(em);
        else componentEmails.set(root, [em]);
      }
    }
  }

  const rootMeta = new Map<
    string,
    { donorId: number; email: string; opaqueKey: string }
  >();

  const getRootMeta = (root: string) => {
    const existing = rootMeta.get(root);
    if (existing) return existing;

    const ids = (componentIds.get(root) ?? []).sort((a, b) => a - b);
    const emails = componentEmails.get(root) ?? [];

    const preferredId =
      ids.find((candidateId) => registeredById.has(candidateId)) ??
      ids[0] ??
      0;

    const preferredEmail =
      (preferredId > 0
        ? normalizeValidDonorEmail(registeredById.get(preferredId)?.email)
        : null) ??
      emails.find((em) => registeredByEmail.has(em)) ??
      emails[0] ??
      "";

    const created = {
      donorId: preferredId,
      email: preferredEmail,
      opaqueKey: hashOpaqueDonorKey(scopeKey, root),
    };
    rootMeta.set(root, created);
    return created;
  };

  const hydratedRows: any[] = [];
  const uniqueCompletedDonors = new Set<string>();
  const perCampaignDonors = new Map<number, Set<string>>();
  let completedDonationsCount = 0;
  let totalAmountMicro5 = 0;
  let totalFeesMicro5 = 0;

  for (let i = 0; i < preparedRows.length; i += 1) {
    const {
      row,
      rowIdNum,
      dedupeKey,
      cid,
      campInfo,
      effStatus,
      isAnon,
      info,
      tokens,
    } = preparedRows[i];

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
    const processingFeesMicro5 = gatewayFeeMicro5 + platformFeeMicro5;
    const rowNetMicro5 = Math.max(0, amountMicro5 - processingFeesMicro5);

    const matchedRoot = tokens.length > 0 ? find(tokens[0]) : null;
    const meta = matchedRoot ? getRootMeta(matchedRoot) : null;
    const donorKey = meta
      ? meta.opaqueKey
      : `dk_anon_${rowIdNum > 0 ? rowIdNum : dedupeKey}`;

    if (effStatus === "completed") {
      completedDonationsCount += 1;
      totalAmountMicro5 += amountMicro5;
      totalFeesMicro5 += processingFeesMicro5;
      uniqueCompletedDonors.add(donorKey);

      let campSet = perCampaignDonors.get(cid);
      if (!campSet) {
        campSet = new Set<string>();
        perCampaignDonors.set(cid, campSet);
      }
      campSet.add(donorKey);
    }

    let resolvedDonorId = 0;
    let safeDonor: {
      id: number;
      first_name: string;
      last_name: string;
      display_name: string;
      email: string;
      phone: string;
    };

    if (isAnon) {
      safeDonor = {
        id: 0,
        first_name: "Anonymous",
        last_name: "",
        display_name: "Anonymous",
        email: "",
        phone: "",
      };
    } else {
      resolvedDonorId = info.donorId > 0 ? info.donorId : (meta?.donorId ?? 0);
      const resolvedEmail = info.email || meta?.email || "";

      const regProfile =
        (resolvedDonorId > 0
          ? registeredById.get(resolvedDonorId)
          : undefined) ??
        (resolvedEmail ? registeredByEmail.get(resolvedEmail) : undefined);

      if (resolvedDonorId === 0 && regProfile && regProfile.id > 0) {
        resolvedDonorId = regProfile.id;
      }

      const firstName = String(
        regProfile?.first_name || info.first_name || ""
      ).trim();
      const lastName = String(
        regProfile?.last_name || info.last_name || ""
      ).trim();
      const joined = [firstName, lastName].filter(Boolean).join(" ").trim();
      const fallbackLabel =
        resolvedDonorId > 0 ? "Donor #" + String(resolvedDonorId) : "Guest";
      const displayName = String(
        regProfile?.display_name || info.display_name || joined || fallbackLabel
      ).trim();

      const finalEmail =
        normalizeValidDonorEmail(regProfile?.email) || resolvedEmail || "";

      safeDonor = {
        id: resolvedDonorId,
        first_name: firstName || displayName.split(/\s+/)[0] || fallbackLabel,
        last_name: lastName,
        display_name: displayName,
        email: finalEmail,
        phone: String(regProfile?.phone || info.phone || ""),
      };
    }

    const parsedRowCamp = safeParseJson(row?.campaign);
    const rowImages = Array.isArray(parsedRowCamp?.images)
      ? parsedRowCamp.images
      : [];

    hydratedRows.push({
      id: rowIdNum > 0 ? rowIdNum : String(row?.uid ?? i + 1),
      uid: String(row?.uid ?? ""),
      transaction_id: String(row?.transaction_id ?? ""),
      campaign_id: cid,
      campaign_title: campInfo.title,
      campaign_goal: campInfo.goal_amount,
      campaign: {
        id: campInfo.id,
        title: campInfo.title,
        slug: campInfo.slug,
        status: campInfo.status,
        goal_amount: campInfo.goal_amount,
        fund_raised: campInfo.fund_raised,
        images: campInfo.images.length > 0 ? campInfo.images : rowImages,
      },
      donor_key: donorKey,
      donor_id: resolvedDonorId,
      user_id: resolvedDonorId,
      donor_type: !isAnon && resolvedDonorId > 0 ? "Registered" : "Guest",
      donor: safeDonor,
      email: safeDonor.email,
      phone: safeDonor.phone,
      currency: normalizeCurrencyCode(
        firstVal(row, "currency_code", "currency")
      ),
      amount: micro5ToExactNumber(amountMicro5),
      gateway_fee: row?.gateway_fee ?? 0,
      platform_fee: row?.platform_fee ?? 0,
      tip_amount: row?.tip_amount ?? 0,
      original_currency: row?.original_currency ?? null,
      original_donation_amount: row?.original_donation_amount ?? null,
      original_tip_amount: row?.original_tip_amount ?? null,
      processing_fees: micro5ToExactNumber(processingFeesMicro5),
      net_amount: micro5ToExactNumber(rowNetMicro5),
      net_amount_exact: micro5ToFixed5String(rowNetMicro5),
      status: effStatus,
      payment_status: String(row?.payment_status ?? "").trim() || null,
      payment_method: safeParseJson(row?.payment_method),
      is_anonymous: isAnon,
      is_manual: isTruthyFlag(row?.is_manual),
      created_at: dateRawOf(row),
    });
  }

  hydratedRows.sort(
    (a, b) =>
      parseTimestamp(b.created_at) - parseTimestamp(a.created_at) ||
      Number(b.id || 0) - Number(a.id || 0)
  );

  const totalNetMicro5 = Math.max(0, totalAmountMicro5 - totalFeesMicro5);
  const campaignDonorCounts: Record<number, number> = {};
  for (const [cid, set] of perCampaignDonors.entries()) {
    campaignDonorCounts[cid] = set.size;
  }

  return {
    rows: hydratedRows,
    summary: {
      total_donations: completedDonationsCount,
      total_donors: uniqueCompletedDonors.size,
      unique_donors: uniqueCompletedDonors.size,
      total_donation: micro5ToExactNumber(totalAmountMicro5),
      processing_fees: micro5ToExactNumber(totalFeesMicro5),
      net_donation: micro5ToExactNumber(totalNetMicro5),
      net_donation_exact: micro5ToFixed5String(totalNetMicro5),
    },
    campaignDonorCounts,
  };
}

async function getD1Database(): Promise<any> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return (env as Record<string, any> | undefined)?.growfund_db ?? null;
  } catch {
    return null;
  }
}

function matchWpPersonRowByEmail(
  rows: any[],
  targetEmail: string
): RegisteredDonorProfile | null {
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const st = String(row?.status ?? row?.user_status ?? "active")
      .trim()
      .toLowerCase();
    if (st === "trash" || st === "trashed") continue;

    const rowEmail = normalizeValidDonorEmail(row?.email ?? row?.user_email);
    const rowId =
      parsePositiveDonorId(
        row?.id ?? row?.ID ?? row?.user_id ?? row?.donor_id
      ) ?? 0;

    if (rowEmail === targetEmail && rowId > 0) {
      const fName = String(row?.first_name ?? "").trim();
      const lName = String(row?.last_name ?? "").trim();
      const fullName = String(row?.display_name ?? row?.name ?? "").trim();
      const nameParts = fullName ? fullName.split(/\s+/).filter(Boolean) : [];

      const resolvedFirst = fName || nameParts[0] || "";
      const resolvedLast = lName || nameParts.slice(1).join(" ") || "";
      const combined = [resolvedFirst, resolvedLast]
        .filter(Boolean)
        .join(" ")
        .trim();

      return {
        id: rowId,
        first_name: resolvedFirst,
        last_name: resolvedLast,
        display_name:
          combined ||
          fullName ||
          String(row?.username ?? "Donor #" + String(rowId)).trim(),
        email: rowEmail,
        phone: String(row?.phone ?? "").trim(),
      };
    }
  }

  return null;
}

async function lookupWpDonorByEmail(
  targetEmail: string,
  userAuthHeader: string,
  sysHeaders: Record<string, string> | null
): Promise<RegisteredDonorProfile | null> {
  const encodedEmail = encodeURIComponent(targetEmail);
  const donorsUrl =
    apiBase + "/donors/paginated?page=1&per_page=20&search=" + encodedEmail;
  const usersUrl =
    apiBase + "/users/paginated?page=1&per_page=20&search=" + encodedEmail;

  if (sysHeaders) {
    try {
      const { response, data } = await growfundJson(
        donorsUrl,
        { method: "GET", headers: sysHeaders },
        WP_EMAIL_LOOKUP_TIMEOUT_MS
      );
      if (response.ok) {
        const matched = matchWpPersonRowByEmail(extractRows(data), targetEmail);
        if (matched) return matched;
      }
    } catch {
      // Fall through
    }
  }

  try {
    const { response, data } = await growfundJson(
      donorsUrl,
      {
        method: "GET",
        headers: { Accept: "application/json", Authorization: userAuthHeader },
      },
      WP_EMAIL_LOOKUP_TIMEOUT_MS
    );
    if (response.ok) {
      const matched = matchWpPersonRowByEmail(extractRows(data), targetEmail);
      if (matched) return matched;
    }
  } catch {
    // Fall through
  }

  if (sysHeaders) {
    try {
      const { response, data } = await growfundJson(
        usersUrl,
        { method: "GET", headers: sysHeaders },
        WP_EMAIL_LOOKUP_TIMEOUT_MS
      );
      if (response.ok) {
        const matched = matchWpPersonRowByEmail(extractRows(data), targetEmail);
        if (matched) return matched;
      }
    } catch {
      // Ignore
    }
  }

  return null;
}

function hasMoreWpPages(
  payload: unknown,
  currentPage: number,
  fetchedCount: number,
  lastBatchLength: number,
  requestedPerPage: number
): boolean {
  if (lastBatchLength === 0) return false;

  const root =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, any>)
      : {};
  const dataObj =
    root.data && typeof root.data === "object" && !Array.isArray(root.data)
      ? (root.data as Record<string, any>)
      : {};
  const meta =
    root.pagination ?? root.paginated ?? dataObj.pagination ?? dataObj;

  const hasMoreFlag = dataObj.has_more ?? root.has_more ?? meta?.has_more;
  if (typeof hasMoreFlag === "boolean") {
    return hasMoreFlag;
  }

  const totalPages = Number(
    meta?.total_pages ?? meta?.last_page ?? Number.NaN
  );
  if (Number.isFinite(totalPages) && totalPages > 0) {
    return currentPage < totalPages;
  }

  const expectedTotal = Number(
    dataObj.total ?? root.total ?? meta?.total ?? Number.NaN
  );
  if (Number.isFinite(expectedTotal) && expectedTotal >= 0) {
    return fetchedCount < expectedTotal;
  }

  return lastBatchLength >= requestedPerPage;
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  const sp = req.nextUrl.searchParams;
  const requestedCampaignId = Number(sp.get("campaign_id") || 0);
  const startDate = sp.get("start_date")?.trim() || "";
  const endDate = sp.get("end_date")?.trim() || "";
  const bypassD1 = sp.get("bypass_d1") === "1";

  const emptySummary: FundraiserDonationsSummary = {
    total_donations: 0,
    total_donors: 0,
    unique_donors: 0,
    total_donation: 0,
    processing_fees: 0,
    net_donation: 0,
    net_donation_exact: "0.00000",
  };

  try {
    // =========================================================================
    // 1. D1 EDGE INTERCEPT (Strictly `campaigns.fundraiser` + donor/user joins)
    // =========================================================================
    const db = bypassD1 ? null : await getD1Database();

    if (db) {
      try {
        const ownedSql =
          "SELECT " +
          "id, title, slug, images, status, goal_amount, fund_raised, fundraiser " +
          "FROM campaigns " +
          "WHERE LOWER(TRIM(COALESCE(status, ''))) NOT IN ('trash', 'trashed') " +
          "AND " +
          buildFundraiserSqlMatch("fundraiser") +
          " ORDER BY id DESC";

        const [ownedRes, probeRes] = await db.batch([
          db.prepare(ownedSql).bind(auth.userId, auth.userId),
          db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
        ]);

        if (Boolean(probeRes?.results?.length)) {
          const ownedCampaignList: OwnedCampaignInfo[] = (
            ownedRes?.results || []
          )
            .map((c: any) => {
              const parsedImages = safeParseJson(c.images);
              return {
                id: Number(c.id),
                title: String(c.title || "Campaign #" + String(c.id)),
                slug: String(c.slug || ""),
                status: String(c.status || ""),
                goal_amount: Number(c.goal_amount || 0),
                fund_raised: Number(c.fund_raised || 0),
                images: Array.isArray(parsedImages) ? parsedImages : [],
                fundraiser: safeParseJson(c.fundraiser),
              };
            })
            .filter((c: any) => isListedAsFundraiser(c, auth.userId))
            .map(
              ({ fundraiser: _f, ...lean }: any): OwnedCampaignInfo => lean
            );

          const campaignMap = new Map<number, OwnedCampaignInfo>();
          for (const c of ownedCampaignList) {
            if (c.id > 0) campaignMap.set(c.id, c);
          }

          if (
            campaignMap.size === 0 ||
            (requestedCampaignId > 0 && !campaignMap.has(requestedCampaignId))
          ) {
            return NextResponse.json(
              {
                success: true,
                data: [],
                summary: emptySummary,
                campaign_donor_counts: {},
                campaigns: ownedCampaignList.map((c) => ({
                  id: c.id,
                  title: c.title,
                })),
              },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }

          const targetCampaignIds =
            requestedCampaignId > 0
              ? [requestedCampaignId]
              : Array.from(campaignMap.keys());

          const dateConditions: string[] = [];
          const dateBindings: any[] = [];
          appendDateRange(
            dateConditions,
            dateBindings,
            "d.created_at",
            startDate,
            endDate
          );
          const dateSql =
            dateConditions.length > 0
              ? " AND " + dateConditions.join(" AND ")
              : "";

          const campaignChunks = chunkArray(targetCampaignIds, 50);
          const donationStmts = campaignChunks.map((chunk: number[]) => {
            const placeholders = chunk.map(() => "?").join(",");
            const sql =
              "SELECT " +
              "d.id, d.uid, d.transaction_id, d.campaign_id, d.donor_id, d.donor, d.campaign, " +
              "d.amount, d.gateway_fee, d.platform_fee, d.tip_amount, d.notes, " +
              "d.original_currency, d.original_donation_amount, d.original_tip_amount, " +
              "d.status, d.payment_status, d.payment_method, d.is_anonymous, d.is_manual, " +
              "d.created_at, " +
              "dn.email AS joined_donor_email, " +
              "u.email AS joined_user_email " +
              "FROM donations d " +
              "LEFT JOIN donors dn ON d.donor_id > 0 AND d.donor_id = dn.id " +
              "LEFT JOIN users u ON d.donor_id > 0 AND d.donor_id = u.id " +
              "WHERE d.campaign_id IN (" +
              placeholders +
              ") " +
              "AND LOWER(TRIM(COALESCE(d.status, ''))) NOT IN ('trash', 'trashed')" +
              dateSql +
              " ORDER BY d.created_at DESC, d.id DESC";

            return db.prepare(sql).bind(...chunk, ...dateBindings);
          });

          const donationBatchRes = await db.batch(donationStmts);
          const rawD1Donations = donationBatchRes.flatMap(
            (res: any) => res?.results || []
          );

          if (rawD1Donations.length === 0) {
            return NextResponse.json(
              {
                success: true,
                data: [],
                summary: emptySummary,
                campaign_donor_counts: {},
                campaigns: ownedCampaignList.map((c) => ({
                  id: c.id,
                  title: c.title,
                })),
              },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }

          const candidateIds = new Set<number>();
          const candidateEmails = new Set<string>();

          for (let i = 0; i < rawD1Donations.length; i += 1) {
            const info = extractRawDonationDonor(rawD1Donations[i]);
            for (const id of info.donorIds) candidateIds.add(id);
            for (const em of info.emails) candidateEmails.add(em);
          }

          const d1ById = new Map<number, RegisteredDonorProfile>();
          const d1ByEmail = new Map<string, RegisteredDonorProfile>();
          const lookupStmts: LookupStatementEntry[] = [];

          for (const idChunk of chunkArray(Array.from(candidateIds), 40)) {
            const ph = idChunk.map(() => "?").join(",");
            lookupStmts.push({
              kind: "users",
              stmt: db
                .prepare(
                  "SELECT id, username, name, email FROM users WHERE id IN (" +
                    ph +
                    ")"
                )
                .bind(...idChunk),
            });
            lookupStmts.push({
              kind: "donors",
              stmt: db
                .prepare(
                  "SELECT id, first_name, last_name, email, username, phone FROM donors WHERE LOWER(COALESCE(status, 'active')) NOT IN ('trash', 'trashed') AND id IN (" +
                    ph +
                    ")"
                )
                .bind(...idChunk),
            });
          }

          for (const emailChunk of chunkArray(
            Array.from(candidateEmails),
            40
          )) {
            const ph = emailChunk.map(() => "?").join(",");
            lookupStmts.push({
              kind: "users",
              stmt: db
                .prepare(
                  "SELECT id, username, name, email FROM users WHERE LOWER(TRIM(email)) IN (" +
                    ph +
                    ")"
                )
                .bind(...emailChunk),
            });
            lookupStmts.push({
              kind: "donors",
              stmt: db
                .prepare(
                  "SELECT id, first_name, last_name, email, username, phone FROM donors WHERE LOWER(COALESCE(status, 'active')) NOT IN ('trash', 'trashed') AND LOWER(TRIM(email)) IN (" +
                    ph +
                    ")"
                )
                .bind(...emailChunk),
            });
          }

          if (lookupStmts.length > 0) {
            const lookupResults = await db.batch(
              lookupStmts.map((entry: LookupStatementEntry) => entry.stmt)
            );

            for (let idx = 0; idx < lookupStmts.length; idx += 1) {
              if (lookupStmts[idx].kind !== "users") continue;
              const userRows = lookupResults[idx]?.results || [];
              for (const userRow of userRows) {
                const uid = parsePositiveDonorId(userRow?.id) ?? 0;
                if (!uid) continue;
                const fullName = String(userRow?.name ?? "").trim();
                const parts = fullName.split(/\s+/).filter(Boolean);
                const userEmail =
                  normalizeValidDonorEmail(userRow?.email) ?? "";

                const userProfile: RegisteredDonorProfile = {
                  id: uid,
                  first_name: parts[0] || "",
                  last_name: parts.slice(1).join(" "),
                  display_name:
                    fullName ||
                    String(userRow?.username ?? "Donor #" + String(uid)),
                  email: userEmail,
                  phone: "",
                };
                d1ById.set(uid, userProfile);
                if (userEmail) d1ByEmail.set(userEmail, userProfile);
              }
            }

            for (let idx = 0; idx < lookupStmts.length; idx += 1) {
              if (lookupStmts[idx].kind !== "donors") continue;
              const donorRows = lookupResults[idx]?.results || [];
              for (const donorRow of donorRows) {
                const did = parsePositiveDonorId(donorRow?.id) ?? 0;
                if (!did) continue;
                const prior = d1ById.get(did);
                const fName =
                  String(donorRow?.first_name ?? "").trim() ||
                  prior?.first_name ||
                  "";
                const lName =
                  String(donorRow?.last_name ?? "").trim() ||
                  prior?.last_name ||
                  "";
                const combined = [fName, lName].filter(Boolean).join(" ").trim();
                const donorEmailRaw = normalizeValidDonorEmail(donorRow?.email);
                const priorEmail = prior?.email || "";
                const primaryEmail = donorEmailRaw || priorEmail;

                const donorProfile: RegisteredDonorProfile = {
                  id: did,
                  first_name: fName,
                  last_name: lName,
                  display_name:
                    combined ||
                    prior?.display_name ||
                    String(donorRow?.username ?? "Donor #" + String(did)),
                  email: primaryEmail,
                  phone:
                    String(donorRow?.phone ?? "").trim() || prior?.phone || "",
                };
                d1ById.set(did, donorProfile);
                if (donorEmailRaw) d1ByEmail.set(donorEmailRaw, donorProfile);
                if (priorEmail && priorEmail !== donorEmailRaw) {
                  d1ByEmail.set(priorEmail, donorProfile);
                }
              }
            }
          }

          const { rows: hydrated, summary, campaignDonorCounts } =
            hydrateFundraiserDonations(
              auth.userId,
              rawD1Donations,
              campaignMap,
              d1ById,
              d1ByEmail
            );

          return NextResponse.json(
            {
              success: true,
              data: hydrated,
              summary,
              campaign_donor_counts: campaignDonorCounts,
              campaigns: ownedCampaignList.map((c) => ({
                id: c.id,
                title: c.title,
              })),
            },
            { status: 200, headers: D1_EDGE_HEADERS }
          );
        }
      } catch (d1Error) {
        console.error(
          "D1 FUNDRAISER DONATIONS INTERCEPT FAILED, FALLING BACK TO WP:",
          d1Error
        );
      }
    }

    // =========================================================================
    // 2. WORDPRESS API FALLBACK (`/donations/paginated` + `/donors/paginated`)
    // =========================================================================
    const wpCampaigns = await ownedCampaigns(req, auth.userId);
    const wpOwnedCampaignList: OwnedCampaignInfo[] = (
      Array.isArray(wpCampaigns) ? wpCampaigns : []
    )
      .filter((c: any) => isListedAsFundraiser(c, auth.userId))
      .map((c: any) => {
        const parsedImages = safeParseJson(c?.images);
        return {
          id: Number(c.id),
          title: String(c.title || "Campaign #" + String(c.id)),
          slug: String(c.slug || ""),
          status: String(c.status || ""),
          goal_amount: Number(c.goal_amount ?? c.goal ?? 0),
          fund_raised: Number(c.fund_raised ?? c.raised_amount ?? 0),
          images: Array.isArray(parsedImages) ? parsedImages : [],
        };
      });

    const wpCampaignMap = new Map<number, OwnedCampaignInfo>();
    for (const c of wpOwnedCampaignList) {
      if (c.id > 0) wpCampaignMap.set(c.id, c);
    }

    if (
      wpCampaignMap.size === 0 ||
      (requestedCampaignId > 0 && !wpCampaignMap.has(requestedCampaignId))
    ) {
      return NextResponse.json(
        {
          success: true,
          data: [],
          summary: emptySummary,
          campaign_donor_counts: {},
          campaigns: wpOwnedCampaignList.map((c) => ({
            id: c.id,
            title: c.title,
          })),
        },
        { status: 200, headers: WP_FALLBACK_HEADERS }
      );
    }

    const allowedCampaignMap =
      requestedCampaignId > 0
        ? new Map<number, OwnedCampaignInfo>([
            [requestedCampaignId, wpCampaignMap.get(requestedCampaignId)!],
          ])
        : wpCampaignMap;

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

    const userHeaders: Record<string, string> = {
      Accept: "application/json",
      Authorization: auth.authorization,
      ...(apiKey ? { "X-API-Key": apiKey } : {}),
    };

    const allWpDonations: any[] = [];
    let fetchedByCampaign = false;

    if (sysHeaders) {
      fetchedByCampaign = true;
      for (const cid of allowedCampaignMap.keys()) {
        let fetchedForCamp = 0;
        for (let wpPage = 1; wpPage <= 30; wpPage += 1) {
          const q = new URLSearchParams({
            campaign_id: String(cid),
            page: String(wpPage),
            per_page: "100",
            orderby: "id",
            order: "desc",
          });
          if (startDate) q.set("start_date", startDate);
          if (endDate) q.set("end_date", endDate);

          const { response, data } = await growfundJson(
            `${apiBase}/donations/paginated?${q.toString()}`,
            { method: "GET", headers: sysHeaders },
            WP_TIMEOUT_MS
          );

          if (!response.ok) {
            if (wpPage === 1 && allWpDonations.length === 0) {
              fetchedByCampaign = false;
            }
            break;
          }

          const batch = extractRows(data);
          fetchedForCamp += batch.length;
          allWpDonations.push(...batch);

          if (
            !hasMoreWpPages(data, wpPage, fetchedForCamp, batch.length, 100)
          ) {
            break;
          }
        }
        if (!fetchedByCampaign) break;
      }
    }

    if (!fetchedByCampaign) {
      let fetchedOverall = 0;
      for (let wpPage = 1; wpPage <= 30; wpPage += 1) {
        const q = new URLSearchParams({
          page: String(wpPage),
          per_page: "100",
          orderby: "id",
          order: "desc",
        });
        if (startDate) q.set("start_date", startDate);
        if (endDate) q.set("end_date", endDate);
        if (requestedCampaignId > 0) {
          q.set("campaign_id", String(requestedCampaignId));
        }

        let { response, data } = await growfundJson(
          `${apiBase}/donations/paginated?${q.toString()}`,
          { method: "GET", headers: userHeaders },
          WP_TIMEOUT_MS
        );

        if (!response.ok && wpPage === 1) {
          ({ response, data } = await growfundJson(
            `${apiBase}/donations?${q.toString()}`,
            { method: "GET", headers: userHeaders },
            WP_TIMEOUT_MS
          ));
        }

        if (!response.ok) {
          if (wpPage === 1) {
            return NextResponse.json(data, { status: response.status });
          }
          break;
        }

        const batch = extractRows(data);
        fetchedOverall += batch.length;
        allWpDonations.push(...batch);

        if (!hasMoreWpPages(data, wpPage, fetchedOverall, batch.length, 100)) {
          break;
        }
      }
    }

    const wpScopedDonations = allWpDonations.filter((r: any) => {
      if (!allowedCampaignMap.has(campaignIdOf(r))) return false;
      if (effectiveDonationStatus(r) === "trashed") return false;
      if (startDate || endDate) {
        const ymd = extractYmd(dateRawOf(r));
        if (!ymd) return false;
        if (startDate && ymd < startDate) return false;
        if (endDate && ymd > endDate) return false;
      }
      return true;
    });

    const emailsWithId = new Set<string>();
    const guestEmailsToLookup = new Set<string>();

    for (const r of wpScopedDonations) {
      const info = extractRawDonationDonor(r);
      if (info.donorId > 0 && info.email) {
        emailsWithId.add(info.email);
      }
    }

    for (const r of wpScopedDonations) {
      const info = extractRawDonationDonor(r);
      if (info.donorId === 0 && info.email && !emailsWithId.has(info.email)) {
        guestEmailsToLookup.add(info.email);
      }
    }

    const wpById = new Map<number, RegisteredDonorProfile>();
    const wpByEmail = new Map<string, RegisteredDonorProfile>();

    for (const emailBatch of chunkArray(Array.from(guestEmailsToLookup), 5)) {
      const resolvedProfiles = await Promise.all(
        emailBatch.map((guestEmail: string) =>
          lookupWpDonorByEmail(guestEmail, auth.authorization, sysHeaders)
        )
      );

      for (const foundProfile of resolvedProfiles) {
        if (foundProfile !== null) {
          wpById.set(foundProfile.id, foundProfile);
          if (foundProfile.email) {
            wpByEmail.set(foundProfile.email, foundProfile);
          }
        }
      }
    }

    const { rows: wpHydrated, summary, campaignDonorCounts } =
      hydrateFundraiserDonations(
        auth.userId,
        wpScopedDonations,
        allowedCampaignMap,
        wpById,
        wpByEmail
      );

    return NextResponse.json(
      {
        success: true,
        data: wpHydrated,
        summary,
        campaign_donor_counts: campaignDonorCounts,
        campaigns: wpOwnedCampaignList.map((c) => ({
          id: c.id,
          title: c.title,
        })),
      },
      { status: 200, headers: WP_FALLBACK_HEADERS }
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to load fundraiser donations.",
      },
      { status: 500 }
    );
  }
}