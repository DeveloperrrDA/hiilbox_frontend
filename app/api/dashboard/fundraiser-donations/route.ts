import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import {
  apiBase,
  combinedHeaders,
  getSystemToken,
  growfundJson,
  requireUser,
} from "../campaigns/_server";
import { belongsToUser, extractRows, ownedCampaigns } from "../_owned";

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

/* -------------------------------------------------------------------------- */
/*                               Data Helpers                                 */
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
  const v = firstVal(row, "is_anonymous", "anonymous");
  return (
    v === true ||
    v === 1 ||
    v === "1" ||
    String(v ?? "").trim().toLowerCase() === "true"
  );
}

function effectiveDonationStatus(row: any): string {
  const rawStatus = String(
    firstVal(row, "status", "donation_status") ?? ""
  )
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

  if (rawStatus === "refunded" || payStatus === "refunded") {
    return "refunded";
  }

  if (
    rawStatus === "cancelled" ||
    rawStatus === "canceled" ||
    payStatus === "cancelled" ||
    payStatus === "canceled"
  ) {
    return "cancelled";
  }

  if (
    rawStatus === "failed" ||
    rawStatus === "declined" ||
    rawStatus === "rejected" ||
    payStatus === "failed" ||
    payStatus === "declined" ||
    payStatus === "rejected"
  ) {
    return "failed";
  }

  if (payStatus && NON_COMPLETED_PAYMENT_STATUSES.has(payStatus)) {
    return "pending";
  }

  if (
    (rawStatus && COMPLETED_STATUSES.has(rawStatus)) ||
    (payStatus && COMPLETED_STATUSES.has(payStatus))
  ) {
    return "completed";
  }

  if (
    rawStatus === "pending" ||
    rawStatus === "processing" ||
    rawStatus === "on-hold" ||
    rawStatus === "unpaid"
  ) {
    return "pending";
  }

  return rawStatus || payStatus || "pending";
}

