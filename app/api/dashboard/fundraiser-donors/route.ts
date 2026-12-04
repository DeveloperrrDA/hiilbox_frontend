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
  total_cents: number;
  currency: string;
  latest_donation: {
    amount: number;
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
  currency: string;
  latest_donation: {
    amount: number;
    currency: string;
    date: string;
  };
  date_created: string;
}

interface LookupStatementEntry {
  kind: "donors" | "users";
  stmt: any;
}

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
  return Number(firstVal(row, "campaign.id", "campaign_id", "fund_id") ?? 0);
}

function amountCentsOf(row: any): number {
  const v = Number(
    firstVal(
      row,
      "amount",
      "donation_amount",
      "total",
      "gross_amount",
      "order_total"
    )
  );
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) : 0;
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

function isCompletedDonation(row: any): boolean {
  const status = String(firstVal(row, "status", "donation_status") ?? "")
    .trim()
    .toLowerCase();
  const paymentStatus = String(firstVal(row, "payment_status") ?? "")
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
    d?.email ?? d?.user_email ?? firstVal(row, "email", "user_email") ?? ""
  )
    .trim()
    .toLowerCase();

  const firstName = String(
    d?.first_name ?? firstVal(row, "first_name") ?? ""
  ).trim();
  const lastName = String(
    d?.last_name ?? firstVal(row, "last_name") ?? ""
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
 * - Resolves guest checkouts (`id === 0`) to their registered Donor ID via `registeredByEmail`
 * - Merges guest + logged-in completed donations belonging to the same person into one row
 * - Computes `donations_count` and `total_given` strictly from completed donations
 */
function aggregateCompletedDonors(
  completedDonations: any[],
  registeredById: Map<number, RegisteredDonorProfile>,
  registeredByEmail: Map<string, RegisteredDonorProfile>
): DonorOutputRow[] {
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

  for (const row of completedDonations) {
    if (isAnonymousDonation(row)) continue;
    const info = extractRawDonationDonor(row);
    if (info.donorId > 0 && info.email) {
      if (!emailToId.has(info.email)) {
        emailToId.set(info.email, info.donorId);
      }
      if (!idToEmail.has(info.donorId)) {
        idToEmail.set(info.donorId, info.email);
      }
    }
  }

  const groups = new Map<string, DonorAggregate>();

  completedDonations.forEach((row: any, idx: number) => {
    const cents = amountCentsOf(row);
    const amountDollars = Number((cents / 100).toFixed(2));
    const rowDate = dateRawOf(row);
    const safeCurrency = normalizeCurrencyCode(
      firstVal(row, "currency_code", "currency")
    );

    if (isAnonymousDonation(row)) {
      const anonId = String(firstVal(row, "id", "donation_id", "uid") ?? idx);
      const anonKey = "anonymous:" + anonId;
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
        total_cents: cents,
        currency: safeCurrency,
        latest_donation: {
          amount: amountDollars,
          currency: safeCurrency,
          date: rowDate,
        },
        date_created: rowDate,
      });
      return;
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

    const fallbackGuestId = String(
      firstVal(row, "id", "donation_id", "uid") ?? idx
    );
    const groupKey =
      resolvedId > 0
        ? "id:" + String(resolvedId)
        : resolvedEmail
          ? "email:" + resolvedEmail
          : "guest:" + fallbackGuestId;

    const resolvedFirstName = String(
      regProfile?.first_name || donorInfo.first_name || ""
    );
    const resolvedLastName = String(
      regProfile?.last_name || donorInfo.last_name || ""
    );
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
    );
    const finalEmail = String(regProfile?.email || resolvedEmail || "");
    const finalPhone = String(regProfile?.phone || donorInfo.phone || "");
    const finalDateCreated = String(
      regProfile?.date_created || donorInfo.date_created || rowDate || ""
    );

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
        total_cents: cents,
        currency: safeCurrency,
        latest_donation: {
          amount: amountDollars,
          currency: safeCurrency,
          date: rowDate,
        },
        date_created: finalDateCreated,
      });
      return;
    }

    const isNewerDonation =
      parseTimestamp(rowDate) > parseTimestamp(existing.latest_donation?.date);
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
      total_cents: existing.total_cents + cents,
      latest_donation: isNewerDonation
        ? {
            amount: amountDollars,
            currency: safeCurrency,
            date: rowDate,
          }
        : existing.latest_donation,
      date_created:
        regProfile?.date_created || existing.date_created || finalDateCreated,
    });
  });

  const output: DonorOutputRow[] = Array.from(groups.values()).map(
    (entry: DonorAggregate) => {
      const { total_cents, ...rest } = entry;
      return {
        ...rest,
        total_given: Number((total_cents / 100).toFixed(2)),
      };
    }
  );

  output.sort(
    (a, b) =>
      b.total_given - a.total_given ||
      b.donations_count - a.donations_count ||
      parseTimestamp(b.latest_donation?.date) -
        parseTimestamp(a.latest_donation?.date)
  );

  return output;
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
    // 1. D1 EDGE INTERCEPT (Owned campaigns + completed donations + email->ID)
    // =========================================================================
    const db = await getD1Database();

    if (db) {
      try {
        const pathId = "'" + JSON_ROOT + ".id'";
        const pathUpperId = "'" + JSON_ROOT + ".ID'";
        const pathUserId = "'" + JSON_ROOT + ".user_id'";

        const ownedSql =
          "SELECT id, title, slug, status, start_date, author, fundraiser " +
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
          ") AS INTEGER) = ?)" +
          ") " +
          "ORDER BY id DESC";

        const [ownedRes, probeRes] = await db.batch([
          db.prepare(ownedSql).bind(auth.userId, auth.userId),
          db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
        ]);

        const d1IsPopulated = Boolean(probeRes?.results?.length);

        if (d1IsPopulated) {
          const ownedCampaignList = (ownedRes?.results || [])
            .map((c: any) => ({
              id: Number(c.id),
              title: String(c.title || "Campaign #" + String(c.id)),
              slug: String(c.slug || ""),
              status: String(c.status || ""),
              author: safeParse(c.author),
              fundraiser: safeParse(c.fundraiser),
            }))
            .filter((c: any) => belongsToUser(c, auth.userId))
            .map(({ author: _a, fundraiser: _f, ...lean }: any) => lean);

          const ownedIds = new Set<number>(
            ownedCampaignList
              .map((c: { id: number }) => c.id)
              .filter(Boolean)
          );

          if (
            ownedIds.size === 0 ||
            (requestedCampaignId > 0 && !ownedIds.has(requestedCampaignId))
          ) {
            return NextResponse.json(
              { success: true, data: [], campaigns: ownedCampaignList },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }

          const targetCampaignIds =
            requestedCampaignId > 0
              ? [requestedCampaignId]
              : Array.from(ownedIds);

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
              "d.id, d.uid, d.transaction_id, d.campaign_id, d.donor_id, d.donor, " +
              "d.amount, d.status, d.payment_status, d.is_anonymous, d.created_at " +
              "FROM donations d " +
              "WHERE d.campaign_id IN (" +
              placeholders +
              ") " +
              "AND LOWER(TRIM(COALESCE(d.status, ''))) NOT IN ('trash', 'trashed') " +
              "AND LOWER(TRIM(COALESCE(d.status, ''))) IN ('completed', 'complete', 'paid', 'approved', 'success', 'successful') " +
              "AND (" +
              "COALESCE(TRIM(d.payment_status), '') = '' " +
              "OR LOWER(TRIM(d.payment_status)) NOT IN ('pending', 'unpaid', 'failed', 'cancelled', 'canceled', 'declined', 'rejected', 'refunded', 'trash', 'trashed')" +
              ")" +
              dateSql +
              " ORDER BY d.created_at DESC, d.id DESC";

            return db.prepare(sql).bind(...chunk, ...dateBindings);
          });

          const donationBatchRes = await db.batch(donationStmts);
          const completedRows = donationBatchRes
            .flatMap((res: any) => res?.results || [])
            .filter(isCompletedDonation);

          if (completedRows.length === 0) {
            return NextResponse.json(
              { success: true, data: [], campaigns: ownedCampaignList },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }

          const candidateIds = new Set<number>();
          const candidateEmails = new Set<string>();

          for (const row of completedRows) {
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

          for (const emailChunk of chunkArray(Array.from(candidateEmails), 40)) {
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

            lookupStmts.forEach((entry: LookupStatementEntry, idx: number) => {
              if (entry.kind !== "users") return;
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
                d1ById.set(uid, userProfile);
                if (userEmail) d1ByEmail.set(userEmail, userProfile);
              }
            });

            lookupStmts.forEach((entry: LookupStatementEntry, idx: number) => {
              if (entry.kind !== "donors") return;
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
            });
          }

          const d1Aggregated = aggregateCompletedDonors(
            completedRows,
            d1ById,
            d1ByEmail
          );

          return NextResponse.json(
            {
              success: true,
              data: d1Aggregated,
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
    const wpOwnedCampaignList = (Array.isArray(wpCampaigns) ? wpCampaigns : [])
      .filter((c: any) => {
        const st = String(c?.status ?? "").trim().toLowerCase();
        return st !== "trash" && st !== "trashed" && Number(c?.id) > 0;
      })
      .map((c: any) => ({
        id: Number(c.id),
        title: String(c.title || "Campaign #" + String(c.id)),
        slug: String(c.slug || ""),
        status: String(c.status || ""),
      }));

    const wpOwnedIds = new Set<number>(
      wpOwnedCampaignList.map((c: { id: number }) => c.id)
    );

    if (
      wpOwnedIds.size === 0 ||
      (requestedCampaignId > 0 && !wpOwnedIds.has(requestedCampaignId))
    ) {
      return NextResponse.json({
        success: true,
        data: [],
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

    const wpAggregated = aggregateCompletedDonors(
      wpCompletedDonations,
      wpById,
      wpByEmail
    );

    return NextResponse.json(
      {
        success: true,
        data: wpAggregated,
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