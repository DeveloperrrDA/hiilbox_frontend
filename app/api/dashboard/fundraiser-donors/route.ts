import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import {
  apiBase,
  combinedHeaders,
  getSystemToken,
  growfundJson,
  requireUser,
} from "../campaigns/_server";
import { extractRows, ownedCampaigns } from "../_owned";

const WP_TIMEOUT_MS = 8_000;
const WP_EMAIL_LOOKUP_TIMEOUT_MS = 4_000;
const JSON_ROOT = String.fromCharCode(36);

// Set to `true` only if your D1 sync script stores raw integer cents in `donations.amount`
const D1_AMOUNT_IS_CENTS = false;

const D1_EDGE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Hiilbox-Source": "D1-Edge",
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

interface OwnedCampaignOption {
  id: number;
  title: string;
  slug: string;
  status: string;
}

interface RegisteredDonorProfile {
  id: number;
  first_name: string;
  last_name: string;
  display_name: string;
  email: string;
  phone: string;
  date_created: string;
}

interface DonorAggregate {
  id: number;
  donor_id: number;
  user_id: number;
  first_name: string;
  last_name: string;
  display_name: string;
  email: string;
  phone: string;
  is_anonymous: boolean;
  is_guest: boolean;
  donations_count: number;
  total_net_micro5: number;
  currency: string;
  latest_ts: number;
  latest_id: number;
  latest_donation: {
    amount: number;
    net_amount_exact: string;
    currency: string;
    date: string;
  };
  date_created: string;
}

interface DonorOutputRow {
  id: number;
  donor_id: number;
  user_id: number;
  first_name: string;
  last_name: string;
  display_name: string;
  email: string;
  phone: string;
  is_anonymous: boolean;
  is_guest: boolean;
  donations_count: number;
  total_given: number;
  total_given_exact: string;
  currency: string;
  latest_donation: {
    amount: number;
    net_amount_exact: string;
    currency: string;
    date: string;
  };
  date_created: string;
}

interface SanitizedDonationEvent {
  donation_key: string;
  donation_id: number;
  campaign_id: number;
  donor_key: string;
  donor_id: number;
  first_name: string;
  last_name: string;
  display_name: string;
  email: string;
  phone: string;
  is_anonymous: boolean;
  is_guest: boolean;
  net_amount: number;
  net_amount_exact: string;
  currency: string;
  created_at: string;
  date_created: string;
}

interface LookupStatementEntry {
  kind: "donors" | "users";
  stmt: any;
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
 * Strictly checkout-recorded net formula:
 * `net = max(0, amount - (gateway_fee/100 + platform_fee/100))`
 * Zero synthetic fees are ever applied.
 */
function netMicro5Of(row: any): number {
  const grossMicro5 = toAmountMicro5(
    firstVal(
      row,
      "amount",
      "donation_amount",
      "total",
      "gross_amount",
      "order_total"
    )
  );
  const gatewayMicro5 = toFeeMicro5(row?.gateway_fee);
  const platformMicro5 = toFeeMicro5(row?.platform_fee);
  return Math.max(0, grossMicro5 - (gatewayMicro5 + platformMicro5));
}

/* -------------------------------------------------------------------------- */
/*                     Ownership & Data Extraction Helpers                    */
/* -------------------------------------------------------------------------- */

function safeParse(val: unknown): any {
  if (val === null || val === undefined) return null;
  if (typeof val !== "string") return val;
  const trimmed = val.trim();
  if (!trimmed) return "";
  const firstChar = trimmed[0];
  if (firstChar !== "{" && firstChar !== "[" && firstChar !== '"') {
    return val;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return val;
  }
}

function parseEntityId(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  const parsed = typeof raw === "string" ? safeParse(raw) : raw;

  if (typeof parsed === "number" || typeof parsed === "string") {
    const n = Number(String(parsed).trim());
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  }

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    const candidate =
      obj.id ?? obj.ID ?? obj.user_id ?? obj.fundraiser_id ?? 0;
    const n = Number(candidate);
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  }

  return 0;
}

/**
 * Strictly checks `fundraiser` / `fundraiser_id` only — never `author` or `created_by`.
 */
function isStrictFundraiserCampaign(campaign: any, userId: number): boolean {
  if (!campaign || !Number.isSafeInteger(userId) || userId <= 0) return false;
  const st = String(campaign?.status ?? campaign?.campaign?.status ?? "")
    .trim()
    .toLowerCase();
  if (st === "trash" || st === "trashed") return false;

  const ids = [
    parseEntityId(campaign?.fundraiser),
    parseEntityId(campaign?.fundraiser_id),
    parseEntityId(campaign?.campaign?.fundraiser),
    parseEntityId(campaign?.campaign?.fundraiser_id),
  ].filter((id) => id > 0);

  return ids.includes(userId);
}

