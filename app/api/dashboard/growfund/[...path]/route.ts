import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import {
  apiBase,
  combinedHeaders,
  getSystemToken,
  growfundJson,
  requireUser,
} from "../../campaigns/_server";

const WP_TIMEOUT_MS = 8_000;
const JSON_ROOT = String.fromCharCode(36);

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

const NON_COMPLETED_STATUSES = new Set([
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

const ALLOWED = [
  /^auth\/me$/,
  /^donations\/paginated$/,
  /^donation\/[A-Za-z0-9_-]+\/receipt$/,
  /^donation\/\d+\/update-status$/,
  /^fundraiser\/wallet\/info$/,
  /^fundraiser\/get-payout-method$/,
  /^fundraiser\/update-payout-method$/,
  /^fundraiser\/kyc$/,
  /^fundraiser\/withdrawal\/request\/create$/,
  /^fundraiser\/withdrawal\/requests\/paginated$/,
  /^fundraiser\/\d+\/update-payout-method$/,
  /^fundraiser\/\d+\/update$/,
  /^fundraiser\/\d+\/overview$/,
  /^fundraiser\/\d+\/activities$/,
  /^donor\/\d+\/overview$/,
  /^donor\/\d+\/activities$/,
  /^donor\/\d+\/donations$/,
];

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

function isIsoYmd(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function nextDayIso(dateStr: string): string | null {
  if (!isIsoYmd(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString().slice(0, 10);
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

function extractRows(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data?.results)) return data.data.results;
  if (Array.isArray(data?.paginated?.results)) return data.paginated.results;
  if (Array.isArray(data?.results)) return data.results;
  if (Array.isArray(data?.data?.data)) return data.data.data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.donations)) return data.donations;
  if (Array.isArray(data?.requests)) return data.requests;
  if (Array.isArray(data?.withdrawals)) return data.withdrawals;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

function collectUserEmails(userObj: any): Set<string> {
  const emails = new Set<string>();
  const add = (val: unknown) => {
    const cleaned = String(val ?? "").trim().toLowerCase();
    if (cleaned && cleaned.includes("@")) {
      emails.add(cleaned);
    }
  };
  add(userObj?.email);
  add(userObj?.user_email);
  add(userObj?.data?.email);
  add(userObj?.data?.user_email);
  return emails;
}

function normalizeDonationStatus(row: any): string {
  const rawStatus = String(row?.status ?? row?.donation_status ?? "")
    .trim()
    .toLowerCase();
  const payStatus = String(row?.payment_status ?? row?.order_status ?? "")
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
  if (payStatus && NON_COMPLETED_STATUSES.has(payStatus)) {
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

function resolveFundraiserDisplayName(
  fundraiserObj: any,
  authorObj: any
): string {
  const fromPerson = (p: any): string => {
    if (!p || typeof p !== "object") return "";
    const combined = [p.first_name, p.last_name]
      .filter((part) => typeof part === "string" && part.trim())
      .join(" ")
      .trim();
    return String(p.display_name || combined || p.name || p.username || "").trim();
  };
  return fromPerson(fundraiserObj) || fromPerson(authorObj) || "Fundraiser";
}

function hydratePersonalDonationRow(row: any): any {
  const parsedCampaign = safeParse(row?.campaign);
  const joinedImages = safeParse(row?.joined_campaign_images);
  const joinedFundraiser = safeParse(row?.joined_campaign_fundraiser);
  const joinedAuthor = safeParse(row?.joined_campaign_author);
  const parsedFundraiser = safeParse(row?.fundraiser) ?? joinedFundraiser;

  const baseCamp =
    parsedCampaign && typeof parsedCampaign === "object" ? parsedCampaign : {};
  const campImages =
    Array.isArray(baseCamp.images) && baseCamp.images.length > 0
      ? baseCamp.images
      : Array.isArray(joinedImages)
        ? joinedImages
        : [];

  const cid = Number(row?.campaign_id ?? baseCamp.id ?? 0);
  const campTitle = String(
    baseCamp.title ||
      row?.joined_campaign_title ||
      row?.campaign_title ||
      (cid > 0 ? "Campaign #" + String(cid) : "Campaign")
  ).trim();

  const fundraiserName = String(
    row?.fundraiser_name ||
      baseCamp.fundraiser_name ||
      resolveFundraiserDisplayName(
        parsedFundraiser ?? baseCamp.fundraiser,
        joinedAuthor ?? baseCamp.author
      )
  ).trim();

  const effStatus = normalizeDonationStatus(row);
  const cleanPayStatus = String(row?.payment_status ?? "").trim();

  return {
    ...row,
    id: row?.id ?? row?.donation_id,
    campaign_id: cid,
    campaign_title: campTitle,
    fundraiser_name: fundraiserName,
    fundraiser:
      parsedFundraiser && typeof parsedFundraiser === "object"
        ? {
            ...parsedFundraiser,
            name: parsedFundraiser.name || fundraiserName,
          }
        : { name: fundraiserName },
    campaign: {
      ...baseCamp,
      id: cid || baseCamp.id,
      title: campTitle,
      slug: String(baseCamp.slug || row?.joined_campaign_slug || ""),
      status: String(
        baseCamp.status || row?.joined_campaign_status || "published"
      ),
      images: campImages,
      fundraiser_name: fundraiserName,
    },
    donor: safeParse(row?.donor),
    fund: safeParse(row?.fund),
    payment_method: safeParse(row?.payment_method),
    status: effStatus,
    payment_status: cleanPayStatus || null,
    is_anonymous: Boolean(
      row?.is_anonymous === true ||
        row?.is_anonymous === 1 ||
        String(row?.is_anonymous ?? "").trim().toLowerCase() === "true" ||
        String(row?.is_anonymous ?? "").trim() === "1"
    ),
  };
}

/**
 * Strictly verifies that a donation row was personally made by `userId`
 * (via Donor ID or verified account email) so campaign donations from strangers
 * never leak into a fundraiser's "My Donations" list during WP fallback.
 */
function isDonationMadeByUser(
  row: any,
  userId: number,
  userEmails: Set<string>
): boolean {
  if (normalizeDonationStatus(row) === "trashed") return false;

  const parsedDonor = safeParse(row?.donor) ?? safeParse(row?.user) ?? {};
  const rowDonorId = Number(
    parsedDonor?.id ??
      parsedDonor?.ID ??
      parsedDonor?.user_id ??
      row?.donor_id ??
      row?.user_id ??
      0
  );

  if (rowDonorId > 0 && rowDonorId === userId) {
    return true;
  }

  if (userEmails.size > 0) {
    const rowEmail = String(
      parsedDonor?.email ??
        parsedDonor?.user_email ??
        row?.donor_email ??
        row?.email ??
        row?.user_email ??
        ""
    )
      .trim()
      .toLowerCase();

    if (rowEmail && userEmails.has(rowEmail)) {
      return true;
    }
  }

  return false;
}

function buildStrictFundraiserSql(col: string): string {
  const pathId = "'" + JSON_ROOT + ".id'";
  const pathUpperId = "'" + JSON_ROOT + ".ID'";
  const pathUserId = "'" + JSON_ROOT + ".user_id'";
  const pathFundraiserId = "'" + JSON_ROOT + ".fundraiser_id'";

  return (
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
    ")"
  );
}

function hydrateWithdrawalRow(row: any, fallbackFundraiserId: number): any {
  const parsedFundraiser = safeParse(row?.fundraiser);
  const parsedMethod = safeParse(row?.method ?? row?.payment_method);
  const methodLabel =
    parsedMethod && typeof parsedMethod === "object"
      ? String(
          parsedMethod.label ??
            parsedMethod.title ??
            parsedMethod.name ??
            parsedMethod.payment_method ??
            parsedMethod.method ??
            ""
        ).trim()
      : String(parsedMethod ?? "").trim();

  const extractedFundraiserId = Number(
    row?.fundraiser_id ??
      parsedFundraiser?.id ??
      parsedFundraiser?.ID ??
      parsedFundraiser?.user_id ??
      fallbackFundraiserId
  );

  return {
    ...row,
    id: Number(row?.id ?? row?.withdrawal_request_id ?? 0),
    fundraiser: parsedFundraiser,
    fundraiser_id: Number.isFinite(extractedFundraiserId)
      ? extractedFundraiserId
      : fallbackFundraiserId,
    amount: Number(row?.amount ?? row?.withdrawal_amount ?? 0),
    method: methodLabel || null,
    status: String(row?.status ?? row?.request_status ?? "pending").trim(),
    note: row?.note ?? row?.admin_note ?? null,
    has_attachment: Boolean(row?.has_attachment),
    created_at: row?.created_at ?? row?.date_created ?? null,
    updated_at: row?.updated_at ?? null,
  };
}

async function proxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
  method: "GET" | "POST"
) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  const { path } = await context.params;
  const backendPath = (path || []).join("/");

  if (!backendPath || !ALLOWED.some((p) => p.test(backendPath))) {
    return NextResponse.json(
      { success: false, message: "Unsupported dashboard endpoint." },
      { status: 404 }
    );
  }

  const sp = req.nextUrl.searchParams;
  const bypassD1 = sp.get("bypass_d1") === "1";

  // =========================================================
  // ⚡ 1. D1 INTERCEPT: GET fundraiser/kyc (Scoped to userId)
  // =========================================================
  if (method === "GET" && backendPath === "fundraiser/kyc") {
    if (!bypassD1) {
      try {
        const { env } = await getCloudflareContext({ async: true });
        const db = (env as any)?.growfund_db;

        if (db) {
          const row = await db
            .prepare(`SELECT * FROM fundraiser_kyc WHERE user_id = ? LIMIT 1`)
            .bind(auth.userId)
            .first();

          if (row) {
            return NextResponse.json(
              { success: true, data: row },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }
        }
      } catch (err) {
        console.error("🔥 D1 dashboard fundraiser/kyc intercept error:", err);
      }
    }

    try {
      const sysToken = await getSystemToken(req.nextUrl.origin);
      const { response, data } = await growfundJson(
        `${apiBase}/fundraiser/kyc?page=1&per_page=200`,
        {
          method: "GET",
          headers: combinedHeaders(sysToken),
        },
        WP_TIMEOUT_MS
      );

      if (response.ok && Array.isArray((data as any)?.data)) {
        const match =
          (data as any).data.find(
            (r: any) => Number(r?.user_id) === Number(auth.userId)
          ) ?? {
            user_id: auth.userId,
            kyc_status: "pending",
            growfund_status: "pending",
          };
        return NextResponse.json(
          { success: true, data: match },
          { status: 200, headers: WP_FALLBACK_HEADERS }
        );
      }
    } catch (err) {
      console.error("🔥 WP fallback fundraiser/kyc error:", err);
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          user_id: auth.userId,
          kyc_status: "pending",
          growfund_status: "pending",
        },
      },
      { status: 200 }
    );
  }

  // =========================================================================
  // ⚡ 2. D1 INTERCEPT + WP FALLBACK: GET fundraiser/wallet/info (Primary Key)
  // =========================================================================
  if (method === "GET" && backendPath === "fundraiser/wallet/info") {
    const requestedFundraiserId = Number(
      sp.get("fundraiser_id") || auth.userId
    );
    if (requestedFundraiserId !== auth.userId) {
      return NextResponse.json(
        { success: false, message: "Forbidden." },
        { status: 403 }
      );
    }

    if (!bypassD1) {
      try {
        const { env } = await getCloudflareContext({ async: true });
        const db = (env as any)?.growfund_db;

        if (db) {
          const walletRow = await db
            .prepare(
              `SELECT
                 available_withdraw_amount,
                 net_balance,
                 pending_amount,
                 total_withdrawal_amount
               FROM fundraiser_wallets
               WHERE fundraiser_id = ?
               LIMIT 1`
            )
            .bind(auth.userId)
            .first();

          if (walletRow) {
            return NextResponse.json(
              {
                success: true,
                data: {
                  available_withdraw_amount: Number(
                    walletRow.available_withdraw_amount ?? 0
                  ),
                  net_balance: Number(walletRow.net_balance ?? 0),
                  pending_amount: Number(walletRow.pending_amount ?? 0),
                  total_withdrawal_amount: Number(
                    walletRow.total_withdrawal_amount ?? 0
                  ),
                },
              },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }
        }
      } catch (err) {
        console.error(
          "🔥 D1 fundraiser/wallet/info intercept failed, falling back to WP:",
          err
        );
      }
    }

    // WordPress Fallback: user token -> `/fundraiser/wallet/info`, system token -> `/wallet/info`
    try {
      const apiKey =
        process.env.GROWFUND_CLIENT_API_KEY ||
        process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
        "";

      let { response, data } = await growfundJson(
        `${apiBase}/fundraiser/wallet/info?fundraiser_id=${auth.userId}`,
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

      if (response.status === 401 || response.status === 403) {
        try {
          const sysToken = await getSystemToken(req.nextUrl.origin);
          ({ response, data } = await growfundJson(
            `${apiBase}/wallet/info?fundraiser_id=${auth.userId}`,
            { method: "GET", headers: combinedHeaders(sysToken) },
            WP_TIMEOUT_MS
          ));
        } catch {
          // Keep initial response if system token fails
        }
      }

      if (response.status === 404) {
        return NextResponse.json(
          {
            success: true,
            data: {
              available_withdraw_amount: 0,
              net_balance: 0,
              pending_amount: 0,
              total_withdrawal_amount: 0,
            },
          },
          { status: 200, headers: WP_FALLBACK_HEADERS }
        );
      }

      const safeStatus = response.status === 401 ? 403 : response.status;
      return NextResponse.json(data, {
        status: safeStatus,
        headers: WP_FALLBACK_HEADERS,
      });
    } catch (wpErr) {
      return NextResponse.json(
        {
          success: false,
          message:
            wpErr instanceof Error ? wpErr.message : "Unable to load wallet.",
        },
        { status: 500 }
      );
    }
  }

  // ================================================================================
  // ⚡ 3. D1 INTERCEPT + WP FALLBACK: GET fundraiser/withdrawal/requests/paginated
  // ================================================================================
  if (
    method === "GET" &&
    backendPath === "fundraiser/withdrawal/requests/paginated"
  ) {
    const requestedFundraiserId = Number(
      sp.get("fundraiser_id") || auth.userId
    );
    if (requestedFundraiserId !== auth.userId) {
      return NextResponse.json(
        { success: false, message: "Forbidden." },
        { status: 403 }
      );
    }

    const page = Math.max(1, Number(sp.get("page") || 1));
    const perPage = Math.min(500, Math.max(1, Number(sp.get("per_page") || 100)));
    const offset = (page - 1) * perPage;
    const startDate = sp.get("start_date")?.trim() || "";
    const endDate = sp.get("end_date")?.trim() || "";
    const statusFilter = sp.get("status")?.trim().toLowerCase() || "";

    if (!bypassD1) {
      try {
        const { env } = await getCloudflareContext({ async: true });
        const db = (env as any)?.growfund_db;

        if (db) {
          const pathId = "'" + JSON_ROOT + ".id'";
          const pathUpperId = "'" + JSON_ROOT + ".ID'";
          const pathUserId = "'" + JSON_ROOT + ".user_id'";

          const conds: string[] = [
            "(w.fundraiser_id = ? OR (w.fundraiser_id = 0 AND json_valid(w.fundraiser) AND CAST(COALESCE(" +
              "NULLIF(json_extract(w.fundraiser, " + pathId + "), ''), " +
              "NULLIF(json_extract(w.fundraiser, " + pathUpperId + "), ''), " +
              "NULLIF(json_extract(w.fundraiser, " + pathUserId + "), '')" +
              ") AS INTEGER) = ?))",
            "LOWER(TRIM(COALESCE(w.status, ''))) NOT IN ('trash', 'trashed')",
          ];
          const binds: any[] = [auth.userId, auth.userId];

          if (statusFilter && statusFilter !== "all") {
            conds.push("LOWER(TRIM(COALESCE(w.status, ''))) = ?");
            binds.push(statusFilter);
          }

          appendDateRange(conds, binds, "w.created_at", startDate, endDate);
          const whereSql = "WHERE " + conds.join(" AND ");

          const [probeRes, countRes, rowsRes] = await db.batch([
            db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
            db
              .prepare(
                `SELECT COUNT(*) AS total FROM withdrawal_requests w ${whereSql}`
              )
              .bind(...binds),
            db
              .prepare(
                `SELECT
                   w.id,
                   w.fundraiser,
                   w.fundraiser_id,
                   w.amount,
                   w.method,
                   w.status,
                   w.note,
                   w.has_attachment,
                   w.created_at,
                   w.updated_by,
                   w.updated_at
                 FROM withdrawal_requests w
                 ${whereSql}
                 ORDER BY w.created_at DESC, w.id DESC
                 LIMIT ? OFFSET ?`
              )
              .bind(...binds, perPage, offset),
          ]);

          if (probeRes?.results?.length) {
            const hydrated = (rowsRes?.results || []).map((row: any) =>
              hydrateWithdrawalRow(row, auth.userId)
            );
            const total = Math.max(
              hydrated.length,
              Number(countRes?.results?.[0]?.total || 0)
            );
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
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }
        }
      } catch (err) {
        console.error(
          "🔥 D1 fundraiser/withdrawal/requests/paginated failed, falling back to WP:",
          err
        );
      }
    }

    // WordPress Fallback
    try {
      const apiKey =
        process.env.GROWFUND_CLIENT_API_KEY ||
        process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
        "";

      const wpQuery = new URLSearchParams({
        fundraiser_id: String(auth.userId),
        page: String(page),
        per_page: String(Math.min(100, perPage)),
        orderby: sp.get("orderby") || "id",
        order: sp.get("order") || "desc",
      });
      if (startDate) wpQuery.set("start_date", startDate);
      if (endDate) wpQuery.set("end_date", endDate);
      if (statusFilter && statusFilter !== "all") {
        wpQuery.set("status", statusFilter);
      }

      let usedSystemFallback = false;
      let { response, data } = await growfundJson(
        `${apiBase}/fundraiser/withdrawal/requests/paginated?${wpQuery.toString()}`,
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

      if (response.status === 401 || response.status === 403) {
        try {
          const sysToken = await getSystemToken(req.nextUrl.origin);
          usedSystemFallback = true;
          ({ response, data } = await growfundJson(
            `${apiBase}/fundraiser/withdrawal/requests?${wpQuery.toString()}`,
            { method: "GET", headers: combinedHeaders(sysToken) },
            WP_TIMEOUT_MS
          ));
        } catch {
          // Keep initial response
        }
      }

      if (!response.ok) {
        const safeStatus = response.status === 401 ? 403 : response.status;
        return NextResponse.json(data, {
          status: safeStatus,
          headers: WP_FALLBACK_HEADERS,
        });
      }

      // Strictly lock rows to auth.userId
      const scopedRows = extractRows(data)
        .map((r: any) =>
          hydrateWithdrawalRow(r, usedSystemFallback ? 0 : auth.userId)
        )
        .filter((r: any) => r.fundraiser_id === auth.userId);

      const total = usedSystemFallback
        ? scopedRows.length
        : Number(
            (data as any)?.total ??
              (data as any)?.data?.total ??
              scopedRows.length
          );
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
          data: scopedRows,
          total,
          pagination: pageMeta,
          paginated: pageMeta,
        },
        { status: 200, headers: WP_FALLBACK_HEADERS }
      );
    } catch (wpErr) {
      return NextResponse.json(
        {
          success: false,
          message:
            wpErr instanceof Error
              ? wpErr.message
              : "Unable to load withdrawals.",
        },
        { status: 500 }
      );
    }
  }

  // =====================================================================
  // ⚡ 4. D1 INTERCEPT: GET fundraiser/:id/activities & donor/:id/activities
  // =====================================================================
  const activitiesMatch = backendPath.match(/^(fundraiser|donor)\/(\d+)\/activities$/);
  if (method === "GET" && activitiesMatch) {
    const kind = activitiesMatch[1] as "fundraiser" | "donor";
    const requestedId = Number(activitiesMatch[2]);

    if (requestedId !== auth.userId) {
      return NextResponse.json(
        { success: false, message: "Forbidden." },
        { status: 403 }
      );
    }

    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any)?.growfund_db;

      if (db) {
        const page = Math.max(1, Number(sp.get("page") || 1));
        const perPage = Math.min(100, Math.max(1, Number(sp.get("per_page") || 15)));
        const offset = (page - 1) * perPage;

        let whereSql = "";
        let bindings: any[] = [];

        if (kind === "donor") {
          whereSql = `
            WHERE a.user_id = ?
              AND LOWER(COALESCE(a.type, '')) IN ('donation-created', 'donation-completed', 'donation-cancelled', 'donation-failed')
          `;
          bindings = [auth.userId];
        } else {
          const fundraiserExpr = buildStrictFundraiserSql("fundraiser");
          const { results: owned } = await db
            .prepare(
              `SELECT id FROM campaigns WHERE LOWER(COALESCE(status, '')) NOT IN ('trash', 'trashed') AND ${fundraiserExpr}`
            )
            .bind(auth.userId, auth.userId)
            .all();

          const cids = (owned || []).map((c: any) => Number(c.id)).filter(Boolean);
          if (cids.length === 0) {
            return NextResponse.json(
              {
                success: true,
                data: [],
                total: 0,
                pagination: { page, per_page: perPage, total: 0, total_pages: 1 },
              },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }

          whereSql = `WHERE a.campaign_id IN (${cids.map(() => "?").join(",")})`;
          bindings = [...cids];
        }

        const [countRes, rowsRes] = await db.batch([
          db
            .prepare(`SELECT COUNT(*) as total FROM activities a ${whereSql}`)
            .bind(...bindings),
          db
            .prepare(
              `SELECT a.*, c.title AS campaign_title
               FROM activities a
               LEFT JOIN campaigns c ON a.campaign_id = c.id
               ${whereSql}
               ORDER BY datetime(a.created_at) DESC, a.id DESC
               LIMIT ? OFFSET ?`
            )
            .bind(...bindings, perPage, offset),
        ]);

        const total = Number(countRes?.results?.[0]?.total || 0);
        const hydrated = (rowsRes?.results || []).map((row: any) => ({
          ...row,
          data: safeParse(row.data),
          meta: safeParse(row.meta),
        }));

        return NextResponse.json(
          {
            success: true,
            data: hydrated,
            total,
            pagination: {
              page,
              per_page: perPage,
              total,
              total_pages: Math.max(1, Math.ceil(total / perPage)),
            },
          },
          { status: 200, headers: D1_EDGE_HEADERS }
        );
      }
    } catch (err) {
      console.error("🔥 D1 dashboard activities intercept error:", err);
    }
  }

  // ===========================================================================
  // ⚡ 5. D1 INTERCEPT + WP FALLBACK: Personal "My Donations" (Donor + Fundraiser)
  // ===========================================================================
  const donorDonationsMatch = backendPath.match(/^donor\/(\d+)\/donations$/);
  if (method === "GET" && (backendPath === "donations/paginated" || donorDonationsMatch)) {
    if (donorDonationsMatch && Number(donorDonationsMatch[1]) !== auth.userId) {
      return NextResponse.json(
        { success: false, message: "Forbidden." },
        { status: 403 }
      );
    }

    const requestedCampaignId = Number(sp.get("campaign_id") || 0);
    const scopeParam = sp.get("scope")?.trim().toLowerCase() || "";
    const isCampaignOnlyLookup =
      !donorDonationsMatch &&
      scopeParam !== "my-giving" &&
      requestedCampaignId > 0 &&
      !sp.has("user_id") &&
      !sp.has("donor_id");

    if (!isCampaignOnlyLookup) {
      const page = Math.max(1, Number(sp.get("page") || 1));
      const perPage = Math.min(1000, Math.max(1, Number(sp.get("per_page") || 200)));
      const offset = (page - 1) * perPage;
      const sessionEmails = collectUserEmails(auth.user);

      // 5A. Single-Batch D1 Fast Path (Combines Donor ID + JSON ID + Users/Donors/Fundraisers/Session Emails)
      if (!bypassD1) {
        try {
          const { env } = await getCloudflareContext({ async: true });
          const db = (env as any)?.growfund_db;

          if (db) {
            const pathId = "'" + JSON_ROOT + ".id'";
            const pathUpperId = "'" + JSON_ROOT + ".ID'";
            const pathUserId = "'" + JSON_ROOT + ".user_id'";
            const pathEmail = "'" + JSON_ROOT + ".email'";
            const pathUserEmail = "'" + JSON_ROOT + ".user_email'";

            const jsonEmailExpr =
              "LOWER(TRIM(COALESCE(CASE WHEN json_valid(d.donor) THEN COALESCE(" +
              "NULLIF(json_extract(d.donor, " + pathEmail + "), ''), " +
              "NULLIF(json_extract(d.donor, " + pathUserEmail + "), '')" +
              ") ELSE NULL END, '')))";

            const orParts: string[] = [
              "d.donor_id = ?",
              "(json_valid(d.donor) AND CAST(COALESCE(" +
                "NULLIF(json_extract(d.donor, " + pathId + "), ''), " +
                "NULLIF(json_extract(d.donor, " + pathUpperId + "), ''), " +
                "NULLIF(json_extract(d.donor, " + pathUserId + "), '')" +
                ") AS INTEGER) = ?)",
              "(" +
                jsonEmailExpr +
                " != '' AND " +
                jsonEmailExpr +
                " IN (" +
                "SELECT LOWER(TRIM(email)) FROM users WHERE id = ? AND COALESCE(TRIM(email), '') != '' " +
                "UNION " +
                "SELECT LOWER(TRIM(email)) FROM donors WHERE id = ? AND COALESCE(TRIM(email), '') != '' " +
                "UNION " +
                "SELECT LOWER(TRIM(email)) FROM fundraisers WHERE id = ? AND COALESCE(TRIM(email), '') != ''" +
                "))",
            ];

            const bindings: any[] = [
              auth.userId,
              auth.userId,
              auth.userId,
              auth.userId,
              auth.userId,
            ];

            const emailArr = Array.from(sessionEmails);
            if (emailArr.length > 0) {
              orParts.push(
                jsonEmailExpr + " IN (" + emailArr.map(() => "?").join(",") + ")"
              );
              bindings.push(...emailArr);
            }

            const whereConds: string[] = [
              "LOWER(TRIM(COALESCE(d.status, ''))) NOT IN ('trash', 'trashed')",
              "(" + orParts.join(" OR ") + ")",
            ];

            if (requestedCampaignId > 0) {
              whereConds.push("d.campaign_id = ?");
              bindings.push(requestedCampaignId);
            }

            const whereSql = "WHERE " + whereConds.join(" AND ");

            const [probeRes, countRes, rowsRes] = await db.batch([
              db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
              db
                .prepare("SELECT COUNT(*) AS total FROM donations d " + whereSql)
                .bind(...bindings),
              db
                .prepare(
                  "SELECT " +
                    "d.*, " +
                    "c.title AS joined_campaign_title, " +
                    "c.slug AS joined_campaign_slug, " +
                    "c.status AS joined_campaign_status, " +
                    "c.images AS joined_campaign_images, " +
                    "c.fundraiser AS joined_campaign_fundraiser, " +
                    "c.author AS joined_campaign_author " +
                    "FROM donations d " +
                    "LEFT JOIN campaigns c ON d.campaign_id = c.id " +
                    whereSql +
                    " ORDER BY d.created_at DESC, d.id DESC LIMIT ? OFFSET ?"
                )
                .bind(...bindings, perPage, offset),
            ]);

            if (probeRes?.results?.length) {
              const seenIds = new Set<string>();
              const hydrated: any[] = [];

              for (const row of rowsRes?.results || []) {
                const item = hydratePersonalDonationRow(row);
                const key = String(item.id ?? item.uid ?? hydrated.length);
                if (seenIds.has(key)) continue;
                seenIds.add(key);
                hydrated.push(item);
              }

              const total = Math.max(
                hydrated.length,
                Number(countRes?.results?.[0]?.total || 0)
              );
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
                { status: 200, headers: D1_EDGE_HEADERS }
              );
            }
          }
        } catch (d1Err) {
          console.error(
            "🔥 D1 MyGivingDonations intercept failed, falling back to WP:",
            d1Err
          );
        }
      }

      // 5B. Automatic WordPress API Fallback (Combines User ID + Email & Rejects Stranger Campaign Donations)
      try {
        let wpHeaders: Record<string, string> | null = null;
        try {
          const sysToken = await getSystemToken(req.nextUrl.origin);
          wpHeaders = combinedHeaders(sysToken);
        } catch {
          const apiKey =
            process.env.GROWFUND_CLIENT_API_KEY ||
            process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
            "";
          wpHeaders = {
            Accept: "application/json",
            Authorization: auth.authorization,
            ...(apiKey ? { "X-API-Key": apiKey } : {}),
          };
        }

        if (sessionEmails.size === 0) {
          const meRes = await growfundJson(
            `${apiBase}/auth/me`,
            {
              method: "GET",
              headers: {
                Accept: "application/json",
                Authorization: auth.authorization,
              },
            },
            4_000
          );
          if (meRes.response.ok) {
            for (const em of collectUserEmails(meRes.data)) {
              sessionEmails.add(em);
            }
          }
        }

        const candidateUrls: string[] = [
          `${apiBase}/donations/paginated?page=1&per_page=100&user_id=${auth.userId}&orderby=id&order=desc`,
          `${apiBase}/donor/${auth.userId}/donations?page=1&per_page=100`,
        ];

        for (const em of sessionEmails) {
          candidateUrls.push(
            `${apiBase}/donations/paginated?page=1&per_page=100&search=${encodeURIComponent(
              em
            )}&orderby=id&order=desc`
          );
        }

        const wpResponses = await Promise.allSettled(
          candidateUrls.map((url) =>
            growfundJson(url, { method: "GET", headers: wpHeaders! }, WP_TIMEOUT_MS)
          )
        );

        const mergedRaw: any[] = [];
        for (const resItem of wpResponses) {
          if (resItem.status === "fulfilled" && resItem.value.response.ok) {
            mergedRaw.push(...extractRows(resItem.value.data));
          }
        }

        if (mergedRaw.length === 0) {
          const fallbackUserDon = await growfundJson(
            `${apiBase}/donations?page=1&per_page=100&orderby=id&order=desc`,
            {
              method: "GET",
              headers: {
                Accept: "application/json",
                Authorization: auth.authorization,
              },
            },
            WP_TIMEOUT_MS
          );
          if (fallbackUserDon.response.ok) {
            mergedRaw.push(...extractRows(fallbackUserDon.data));
          }
        }

        const seenIds = new Set<string>();
        const wpPersonalRows: any[] = [];

        for (let i = 0; i < mergedRaw.length; i += 1) {
          const rawRow = mergedRaw[i];
          if (!isDonationMadeByUser(rawRow, auth.userId, sessionEmails)) {
            continue;
          }
          if (
            requestedCampaignId > 0 &&
            Number(rawRow?.campaign_id ?? rawRow?.campaign?.id ?? 0) !==
              requestedCampaignId
          ) {
            continue;
          }

          const hydrated = hydratePersonalDonationRow(rawRow);
          const key = String(hydrated.id ?? hydrated.uid ?? i);
          if (seenIds.has(key)) continue;
          seenIds.add(key);
          wpPersonalRows.push(hydrated);
        }

        wpPersonalRows.sort(
          (a, b) =>
            new Date(String(b.created_at || 0)).getTime() -
              new Date(String(a.created_at || 0)).getTime() ||
            Number(b.id || 0) - Number(a.id || 0)
        );

        const total = wpPersonalRows.length;
        const paged = wpPersonalRows.slice(offset, offset + perPage);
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
            data: paged,
            total,
            pagination: pageMeta,
            paginated: pageMeta,
          },
          { status: 200, headers: WP_FALLBACK_HEADERS }
        );
      } catch (wpErr) {
        console.error("🔥 WP fallback MyGivingDonations error:", wpErr);
      }
    }
  }

  if (method === "POST" && backendPath === "fundraiser/update-payout-method") {
    try {
      const rawBody = (await req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const wpOrigin = new URL(apiBase).origin;
      const sysToken = await getSystemToken(req.nextUrl.origin);

      const { response, data } = await growfundJson(
        `${wpOrigin}/wp-json/growfund-currency-manager/v1/fundraiser/update-payout-method?fundraiser_id=${auth.userId}`,
        {
          method: "POST",
          headers: {
            ...combinedHeaders(sysToken),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            fundraiser_id: auth.userId,
            type: String(rawBody.type || "others"),
            information: String(rawBody.information || ""),
          }),
        },
        WP_TIMEOUT_MS
      );

      return NextResponse.json(data, {
        status: response.status === 401 ? 403 : response.status,
      });
    } catch (err) {
      return NextResponse.json(
        {
          success: false,
          message:
            err instanceof Error
              ? err.message
              : "Failed to update payout method.",
        },
        { status: 500 }
      );
    }
  }

  // =========================================================
  // 6. PROXY TO WORDPRESS (With X-API-Key + 401 Session Guard)
  // =========================================================
  const target = new URL(`${apiBase}/${backendPath}`);
  sp.forEach((value, key) => {
    if (key === "scope" || key === "bypass_d1") return;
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
  if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  let body: string | undefined;
  if (method === "POST") {
    body = await req.text();
    if (body) {
      headers["Content-Type"] = req.headers.get("content-type") || "application/json";
    }
  }

  try {
    const { response, data } = await growfundJson(target.toString(), {
      method,
      headers,
      body: body || undefined,
    });

    const safeStatus = response.status === 401 ? 403 : response.status;
    return NextResponse.json(data, { status: safeStatus });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Dashboard request failed.",
      },
      { status: 500 }
    );
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return proxy(req, context, "GET");
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return proxy(req, context, "POST");
}