function extractRawDonationDonor(row: any): {
  donorId: number;
  email: string;
  first_name: string;
  last_name: string;
  display_name: string;
  phone: string;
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

  return {
    donorId,
    email,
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

/**
 * Hydrates and sanitizes fundraiser donations:
 * - Reads ONLY `amount`, `gateway_fee`, and `platform_fee` recorded at checkout (zero synthetic fees)
 * - Computes `net_amount = max(0, amount - (gateway_fee + platform_fee))` in exact 10^-5 micro5 units
 * - Masks anonymous donors completely (`id: 0`, `"Anonymous"`, no email/phone)
 * - Resolves non-anonymous guest checkouts to their registered Donor ID via email/ID lookup
 */
function hydrateFundraiserDonations(
  rawDonations: any[],
  campaignMap: Map<number, OwnedCampaignInfo>,
  registeredById: Map<number, RegisteredDonorProfile>,
  registeredByEmail: Map<string, RegisteredDonorProfile>
): any[] {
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

  for (let i = 0; i < rawDonations.length; i += 1) {
    const r = rawDonations[i];
    if (isAnonymousDonation(r)) continue;
    const info = extractRawDonationDonor(r);
    if (info.donorId > 0 && info.email) {
      if (!emailToId.has(info.email)) emailToId.set(info.email, info.donorId);
      if (!idToEmail.has(info.donorId)) idToEmail.set(info.donorId, info.email);
    }
  }

  const seenDonationKeys = new Set<string>();
  const hydratedRows: any[] = [];

  for (let i = 0; i < rawDonations.length; i += 1) {
    const row = rawDonations[i];
    const effStatus = effectiveDonationStatus(row);
    if (effStatus === "trashed") continue;

    const cid = campaignIdOf(row);
    const campInfo = campaignMap.get(cid);
    if (!campInfo) continue;

    const rowIdNum = Number(row?.id ?? row?.donation_id ?? 0);
    const dedupeKey =
      rowIdNum > 0
        ? "id:" + String(rowIdNum)
        : "uid:" + String(row?.uid ?? row?.transaction_id ?? i);
    if (seenDonationKeys.has(dedupeKey)) continue;
    seenDonationKeys.add(dedupeKey);

    // Strictly use checkout-recorded `amount`, `gateway_fee`, and `platform_fee`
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
    const gatewayFeeMicro5 = toFeeMicro5(row?.gateway_fee);
    const platformFeeMicro5 = toFeeMicro5(row?.platform_fee);
    const processingFeesMicro5 = gatewayFeeMicro5 + platformFeeMicro5;
    const rowNetMicro5 = Math.max(0, amountMicro5 - processingFeesMicro5);

    const isAnon = isAnonymousDonation(row);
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
      const info = extractRawDonationDonor(row);
      const mappedId = info.email ? emailToId.get(info.email) ?? 0 : 0;
      resolvedDonorId = info.donorId > 0 ? info.donorId : mappedId;

      const mappedEmail =
        resolvedDonorId > 0 ? idToEmail.get(resolvedDonorId) ?? "" : "";
      const resolvedEmail = info.email || mappedEmail;

      const regProfile =
        (resolvedDonorId > 0
          ? registeredById.get(resolvedDonorId)
          : undefined) ??
        (resolvedEmail ? registeredByEmail.get(resolvedEmail) : undefined);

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

      safeDonor = {
        id: resolvedDonorId,
        first_name: firstName || displayName.split(/\s+/)[0] || fallbackLabel,
        last_name: lastName,
        display_name: displayName,
        email: String(regProfile?.email || resolvedEmail || ""),
        phone: String(regProfile?.phone || info.phone || ""),
      };
    }

    const parsedRowCamp = safeParse(row?.campaign);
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
      processing_fees: micro5ToExactNumber(processingFeesMicro5),
      net_amount: micro5ToExactNumber(rowNetMicro5),
      net_amount_exact: micro5ToFixed5String(rowNetMicro5),
      status: effStatus,
      payment_status: String(row?.payment_status ?? "").trim() || null,
      payment_method: safeParse(row?.payment_method),
      is_anonymous: isAnon,
      is_manual: Boolean(row?.is_manual),
      created_at: dateRawOf(row),
    });
  }

  hydratedRows.sort(
    (a, b) =>
      parseTimestamp(b.created_at) - parseTimestamp(a.created_at) ||
      Number(b.id || 0) - Number(a.id || 0)
  );

  return hydratedRows;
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
      };
    }
  }

  return null;
}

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

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  const sp = req.nextUrl.searchParams;
  const requestedCampaignId = Number(sp.get("campaign_id") || 0);
  const startDate = sp.get("start_date")?.trim() || "";
  const endDate = sp.get("end_date")?.trim() || "";

  try {
    // =========================================================================
    // 1. D1 EDGE INTERCEPT (Owned campaigns + donations + donor hydration)
    // =========================================================================
    const db = await getD1Database();

    if (db) {
      try {
        const pathId = "'" + JSON_ROOT + ".id'";
        const pathUpperId = "'" + JSON_ROOT + ".ID'";
        const pathUserId = "'" + JSON_ROOT + ".user_id'";

        const ownedSql =
          "SELECT " +
          "id, title, slug, images, status, goal_amount, fund_raised, author, fundraiser " +
          "FROM campaigns " +
          "WHERE LOWER(TRIM(COALESCE(status, ''))) NOT IN ('trash', 'trashed') " +
          "AND (" +
          "(json_valid(fundraiser) AND CAST(COALESCE(" +
          "NULLIF(json_extract(fundraiser, " +
          pathId +
          "), ''), " +
          "NULLIF(json_extract(fundraiser, " +
          pathUpperId +
          "), ''), " +
          "NULLIF(json_extract(fundraiser, " +
          pathUserId +
          "), '')" +
          ") AS INTEGER) = ?) " +
          "OR " +
          "(json_valid(author) AND CAST(COALESCE(" +
          "NULLIF(json_extract(author, " +
          pathId +
          "), ''), " +
          "NULLIF(json_extract(author, " +
          pathUpperId +
          "), ''), " +
          "NULLIF(json_extract(author, " +
          pathUserId +
          "), '')" +
          ") AS INTEGER) = ?) " +
          "OR (" +
          "COALESCE(TRIM(CAST(fundraiser AS TEXT)), '') != '' " +
          "AND SUBSTR(LTRIM(CAST(fundraiser AS TEXT)), 1, 1) NOT IN ('{', '[') " +
          "AND CAST(fundraiser AS INTEGER) = ?" +
          ") " +
          "OR (" +
          "COALESCE(TRIM(CAST(author AS TEXT)), '') != '' " +
          "AND SUBSTR(LTRIM(CAST(author AS TEXT)), 1, 1) NOT IN ('{', '[') " +
          "AND CAST(author AS INTEGER) = ?" +
          ")" +
          ") " +
          "ORDER BY id DESC";

        const [ownedRes, probeRes] = await db.batch([
          db
            .prepare(ownedSql)
            .bind(auth.userId, auth.userId, auth.userId, auth.userId),
          db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
        ]);

        const d1IsPopulated = Boolean(probeRes?.results?.length);

        if (d1IsPopulated) {
          const ownedCampaignList: OwnedCampaignInfo[] = (
            ownedRes?.results || []
          )
            .map((c: any) => {
              const parsedImages = safeParse(c.images);
              return {
                id: Number(c.id),
                title: String(c.title || "Campaign #" + String(c.id)),
                slug: String(c.slug || ""),
                status: String(c.status || ""),
                goal_amount: Number(c.goal_amount || 0),
                fund_raised: Number(c.fund_raised || 0),
                images: Array.isArray(parsedImages) ? parsedImages : [],
                author: safeParse(c.author),
                fundraiser: safeParse(c.fundraiser),
              };
            })
            .filter((c: any) => belongsToUser(c, auth.userId))
            .map(
              ({
                author: _a,
                fundraiser: _f,
                ...lean
              }: any): OwnedCampaignInfo => lean
            );

          const campaignMap = new Map<number, OwnedCampaignInfo>();
          for (let i = 0; i < ownedCampaignList.length; i += 1) {
            const c = ownedCampaignList[i];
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
              "d.amount, d.gateway_fee, d.platform_fee, " +
              "d.status, d.payment_status, d.payment_method, d.is_anonymous, d.is_manual, " +
              "d.created_at " +
              "FROM donations d " +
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
            const row = rawD1Donations[i];
            if (isAnonymousDonation(row)) continue;
            const info = extractRawDonationDonor(row);
            if (info.donorId > 0) candidateIds.add(info.donorId);
            if (info.email) candidateEmails.add(info.email);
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

          for (const emailChunk of chunkArray(Array.from(candidateEmails), 40)) {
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
              for (let uIdx = 0; uIdx < userRows.length; uIdx += 1) {
                const userRow = userRows[uIdx];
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
                };
                d1ById.set(uid, userProfile);
                if (userEmail) d1ByEmail.set(userEmail, userProfile);
              }
            }

            for (let idx = 0; idx < lookupStmts.length; idx += 1) {
              if (lookupStmts[idx].kind !== "donors") continue;
              const donorRows = lookupResults[idx]?.results || [];
              for (let dIdx = 0; dIdx < donorRows.length; dIdx += 1) {
                const donorRow = donorRows[dIdx];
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
                };
                d1ById.set(did, donorProfile);
                if (donorEmail) d1ByEmail.set(donorEmail, donorProfile);
              }
            }
          }

          const hydrated = hydrateFundraiserDonations(
            rawD1Donations,
            campaignMap,
            d1ById,
            d1ByEmail
          );

          return NextResponse.json(
            {
              success: true,
              data: hydrated,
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
    // 2. WORDPRESS API FALLBACK (Preserves existing WP API routes untouched)
    // =========================================================================
    const wpCampaigns = await ownedCampaigns(req, auth.userId);
    const wpOwnedCampaignList: OwnedCampaignInfo[] = (
      Array.isArray(wpCampaigns) ? wpCampaigns : []
    )
      .filter((c: any) => {
        const st = String(c?.status ?? "").trim().toLowerCase();
        return st !== "trash" && st !== "trashed" && Number(c?.id) > 0;
      })
      .map((c: any) => {
        const parsedImages = safeParse(c?.images);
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
    for (let i = 0; i < wpOwnedCampaignList.length; i += 1) {
      const c = wpOwnedCampaignList[i];
      wpCampaignMap.set(c.id, c);
    }

    if (
      wpCampaignMap.size === 0 ||
      (requestedCampaignId > 0 && !wpCampaignMap.has(requestedCampaignId))
    ) {
      return NextResponse.json(
        {
          success: true,
          data: [],
          campaigns: wpOwnedCampaignList.map((c) => ({
            id: c.id,
            title: c.title,
          })),
        },
        {
          headers: {
            "Cache-Control": "private, no-store",
            "X-Hiilbox-Source": "WP-Fallback",
          },
        }
      );
    }

    const allowedCampaignMap =
      requestedCampaignId > 0
        ? new Map<number, OwnedCampaignInfo>([
            [requestedCampaignId, wpCampaignMap.get(requestedCampaignId)!],
          ])
        : wpCampaignMap;

    const allWpDonations: any[] = [];
    for (let wpPage = 1; wpPage <= 25; wpPage += 1) {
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
        if (wpPage === 1) {
          return NextResponse.json(data, { status: response.status });
        }
        break;
      }

      const batch = extractRows(data);
      allWpDonations.push(...batch);
      if (batch.length < 100) break;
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

    for (let i = 0; i < wpScopedDonations.length; i += 1) {
      const r = wpScopedDonations[i];
      if (isAnonymousDonation(r)) continue;
      const info = extractRawDonationDonor(r);
      if (info.donorId > 0 && info.email) {
        emailsWithId.add(info.email);
      }
    }

    for (let i = 0; i < wpScopedDonations.length; i += 1) {
      const r = wpScopedDonations[i];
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

      for (let pIdx = 0; pIdx < resolvedProfiles.length; pIdx += 1) {
        const foundProfile = resolvedProfiles[pIdx];
        if (foundProfile !== null) {
          wpById.set(foundProfile.id, foundProfile);
          wpByEmail.set(foundProfile.email, foundProfile);
        }
      }
    }

    const wpHydrated = hydrateFundraiserDonations(
      wpScopedDonations,
      allowedCampaignMap,
      wpById,
      wpByEmail
    );

    return NextResponse.json(
      {
        success: true,
        data: wpHydrated,
        campaigns: wpOwnedCampaignList.map((c) => ({
          id: c.id,
          title: c.title,
        })),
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
            : "Unable to load fundraiser donations.",
      },
      { status: 500 }
    );
  }
}