function firstVal(record: any, ...keys: string[]): any {
  for (const key of keys) {
    const parts = key.split(".");
    let current = record;
    for (const part of parts) {
      if (typeof current === "string" && current.trim().startsWith("{")) {
        current = safeParse(current);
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
  if (value.length !== 10) return false;
  for (let i = 0; i < 10; i += 1) {
    if (i === 4 || i === 7) {
      if (value[i] !== "-") return false;
    } else {
      const code = value.charCodeAt(i);
      if (code < 48 || code > 57) return false;
    }
  }
  return true;
}

function normalizeCurrencyCode(raw: unknown): string {
  const str = String(raw ?? "USD").trim().toUpperCase();
  if (str.length !== 3) return "USD";
  for (let i = 0; i < 3; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 65 || code > 90) return "USD";
  }
  return str;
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
    const t = new Date(str + "T00:00:00").getTime();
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
  const n = Number(firstVal(row, "campaign_id", "campaign.id", "fund_id") ?? 0);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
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

function isCompletedDonation(row: any): boolean {
  const status = String(firstVal(row, "status", "donation_status") ?? "")
    .trim()
    .toLowerCase();
  const paymentStatus = String(
    firstVal(row, "payment_status", "order_status") ?? ""
  )
    .trim()
    .toLowerCase();

  if (status === "trash" || status === "trashed") return false;
  if (paymentStatus && NON_COMPLETED_PAYMENT_STATUSES.has(paymentStatus)) {
    return false;
  }
  if (status) {
    return COMPLETED_STATUSES.has(status);
  }
  return COMPLETED_STATUSES.has(paymentStatus);
}

function isAnonymousDonation(row: any): boolean {
  const v = firstVal(row, "is_anonymous", "anonymous");
  return (
    v === true ||
    v === 1 ||
    v === "1" ||
    String(v ?? "").trim().toLowerCase() === "true"
  );
}

function extractRawDonationDonor(row: any): {
  donorId: number;
  email: string;
  first_name: string;
  last_name: string;
  display_name: string;
  phone: string;
  date_created: string;
} {
  const parsedDonor = safeParse(row?.donor) ?? safeParse(row?.user);
  const d =
    parsedDonor && typeof parsedDonor === "object" ? parsedDonor : {};

  const idCandidate = Number(
    d?.id ?? d?.ID ?? d?.user_id ?? firstVal(row, "donor_id", "user_id") ?? 0
  );
  const donorId =
    Number.isSafeInteger(idCandidate) && idCandidate > 0 ? idCandidate : 0;

  const email = String(
    d?.email ??
      d?.user_email ??
      firstVal(row, "donor_email", "email", "user_email") ??
      ""
  )
    .trim()
    .toLowerCase();

  const firstName = String(
    d?.first_name ?? firstVal(row, "donor_first_name", "first_name") ?? ""
  ).trim();
  const lastName = String(
    d?.last_name ?? firstVal(row, "donor_last_name", "last_name") ?? ""
  ).trim();
  const combinedName = [firstName, lastName].filter(Boolean).join(" ").trim();
  const displayName = String(
    d?.display_name ??
      d?.name ??
      (combinedName || firstVal(row, "donor_name", "name") || "")
  ).trim();

  const phone = String(d?.phone ?? firstVal(row, "phone") ?? "").trim();
  const dateCreated = String(
    d?.joined_at ??
      d?.date_created ??
      d?.created_at ??
      d?.registered_at ??
      d?.user_registered ??
      firstVal(row, "joined_at", "user_registered") ??
      ""
  ).trim();

  return {
    donorId,
    email,
    first_name: firstName,
    last_name: lastName,
    display_name: displayName,
    phone,
    date_created: dateCreated,
  };
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Unifies completed donations by BOTH Donor ID and Email:
 * - Deduplicates donations by ID/UID
 * - Masks anonymous donations completely
 * - Computes `donations_count` and exact 5-decimal net `total_given` (`micro5`)
 * - Emits sanitized `donations` events for 0ms client campaign/date filtering
 */
function aggregateCompletedDonors(
  completedDonations: any[],
  allowedCampaignIds: Set<number>,
  registeredById: Map<number, RegisteredDonorProfile>,
  registeredByEmail: Map<string, RegisteredDonorProfile>
): { donors: DonorOutputRow[]; donations: SanitizedDonationEvent[] } {
  const emailToId = new Map<string, number>();
  const idToEmail = new Map<number, string>();

  for (const [id, profile] of registeredById.entries()) {
    if (id > 0 && profile.email) {
      if (!emailToId.has(profile.email)) emailToId.set(profile.email, id);
      if (!idToEmail.has(id)) idToEmail.set(id, profile.email);
    }
  }

  for (const [email, profile] of registeredByEmail.entries()) {
    if (email && profile.id > 0) {
      if (!emailToId.has(email)) emailToId.set(email, profile.id);
      if (!idToEmail.has(profile.id)) idToEmail.set(profile.id, email);
    }
  }

  for (let i = 0; i < completedDonations.length; i += 1) {
    const row = completedDonations[i];
    if (isAnonymousDonation(row)) continue;
    const info = extractRawDonationDonor(row);
    if (info.donorId > 0 && info.email) {
      if (!emailToId.has(info.email)) emailToId.set(info.email, info.donorId);
      if (!idToEmail.has(info.donorId)) idToEmail.set(info.donorId, info.email);
    }
  }

  const seenDonationKeys = new Set<string>();
  const groups = new Map<string, DonorAggregate>();
  const events: SanitizedDonationEvent[] = [];

  for (let idx = 0; idx < completedDonations.length; idx += 1) {
    const row = completedDonations[idx];
    const cid = campaignIdOf(row);
    if (cid <= 0 || !allowedCampaignIds.has(cid)) continue;
    if (!isCompletedDonation(row)) continue;

    const donationIdNum = Number(
      firstVal(row, "id", "donation_id") ?? 0
    );
    const dedupeKey =
      donationIdNum > 0
        ? "id:" + String(donationIdNum)
        : "uid:" + String(firstVal(row, "uid", "transaction_id") ?? idx);
    if (seenDonationKeys.has(dedupeKey)) continue;
    seenDonationKeys.add(dedupeKey);

    const netMicro5 = netMicro5Of(row);
    const netNumber = micro5ToExactNumber(netMicro5);
    const netExact = micro5ToFixed5String(netMicro5);
    const rowDate = dateRawOf(row);
    const rowTs = parseTimestamp(rowDate);
    const safeCurrency = normalizeCurrencyCode(
      firstVal(row, "currency_code", "currency")
    );

    if (isAnonymousDonation(row)) {
      const anonKey = "anonymous:" + dedupeKey;
      groups.set(anonKey, {
        id: 0,
        donor_id: 0,
        user_id: 0,
        first_name: "Anonymous",
        last_name: "",
        display_name: "Anonymous",
        email: "",
        phone: "",
        is_anonymous: true,
        is_guest: false,
        donations_count: 1,
        total_net_micro5: netMicro5,
        currency: safeCurrency,
        latest_ts: rowTs,
        latest_id: donationIdNum,
        latest_donation: {
          amount: netNumber,
          net_amount_exact: netExact,
          currency: safeCurrency,
          date: rowDate,
        },
        date_created: rowDate,
      });

      events.push({
        donation_key: dedupeKey,
        donation_id: donationIdNum,
        campaign_id: cid,
        donor_key: anonKey,
        donor_id: 0,
        first_name: "Anonymous",
        last_name: "",
        display_name: "Anonymous",
        email: "",
        phone: "",
        is_anonymous: true,
        is_guest: false,
        net_amount: netNumber,
        net_amount_exact: netExact,
        currency: safeCurrency,
        created_at: rowDate,
        date_created: rowDate,
      });
      continue;
    }

    const donorInfo = extractRawDonationDonor(row);
    const mappedIdFromEmail = donorInfo.email
      ? emailToId.get(donorInfo.email) ?? 0
      : 0;
    const resolvedId =
      donorInfo.donorId > 0 ? donorInfo.donorId : mappedIdFromEmail;

    const mappedEmailFromId =
      resolvedId > 0 ? idToEmail.get(resolvedId) ?? "" : "";
    const resolvedEmail = donorInfo.email || mappedEmailFromId;

    const regProfile =
      (resolvedId > 0 ? registeredById.get(resolvedId) : undefined) ??
      (resolvedEmail ? registeredByEmail.get(resolvedEmail) : undefined);

    const groupKey =
      resolvedId > 0
        ? "id:" + String(resolvedId)
        : resolvedEmail
          ? "email:" + resolvedEmail
          : "guest:" + dedupeKey;

    const resolvedFirstName = String(
      regProfile?.first_name || donorInfo.first_name || ""
    ).trim();
    const resolvedLastName = String(
      regProfile?.last_name || donorInfo.last_name || ""
    ).trim();
    const combinedName = [resolvedFirstName, resolvedLastName]
      .filter(Boolean)
      .join(" ")
      .trim();

    const defaultLabel =
      resolvedId > 0 ? "Donor #" + String(resolvedId) : "Guest";
    const resolvedDisplayName = String(
      regProfile?.display_name ||
        donorInfo.display_name ||
        combinedName ||
        defaultLabel
    ).trim();
    const finalEmail = String(regProfile?.email || resolvedEmail || "");
    const finalPhone = String(regProfile?.phone || donorInfo.phone || "");
    const finalDateCreated = String(
      regProfile?.date_created || donorInfo.date_created || rowDate || ""
    );

    events.push({
      donation_key: dedupeKey,
      donation_id: donationIdNum,
      campaign_id: cid,
      donor_key: groupKey,
      donor_id: resolvedId,
      first_name: resolvedFirstName,
      last_name: resolvedLastName,
      display_name: resolvedDisplayName,
      email: finalEmail,
      phone: finalPhone,
      is_anonymous: false,
      is_guest: resolvedId === 0,
      net_amount: netNumber,
      net_amount_exact: netExact,
      currency: safeCurrency,
      created_at: rowDate,
      date_created: finalDateCreated,
    });

    const existing = groups.get(groupKey);
    if (!existing) {
      groups.set(groupKey, {
        id: resolvedId,
        donor_id: resolvedId,
        user_id: resolvedId,
        first_name: resolvedFirstName,
        last_name: resolvedLastName,
        display_name: resolvedDisplayName,
        email: finalEmail,
        phone: finalPhone,
        is_anonymous: false,
        is_guest: resolvedId === 0,
        donations_count: 1,
        total_net_micro5: netMicro5,
        currency: safeCurrency,
        latest_ts: rowTs,
        latest_id: donationIdNum,
        latest_donation: {
          amount: netNumber,
          net_amount_exact: netExact,
          currency: safeCurrency,
          date: rowDate,
        },
        date_created: finalDateCreated,
      });
      continue;
    }

    const isNewerDonation =
      rowTs > existing.latest_ts ||
      (rowTs === existing.latest_ts && donationIdNum > existing.latest_id);
    const mergedId = existing.id > 0 ? existing.id : resolvedId;

    groups.set(groupKey, {
      ...existing,
      id: mergedId,
      donor_id: mergedId,
      user_id: mergedId,
      is_guest: mergedId === 0,
      first_name: existing.first_name || resolvedFirstName,
      last_name: existing.last_name || resolvedLastName,
      display_name: existing.display_name || resolvedDisplayName,
      email: existing.email || finalEmail,
      phone: existing.phone || finalPhone,
      donations_count: existing.donations_count + 1,
      total_net_micro5: existing.total_net_micro5 + netMicro5,
      latest_ts: isNewerDonation ? rowTs : existing.latest_ts,
      latest_id: isNewerDonation ? donationIdNum : existing.latest_id,
      latest_donation: isNewerDonation
        ? {
            amount: netNumber,
            net_amount_exact: netExact,
            currency: safeCurrency,
            date: rowDate,
          }
        : existing.latest_donation,
      date_created:
        regProfile?.date_created || existing.date_created || finalDateCreated,
    });
  }

  const sorted = Array.from(groups.values()).sort(
    (a, b) =>
      b.total_net_micro5 - a.total_net_micro5 ||
      b.donations_count - a.donations_count ||
      b.latest_ts - a.latest_ts
  );

  const donors: DonorOutputRow[] = sorted.map(
    (entry: DonorAggregate): DonorOutputRow => {
      const {
        total_net_micro5,
        latest_ts: _lt,
        latest_id: _li,
        ...rest
      } = entry;
      return {
        ...rest,
        total_given: micro5ToExactNumber(total_net_micro5),
        total_given_exact: micro5ToFixed5String(total_net_micro5),
      };
    }
  );

  return { donors, donations: events };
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
  for (const row of rows) {
    const st = String(row?.status ?? row?.user_status ?? "active")
      .trim()
      .toLowerCase();
    if (st === "trash" || st === "trashed") continue;

    const rowEmail = String(row?.email ?? row?.user_email ?? "")
      .trim()
      .toLowerCase();
    const rowId = Number(
      row?.id ?? row?.ID ?? row?.user_id ?? row?.donor_id ?? 0
    );

    if (rowEmail === targetEmail && Number.isSafeInteger(rowId) && rowId > 0) {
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
        date_created: String(
          row?.joined_at ??
            row?.date_created ??
            row?.created_at ??
            row?.registered_date ??
            row?.registered_at ??
            row?.user_registered ??
            ""
        ).trim(),
      };
    }
  }

  return null;
}

/**
 * WordPress Fallback helper: resolves a guest checkout's registered Donor/User ID
 * by searching existing WordPress endpoints by email without modifying WP routes.
 */
async function lookupWpDonorByEmail(
  targetEmail: string,
  userAuthHeader: string,
  origin: string
): Promise<RegisteredDonorProfile | null> {
  const encodedEmail = encodeURIComponent(targetEmail);
  const donorsUrl =
    apiBase + "/donors/paginated?page=1&per_page=20&search=" + encodedEmail;
  const usersUrl =
    apiBase + "/users/paginated?page=1&per_page=20&search=" + encodedEmail;

  let sysHeaders: Record<string, string> | null = null;
  try {
    const sysToken = await getSystemToken(origin);
    sysHeaders = combinedHeaders(sysToken);
  } catch {
    sysHeaders = null;
  }

  // 1. Check `/donors/paginated?search=<email>`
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

  // 2. Check `/users/paginated?search=<email>` if registered user has no donor row yet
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

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  const sp = req.nextUrl.searchParams;
  const requestedCampaignId = Number(sp.get("campaign_id") || 0);
  const startDate = sp.get("start_date")?.trim() || "";
  const endDate = sp.get("end_date")?.trim() || "";

  try {
    // =========================================================================
    // 1. SINGLE-BATCH D1 EDGE INTERCEPT (Strictly `campaigns.fundraiser`)
    // =========================================================================
    const db = await getD1Database();

    if (db) {
      try {
        const pathId = "'" + JSON_ROOT + ".id'";
        const pathUpperId = "'" + JSON_ROOT + ".ID'";
        const pathUserId = "'" + JSON_ROOT + ".user_id'";
        const pathFundraiserId = "'" + JSON_ROOT + ".fundraiser_id'";

        const fundraiserMatchExpr = (col: string) =>
          "(" +
          "(json_valid(" +
          col +
          ") AND CAST(COALESCE(" +
          "NULLIF(json_extract(" +
          col +
          ", " +
          pathId +
          "), ''), " +
          "NULLIF(json_extract(" +
          col +
          ", " +
          pathUpperId +
          "), ''), " +
          "NULLIF(json_extract(" +
          col +
          ", " +
          pathUserId +
          "), ''), " +
          "NULLIF(json_extract(" +
          col +
          ", " +
          pathFundraiserId +
          "), '')" +
          ") AS INTEGER) = ?) " +
          "OR (" +
          "COALESCE(TRIM(CAST(" +
          col +
          " AS TEXT)), '') != '' " +
          "AND LOWER(TRIM(CAST(" +
          col +
          " AS TEXT))) != 'null' " +
          "AND SUBSTR(LTRIM(CAST(" +
          col +
          " AS TEXT)), 1, 1) NOT IN ('{', '[') " +
          "AND CAST(" +
          col +
          " AS INTEGER) = ?" +
          ")" +
          ")";

        const ownedSql =
          "SELECT c.id, c.title, c.slug, c.status, c.fundraiser " +
          "FROM campaigns c " +
          "WHERE LOWER(TRIM(COALESCE(c.status, ''))) NOT IN ('trash', 'trashed') " +
          "AND " +
          fundraiserMatchExpr("c.fundraiser") +
          " ORDER BY c.id DESC";

        const donExtraConds: string[] = [];
        const donExtraBinds: any[] = [];

        if (requestedCampaignId > 0) {
          donExtraConds.push("d.campaign_id = ?");
          donExtraBinds.push(requestedCampaignId);
        }
        appendDateRange(
          donExtraConds,
          donExtraBinds,
          "d.created_at",
          startDate,
          endDate
        );
        const donExtraSql =
          donExtraConds.length > 0
            ? " AND " + donExtraConds.join(" AND ")
            : "";

        const donationsSql =
          "SELECT " +
          "d.id, d.uid, d.transaction_id, d.campaign_id, d.donor_id, d.donor, " +
          "d.amount, d.gateway_fee, d.platform_fee, " +
          "d.status, d.payment_status, d.is_anonymous, d.created_at, " +
          "dn.id AS joined_donor_id, " +
          "dn.first_name AS joined_donor_first_name, " +
          "dn.last_name AS joined_donor_last_name, " +
          "dn.email AS joined_donor_email, " +
          "dn.username AS joined_donor_username, " +
          "dn.phone AS joined_donor_phone, " +
          "dn.joined_at AS joined_donor_joined_at, " +
          "u.id AS joined_user_id, " +
          "u.username AS joined_user_username, " +
          "u.name AS joined_user_name, " +
          "u.email AS joined_user_email, " +
          "u.registered_date AS joined_user_registered_date " +
          "FROM donations d " +
          "INNER JOIN campaigns c ON d.campaign_id = c.id " +
          "LEFT JOIN donors dn ON d.donor_id > 0 AND dn.id = d.donor_id AND LOWER(COALESCE(dn.status, 'active')) NOT IN ('trash', 'trashed') " +
          "LEFT JOIN users u ON d.donor_id > 0 AND u.id = d.donor_id " +
          "WHERE LOWER(TRIM(COALESCE(c.status, ''))) NOT IN ('trash', 'trashed') " +
          "AND " +
          fundraiserMatchExpr("c.fundraiser") +
          " AND LOWER(TRIM(COALESCE(d.status, ''))) NOT IN ('trash', 'trashed') " +
          "AND LOWER(TRIM(COALESCE(d.status, ''))) IN ('completed', 'complete', 'paid', 'approved', 'success', 'successful') " +
          "AND (" +
          "COALESCE(TRIM(d.payment_status), '') = '' " +
          "OR LOWER(TRIM(d.payment_status)) NOT IN ('pending', 'unpaid', 'failed', 'cancelled', 'canceled', 'declined', 'rejected', 'refunded', 'trash', 'trashed')" +
          ")" +
          donExtraSql +
          " ORDER BY d.created_at DESC, d.id DESC";

        const [ownedRes, donRes, probeRes] = await db.batch([
          db.prepare(ownedSql).bind(auth.userId, auth.userId),
          db
            .prepare(donationsSql)
            .bind(auth.userId, auth.userId, ...donExtraBinds),
          db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
        ]);

        const d1IsPopulated = Boolean(probeRes?.results?.length);

        if (d1IsPopulated) {
          const ownedCampaignList: OwnedCampaignOption[] = (
            ownedRes?.results || []
          )
            .map((c: any) => ({
              id: Number(c.id),
              title: String(c.title || "Campaign #" + String(c.id)),
              slug: String(c.slug || ""),
              status: String(c.status || ""),
              fundraiser: safeParse(c.fundraiser),
            }))
            .filter((c: any) => isStrictFundraiserCampaign(c, auth.userId))
            .map(
              ({ fundraiser: _f, ...lean }: any): OwnedCampaignOption => lean
            );

          const ownedIds = new Set<number>(
            ownedCampaignList
              .map((c: OwnedCampaignOption) => c.id)
              .filter(Boolean)
          );

          if (
            ownedIds.size === 0 ||
            (requestedCampaignId > 0 && !ownedIds.has(requestedCampaignId))
          ) {
            return NextResponse.json(
              {
                success: true,
                data: [],
                donations: [],
                campaigns: ownedCampaignList,
              },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }

          const allowedIds =
            requestedCampaignId > 0
              ? new Set<number>([requestedCampaignId])
              : ownedIds;

          const completedRows = (donRes?.results || []).filter(
            (r: any) =>
              allowedIds.has(campaignIdOf(r)) && isCompletedDonation(r)
          );

          if (completedRows.length === 0) {
            return NextResponse.json(
              {
                success: true,
                data: [],
                donations: [],
                campaigns: ownedCampaignList,
              },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }

          const d1ById = new Map<number, RegisteredDonorProfile>();
          const d1ByEmail = new Map<string, RegisteredDonorProfile>();

          // 1a. Hydrate registered profiles already joined in SQL (`users` first, then `donors`)
          for (let i = 0; i < completedRows.length; i += 1) {
            const r = completedRows[i];
            if (isAnonymousDonation(r)) continue;

            const uid = Number(r?.joined_user_id ?? 0);
            if (uid > 0 && !d1ById.has(uid)) {
              const fullName = String(r?.joined_user_name ?? "").trim();
              const parts = fullName.split(/\s+/).filter(Boolean);
              const uEmail = String(r?.joined_user_email ?? "")
                .trim()
                .toLowerCase();
              const uProfile: RegisteredDonorProfile = {
                id: uid,
                first_name: parts[0] || "",
                last_name: parts.slice(1).join(" "),
                display_name:
                  fullName ||
                  String(r?.joined_user_username ?? "Donor #" + String(uid)),
                email: uEmail,
                phone: "",
                date_created: String(
                  r?.joined_user_registered_date ?? ""
                ).trim(),
              };
              d1ById.set(uid, uProfile);
              if (uEmail) d1ByEmail.set(uEmail, uProfile);
            }

            const did = Number(r?.joined_donor_id ?? 0);
            if (did > 0) {
              const prior = d1ById.get(did);
              const fName =
                String(r?.joined_donor_first_name ?? "").trim() ||
                prior?.first_name ||
                "";
              const lName =
                String(r?.joined_donor_last_name ?? "").trim() ||
                prior?.last_name ||
                "";
              const combined = [fName, lName].filter(Boolean).join(" ").trim();
              const dEmail =
                String(r?.joined_donor_email ?? "").trim().toLowerCase() ||
                prior?.email ||
                "";
              const dProfile: RegisteredDonorProfile = {
                id: did,
                first_name: fName,
                last_name: lName,
                display_name:
                  combined ||
                  prior?.display_name ||
                  String(r?.joined_donor_username ?? "Donor #" + String(did)),
                email: dEmail,
                phone:
                  String(r?.joined_donor_phone ?? "").trim() ||
                  prior?.phone ||
                  "",
                date_created:
                  String(r?.joined_donor_joined_at ?? "").trim() ||
                  prior?.date_created ||
                  "",
              };
              d1ById.set(did, dProfile);
              if (dEmail) d1ByEmail.set(dEmail, dProfile);
            }
          }

          // 1b. Only run a follow-up batch if guest emails (`donor_id = 0`) or unjoined JSON IDs remain
          const missingIds = new Set<number>();
          const missingEmails = new Set<string>();

          for (let i = 0; i < completedRows.length; i += 1) {
            const row = completedRows[i];
            if (isAnonymousDonation(row)) continue;
            const info = extractRawDonationDonor(row);
            if (info.donorId > 0 && !d1ById.has(info.donorId)) {
              missingIds.add(info.donorId);
            }
            if (info.email && !d1ByEmail.has(info.email)) {
              missingEmails.add(info.email);
            }
          }

          const lookupStmts: LookupStatementEntry[] = [];

          for (const idChunk of chunkArray(Array.from(missingIds), 40)) {
            const ph = idChunk.map(() => "?").join(",");
            lookupStmts.push({
              kind: "users",
              stmt: db
                .prepare(
                  "SELECT id, username, name, email, registered_date FROM users WHERE id IN (" +
                    ph +
                    ")"
                )
                .bind(...idChunk),
            });
            lookupStmts.push({
              kind: "donors",
              stmt: db
                .prepare(
                  "SELECT id, first_name, last_name, email, username, phone, joined_at FROM donors WHERE LOWER(COALESCE(status, 'active')) NOT IN ('trash', 'trashed') AND id IN (" +
                    ph +
                    ")"
                )
                .bind(...idChunk),
            });
          }

          for (const emailChunk of chunkArray(Array.from(missingEmails), 40)) {
            const ph = emailChunk.map(() => "?").join(",");
            lookupStmts.push({
              kind: "users",
              stmt: db
                .prepare(
                  "SELECT id, username, name, email, registered_date FROM users WHERE LOWER(TRIM(email)) IN (" +
                    ph +
                    ")"
                )
                .bind(...emailChunk),
            });
            lookupStmts.push({
              kind: "donors",
              stmt: db
                .prepare(
                  "SELECT id, first_name, last_name, email, username, phone, joined_at FROM donors WHERE LOWER(COALESCE(status, 'active')) NOT IN ('trash', 'trashed') AND LOWER(TRIM(email)) IN (" +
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
              const rows = lookupResults[idx]?.results || [];
              for (const userRow of rows) {
                const uid = Number(userRow?.id ?? 0);
                if (!uid) continue;
                const fullName = String(userRow?.name ?? "").trim();
                const parts = fullName.split(/\s+/).filter(Boolean);
                const userEmail = String(userRow?.email ?? "")
                  .trim()
                  .toLowerCase();

                const userProfile: RegisteredDonorProfile = {
                  id: uid,
                  first_name: parts[0] || "",
                  last_name: parts.slice(1).join(" "),
                  display_name:
                    fullName ||
                    String(userRow?.username ?? "Donor #" + String(uid)),
                  email: userEmail,
                  phone: "",
                  date_created: String(userRow?.registered_date ?? "").trim(),
                };
                if (!d1ById.has(uid)) d1ById.set(uid, userProfile);
                if (userEmail && !d1ByEmail.has(userEmail)) {
                  d1ByEmail.set(userEmail, userProfile);
                }
              }
            }

            for (let idx = 0; idx < lookupStmts.length; idx += 1) {
              if (lookupStmts[idx].kind !== "donors") continue;
              const rows = lookupResults[idx]?.results || [];
              for (const donorRow of rows) {
                const did = Number(donorRow?.id ?? 0);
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
                const donorEmail =
                  String(donorRow?.email ?? "").trim().toLowerCase() ||
                  prior?.email ||
                  "";

                const donorProfile: RegisteredDonorProfile = {
                  id: did,
                  first_name: fName,
                  last_name: lName,
                  display_name:
                    combined ||
                    prior?.display_name ||
                    String(donorRow?.username ?? "Donor #" + String(did)),
                  email: donorEmail,
                  phone:
                    String(donorRow?.phone ?? "").trim() || prior?.phone || "",
                  date_created:
                    String(donorRow?.joined_at ?? "").trim() ||
                    prior?.date_created ||
                    "",
                };
                d1ById.set(did, donorProfile);
                if (donorEmail) d1ByEmail.set(donorEmail, donorProfile);
              }
            }
          }

          const { donors: d1Aggregated, donations: d1Events } =
            aggregateCompletedDonors(
              completedRows,
              allowedIds,
              d1ById,
              d1ByEmail
            );

          return NextResponse.json(
            {
              success: true,
              data: d1Aggregated,
              donations: d1Events,
              campaigns: ownedCampaignList,
            },
            { status: 200, headers: D1_EDGE_HEADERS }
          );
        }
      } catch (d1Error) {
        console.error(
          "D1 FUNDRAISER DONORS INTERCEPT FAILED, FALLING BACK TO WP:",
          d1Error
        );
      }
    }

    // =========================================================================
    // 2. WORDPRESS API FALLBACK (Preserves existing WP API routes untouched)
    // =========================================================================
    const wpCampaigns = await ownedCampaigns(req, auth.userId);
    const wpOwnedCampaignList: OwnedCampaignOption[] = (
      Array.isArray(wpCampaigns) ? wpCampaigns : []
    )
      .filter((c: any) => isStrictFundraiserCampaign(c, auth.userId))
      .map(
        (c: any): OwnedCampaignOption => ({
          id: Number(c.id),
          title: String(c.title || "Campaign #" + String(c.id)),
          slug: String(c.slug || ""),
          status: String(c.status || ""),
        })
      );

    const wpOwnedIds = new Set<number>(
      wpOwnedCampaignList
        .map((c: OwnedCampaignOption) => c.id)
        .filter((id: number) => id > 0)
    );

    if (
      wpOwnedIds.size === 0 ||
      (requestedCampaignId > 0 && !wpOwnedIds.has(requestedCampaignId))
    ) {
      return NextResponse.json({
        success: true,
        data: [],
        donations: [],
        campaigns: wpOwnedCampaignList,
      });
    }

    const allowedCampaignIds =
      requestedCampaignId > 0
        ? new Set<number>([requestedCampaignId])
        : wpOwnedIds;

    const allWpDonations: any[] = [];
    for (let page = 1; page <= 25; page += 1) {
      const q = new URLSearchParams({
        page: String(page),
        per_page: "100",
        orderby: "id",
        order: "desc",
        status: "completed",
      });
      if (startDate) q.set("start_date", startDate);
      if (endDate) q.set("end_date", endDate);
      if (requestedCampaignId > 0) {
        q.set("campaign_id", String(requestedCampaignId));
      }

      const { response, data } = await growfundJson(
        apiBase + "/donations?" + q.toString(),
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: auth.authorization,
          },
        },
        WP_TIMEOUT_MS
      );

      if (!response.ok) {
        if (page === 1) {
          return NextResponse.json(data, { status: response.status });
        }
        break;
      }

      const batch = extractRows(data);
      allWpDonations.push(...batch);
      if (batch.length < 100) break;
    }

    const wpCompletedDonations = allWpDonations.filter((r: any) => {
      if (!allowedCampaignIds.has(campaignIdOf(r))) return false;
      if (!isCompletedDonation(r)) return false;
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

    for (const r of wpCompletedDonations) {
      if (isAnonymousDonation(r)) continue;
      const info = extractRawDonationDonor(r);
      if (info.donorId > 0 && info.email) {
        emailsWithId.add(info.email);
      }
    }

    for (const r of wpCompletedDonations) {
      if (isAnonymousDonation(r)) continue;
      const info = extractRawDonationDonor(r);
      if (info.donorId === 0 && info.email && !emailsWithId.has(info.email)) {
        guestEmailsToLookup.add(info.email);
      }
    }

    const wpById = new Map<number, RegisteredDonorProfile>();
    const wpByEmail = new Map<string, RegisteredDonorProfile>();

    const pendingGuestEmails = Array.from(guestEmailsToLookup);
    for (const emailBatch of chunkArray(pendingGuestEmails, 5)) {
      const resolvedProfiles = await Promise.all(
        emailBatch.map((guestEmail: string) =>
          lookupWpDonorByEmail(
            guestEmail,
            auth.authorization,
            req.nextUrl.origin
          )
        )
      );

      for (const foundProfile of resolvedProfiles) {
        if (foundProfile !== null) {
          wpById.set(foundProfile.id, foundProfile);
          wpByEmail.set(foundProfile.email, foundProfile);
        }
      }
    }

    const { donors: wpAggregated, donations: wpEvents } =
      aggregateCompletedDonors(
        wpCompletedDonations,
        allowedCampaignIds,
        wpById,
        wpByEmail
      );

    return NextResponse.json(
      {
        success: true,
        data: wpAggregated,
        donations: wpEvents,
        campaigns: wpOwnedCampaignList,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Hiilbox-Source": "WP-Fallback",
        },
      }
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to load fundraiser donors.",
      },
      { status: 500 }
    );
  }
}