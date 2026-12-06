import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import {
  apiBase,
  bearer,
  combinedHeaders,
  getSystemToken,
  growfundJson,
  requireUser,
} from "../dashboard/campaigns/_server";
import {
  extractRows,
  isListedAsFundraiser,
  ownedCampaigns,
} from "../dashboard/_owned";
import { getD1Campaigns } from "@/lib/server/campaigns-d1";

const WP_TIMEOUT_MS = 8_000;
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

interface CampaignDonationAgg {
  count: number;
  netMicro5: number;
  contributors: Set<string>;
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
  if (firstChar !== "{" && firstChar !== "[" && firstChar !== '"') return val;
  try {
    return JSON.parse(trimmed);
  } catch {
    return val;
  }
}

function isTruthyFlag(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === "string") {
    const lower = val.trim().toLowerCase();
    return lower === "1" || lower === "true" || lower === "yes";
  }
  return false;
}

function effectiveCampaignStatus(c: any): string {
  const primary = String(c?.status ?? "").trim().toLowerCase() || "unknown";
  if (primary === "trash" || primary === "trashed") return "trashed";
  if (
    ["pending", "review", "submitted", "awaiting_review", "inactive"].includes(
      primary
    )
  ) {
    return "pending";
  }
  if (["declined", "denied", "rejected"].includes(primary)) return "declined";
  if (["cancelled", "canceled"].includes(primary)) return "cancelled";
  if (primary === "draft") return "draft";

  const secondary = String(c?.secondary_status ?? "").trim().toLowerCase();
  if (isTruthyFlag(c?.is_ended) || primary === "ended" || secondary === "ended") {
    return "ended";
  }
  if (
    isTruthyFlag(c?.is_paused) ||
    primary === "paused" ||
    secondary === "paused"
  ) {
    return "paused";
  }
  if (
    isTruthyFlag(c?.is_hidden) ||
    primary === "hidden" ||
    secondary === "hidden"
  ) {
    return "hidden";
  }
  if (primary === "completed" || primary === "complete") return "completed";
  if (primary === "funded") return "funded";

  const goal = Number(c?.goal_amount ?? c?.goal ?? 0);
  const netRaised = Number(c?.net_raised ?? 0);
  const grossRaised = Number(c?.fund_raised ?? c?.raised_amount ?? 0);
  if (goal > 0 && (netRaised >= goal || grossRaised >= goal)) return "funded";
  return primary;
}

function matchesCampaignFilters(
  c: any,
  wantedStatus: string,
  searchQuery: string
): boolean {
  const eff = effectiveCampaignStatus(c);

  if (wantedStatus && wantedStatus !== "all") {
    if (wantedStatus === "trash" || wantedStatus === "trashed") {
      if (eff !== "trashed") return false;
    } else if (eff !== wantedStatus) {
      return false;
    }
  } else if (eff === "trashed") {
    return false;
  }

  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    const hay = [
      String(c?.id ?? ""),
      String(c?.title ?? ""),
      String(c?.slug ?? ""),
    ]
      .join(" ")
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }

  return true;
}

function isCompletedDonationRow(row: any): boolean {
  const st = String(row?.status ?? row?.donation_status ?? "")
    .trim()
    .toLowerCase();
  const pay = String(row?.payment_status ?? row?.order_status ?? "")
    .trim()
    .toLowerCase();

  // Reject immediately if either status or payment_status is pending/failed/cancelled/refunded/trashed
  if (st && NON_COMPLETED_PAYMENT_STATUSES.has(st)) return false;
  if (pay && NON_COMPLETED_PAYMENT_STATUSES.has(pay)) return false;

  if (st && COMPLETED_STATUSES.has(st)) return true;
  if (pay && COMPLETED_STATUSES.has(pay)) return true;
  return false;
}

function isAnonymousFlag(row: any): boolean {
  const v = row?.is_anonymous ?? row?.anonymous;
  return (
    v === true ||
    v === 1 ||
    String(v ?? "").trim().toLowerCase() === "true" ||
    String(v ?? "").trim() === "1"
  );
}

function aggregateCompletedDonationsByCampaign(rawDonations: any[]): {
  byCampaign: Map<number, CampaignDonationAgg>;
  uniqueContributorsTotal: number;
} {
  const emailToId = new Map<string, number>();

  for (let i = 0; i < rawDonations.length; i += 1) {
    const d = rawDonations[i];
    if (!isCompletedDonationRow(d) || isAnonymousFlag(d)) continue;
    const parsedDonor = safeParse(d?.donor) ?? safeParse(d?.user) ?? {};
    const dId = Number(
      parsedDonor?.id ??
        parsedDonor?.ID ??
        parsedDonor?.user_id ??
        d?.donor_id ??
        d?.user_id ??
        0
    );
    const dEmail = String(
      parsedDonor?.email ?? parsedDonor?.user_email ?? d?.email ?? ""
    )
      .trim()
      .toLowerCase();
    if (dId > 0 && dEmail && !emailToId.has(dEmail)) {
      emailToId.set(dEmail, dId);
    }
  }

  const byCampaign = new Map<number, CampaignDonationAgg>();
  const globalContributors = new Set<string>();
  const seenDonationKeys = new Set<string>();

  for (let i = 0; i < rawDonations.length; i += 1) {
    const d = rawDonations[i];
    if (!isCompletedDonationRow(d)) continue;

    const parsedCamp = safeParse(d?.campaign);
    const cid = Number(d?.campaign_id ?? parsedCamp?.id ?? d?.fund_id ?? 0);
    if (!Number.isSafeInteger(cid) || cid <= 0) continue;

    const dIdNum = Number(d?.id ?? d?.donation_id ?? 0);
    const dedupeKey =
      dIdNum > 0
        ? "id:" + String(dIdNum)
        : "uid:" + String(d?.uid ?? d?.transaction_id ?? i);
    if (seenDonationKeys.has(dedupeKey)) continue;
    seenDonationKeys.add(dedupeKey);

    // Strictly checkout-recorded `amount`, `gateway_fee`, and `platform_fee` (zero synthetic fees)
    const amtMicro5 = toAmountMicro5(
      d?.amount ?? d?.donation_amount ?? d?.total ?? d?.gross_amount ?? 0
    );
    const feesMicro5 =
      toFeeMicro5(d?.gateway_fee) + toFeeMicro5(d?.platform_fee);
    const netMicro5 = Math.max(0, amtMicro5 - feesMicro5);

    let donorKey: string;
    if (isAnonymousFlag(d)) {
      donorKey = "anon:" + dedupeKey;
    } else {
      const parsedDonor = safeParse(d?.donor) ?? safeParse(d?.user) ?? {};
      const directId = Number(
        parsedDonor?.id ??
          parsedDonor?.ID ??
          parsedDonor?.user_id ??
          d?.donor_id ??
          d?.user_id ??
          0
      );
      const email = String(
        parsedDonor?.email ?? parsedDonor?.user_email ?? d?.email ?? ""
      )
        .trim()
        .toLowerCase();
      const resolvedId =
        directId > 0 ? directId : email ? emailToId.get(email) ?? 0 : 0;

      donorKey =
        resolvedId > 0
          ? "id:" + String(resolvedId)
          : email
            ? "email:" + email
            : "guest:" + dedupeKey;
    }

    let cur = byCampaign.get(cid);
    if (!cur) {
      cur = { count: 0, netMicro5: 0, contributors: new Set<string>() };
      byCampaign.set(cid, cur);
    }
    cur.count += 1;
    cur.netMicro5 += netMicro5;
    cur.contributors.add(donorKey);
    globalContributors.add(donorKey);
  }

  return {
    byCampaign,
    uniqueContributorsTotal: globalContributors.size,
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

export async function GET(req: NextRequest) {
  // =========================================================================
  // 0. PUBLIC FRONTEND (No User Token -> D1 First, WP System Token Fallback)
  // =========================================================================
  if (!bearer(req)) {
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") || 1));
    const perPage = Math.min(100, Math.max(1, Number(sp.get("per_page") || 15)));
    const search = sp.get("search")?.trim() || undefined;
    const categorySlug = sp.get("category_slug")?.trim() || undefined;
    const status = sp.get("status")?.trim() || undefined;
    const orderby = sp.get("orderby")?.trim() || undefined;
    const rawOrder = sp.get("order")?.trim().toLowerCase();
    const order: "asc" | "desc" | undefined =
      rawOrder === "asc" || rawOrder === "desc" ? rawOrder : undefined;
    const rawFeatured = sp.get("is_featured")?.trim().toLowerCase();
    const isFeatured =
      rawFeatured === "true" || rawFeatured === "1"
        ? true
        : rawFeatured === "false" || rawFeatured === "0"
          ? false
          : undefined;

    // 0A. D1 Edge First
    try {
      const d1Result = await getD1Campaigns({
        page,
        per_page: perPage,
        search,
        category_slug: categorySlug,
        status,
        is_featured: isFeatured,
        orderby,
        order,
      });

      if (d1Result && Array.isArray(d1Result.data) && d1Result.data.length > 0) {
        return NextResponse.json(d1Result, {
          status: 200,
          headers: {
            "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=60",
            "X-Hiilbox-Source": "D1-Edge",
          },
        });
      }
    } catch (err) {
      console.error("PUBLIC D1 CAMPAIGNS FAILED, FALLING BACK TO WP:", err);
    }

    // 0B. WordPress Fallback using System Token (no user required)
    try {
      const wpQuery = new URLSearchParams();
      sp.forEach((value, key) => {
        if (value !== "") wpQuery.set(key, value);
      });
      if (!wpQuery.has("page")) wpQuery.set("page", String(page));
      if (!wpQuery.has("per_page")) wpQuery.set("per_page", String(perPage));

      let systemToken = await getSystemToken(req.nextUrl.origin);
      let { response, data } = await growfundJson(
        `${apiBase}/campaigns?${wpQuery.toString()}`,
        {
          method: "GET",
          headers: combinedHeaders(systemToken),
        },
        WP_TIMEOUT_MS
      );

      if (response.status === 401 || response.status === 403) {
        systemToken = await getSystemToken(req.nextUrl.origin, {
          forceRefresh: true,
        });
        ({ response, data } = await growfundJson(
          `${apiBase}/campaigns?${wpQuery.toString()}`,
          {
            method: "GET",
            headers: combinedHeaders(systemToken),
          },
          WP_TIMEOUT_MS
        ));
      }

      return NextResponse.json(data, {
        status: response.status,
        headers: {
          "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=60",
          "X-Hiilbox-Source": "WP-SystemToken",
        },
      });
    } catch (error) {
      return NextResponse.json(
        {
          success: false,
          message:
            error instanceof Error ? error.message : "Failed to load campaigns.",
        },
        { status: 500 }
      );
    }
  }
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  const requestedStatus =
    req.nextUrl.searchParams.get("status")?.trim().toLowerCase() || "all";
  const search = req.nextUrl.searchParams.get("search")?.trim() || "";
  const isTrashQuery =
    requestedStatus === "trash" || requestedStatus === "trashed";

  try {
    // =========================================================================
    // 1. D1 EDGE INTERCEPT (Single `db.batch()` — strictly `campaigns.fundraiser`)
    // =========================================================================
    const db = await getD1Database();
    if (db) {
      try {
        const pathId = "'" + JSON_ROOT + ".id'";
        const pathUpperId = "'" + JSON_ROOT + ".ID'";
        const pathUserId = "'" + JSON_ROOT + ".user_id'";
        const pathFundraiserId = "'" + JSON_ROOT + ".fundraiser_id'";

        const fundraiserMatch =
          "(" +
          "(json_valid(c.fundraiser) AND CAST(COALESCE(" +
          "NULLIF(json_extract(c.fundraiser, " +
          pathId +
          "), ''), " +
          "NULLIF(json_extract(c.fundraiser, " +
          pathUpperId +
          "), ''), " +
          "NULLIF(json_extract(c.fundraiser, " +
          pathUserId +
          "), ''), " +
          "NULLIF(json_extract(c.fundraiser, " +
          pathFundraiserId +
          "), '')" +
          ") AS INTEGER) = ?) " +
          "OR (" +
          "COALESCE(TRIM(CAST(c.fundraiser AS TEXT)), '') != '' " +
          "AND LOWER(TRIM(CAST(c.fundraiser AS TEXT))) != 'null' " +
          "AND SUBSTR(LTRIM(CAST(c.fundraiser AS TEXT)), 1, 1) NOT IN ('{', '[') " +
          "AND CAST(c.fundraiser AS INTEGER) = ?" +
          ")" +
          ")";

        const [campRes, donRes, probeRes] = await db.batch([
          db
            .prepare(
              "SELECT c.* FROM campaigns c WHERE " +
                fundraiserMatch +
                " ORDER BY c.id DESC"
            )
            .bind(auth.userId, auth.userId),
          db
            .prepare(
              "SELECT " +
                "d.id, d.uid, d.campaign_id, d.donor_id, d.donor, d.is_anonymous, " +
                "d.amount, d.gateway_fee, d.platform_fee, d.status, d.payment_status " +
                "FROM donations d " +
                "INNER JOIN campaigns c ON d.campaign_id = c.id " +
                "WHERE " +
                fundraiserMatch +
                " AND LOWER(TRIM(COALESCE(d.status, ''))) NOT IN ('trash', 'trashed')"
            )
            .bind(auth.userId, auth.userId),
          db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
        ]);

        if (probeRes?.results?.length) {
          const { byCampaign, uniqueContributorsTotal } =
            aggregateCompletedDonationsByCampaign(donRes?.results || []);

          const hydrated = (campRes?.results || [])
            .map((row: any) => {
              const cid = Number(row.id);
              const agg = byCampaign.get(cid);
              const netMicro5 = agg ? agg.netMicro5 : 0;
              const count = agg ? agg.count : 0;
              const contributorsCount = agg ? agg.contributors.size : 0;

              return {
                ...row,
                id: cid,
                images: safeParse(row.images) ?? [],
                author: safeParse(row.author),
                fundraiser: safeParse(row.fundraiser),
                tags: safeParse(row.tags) ?? [],
                collaborators: safeParse(row.collaborators) ?? [],
                created_at:
                  row.created_at ??
                  row.date_created ??
                  row.start_date ??
                  null,
                is_featured: Boolean(row.is_featured),
                has_goal: Boolean(row.has_goal),
                is_paused: Boolean(row.is_paused),
                is_hidden: Boolean(row.is_hidden),
                is_launched: Boolean(row.is_launched),
                is_ended: Boolean(row.is_ended),
                paid_donations_count: count,
                number_of_contributions: count,
                number_of_contributors: contributorsCount,
                net_raised: micro5ToExactNumber(netMicro5),
                net_raised_exact: micro5ToFixed5String(netMicro5),
              };
            })
            .filter(
              (c: any) =>
                (isTrashQuery
                  ? isListedAsFundraiser(
                      { ...c, status: "published" },
                      auth.userId
                    )
                  : isListedAsFundraiser(c, auth.userId)) &&
                matchesCampaignFilters(c, requestedStatus, search)
            );

          const totalDonations = hydrated.reduce(
            (sum: number, c: any) => sum + Number(c.paid_donations_count ?? 0),
            0
          );

          return NextResponse.json(
            {
              success: true,
              data: hydrated,
              total: hydrated.length,
              total_donations: totalDonations,
              unique_contributors: uniqueContributorsTotal,
              user_id: auth.userId,
            },
            { status: 200, headers: D1_EDGE_HEADERS }
          );
        }
      } catch (d1Err) {
        console.error(
          "D1 DASHBOARD CAMPAIGNS FAILED, FALLING BACK TO WP:",
          d1Err
        );
      }
    }

    // =========================================================================
    // 2. WORDPRESS API FALLBACK (Strictly `isListedAsFundraiser` + exact net)
    // =========================================================================
    if (isTrashQuery) {
      const systemToken = await getSystemToken(req.nextUrl.origin);
      const trashMap = new Map<number, any>();

      for (const trashStatus of ["trash", "trashed"]) {
        const qs = new URLSearchParams({
          page: "1",
          per_page: "100",
          status: trashStatus,
        });
        if (search) qs.set("search", search);

        const { response, data } = await growfundJson(
          `${apiBase}/campaigns?${qs.toString()}`,
          { method: "GET", headers: combinedHeaders(systemToken) },
          WP_TIMEOUT_MS
        );

        if (response.ok) {
          const rows = extractRows(data);
          for (let i = 0; i < rows.length; i += 1) {
            const c = rows[i];
            if (
              isListedAsFundraiser({ ...c, status: "published" }, auth.userId)
            ) {
              const cid = Number(c.id);
              if (cid > 0 && !trashMap.has(cid)) {
                trashMap.set(cid, {
                  ...c,
                  id: cid,
                  created_at:
                    c.created_at ?? c.date_created ?? c.start_date ?? null,
                  paid_donations_count: 0,
                  net_raised: 0,
                  net_raised_exact: "0.00000",
                });
              }
            }
          }
        }
      }

      const trashList = Array.from(trashMap.values())
        .filter((c) => matchesCampaignFilters(c, "trash", search))
        .sort((a, b) => Number(b.id) - Number(a.id));

      return NextResponse.json(
        {
          success: true,
          data: trashList,
          total: trashList.length,
          unique_contributors: 0,
          user_id: auth.userId,
        },
        {
          headers: {
            "Cache-Control": "private, no-store",
            "X-Hiilbox-Source": "WP-Fallback",
          },
        }
      );
    }

    const wpOwned = await ownedCampaigns(req, auth.userId);
    const strictWpOwned = (Array.isArray(wpOwned) ? wpOwned : []).filter(
      (c: any) => isListedAsFundraiser(c, auth.userId)
    );

    const ownedIds = new Set<number>(
      strictWpOwned
        .map((c: any) => Number(c.id))
        .filter((id: number) => id > 0)
    );

    const wpDonations: any[] = [];
    if (ownedIds.size > 0) {
      for (let wpPage = 1; wpPage <= 25; wpPage += 1) {
        const q = new URLSearchParams({
          page: String(wpPage),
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
              Authorization: auth.authorization,
            },
          },
          WP_TIMEOUT_MS
        );

        if (!response.ok) break;
        const batch = extractRows(data);
        wpDonations.push(...batch);
        if (batch.length < 100) break;
      }
    }

    const scopedWpDonations = wpDonations.filter((d: any) => {
      const cid = Number(d?.campaign_id ?? d?.campaign?.id ?? 0);
      return cid > 0 && ownedIds.has(cid);
    });

    const { byCampaign, uniqueContributorsTotal } =
      aggregateCompletedDonationsByCampaign(scopedWpDonations);

    const hydratedWp = strictWpOwned
      .map((c: any) => {
        const cid = Number(c.id);
        const agg = byCampaign.get(cid);
        const netMicro5 = agg ? agg.netMicro5 : 0;
        const count = agg ? agg.count : 0;
        const contributorsCount = agg ? agg.contributors.size : 0;

        return {
          ...c,
          id: cid,
          created_at: c.created_at ?? c.date_created ?? c.start_date ?? null,
          paid_donations_count: count,
          number_of_contributions: count,
          number_of_contributors: contributorsCount,
          net_raised: micro5ToExactNumber(netMicro5),
          net_raised_exact: micro5ToFixed5String(netMicro5),
        };
      })
      .filter((c: any) => matchesCampaignFilters(c, requestedStatus, search));

    const totalDonations = hydratedWp.reduce(
      (sum: number, c: any) => sum + Number(c.paid_donations_count ?? 0),
      0
    );

    return NextResponse.json(
      {
        success: true,
        data: hydratedWp,
        total: hydratedWp.length,
        total_donations: totalDonations,
        unique_contributors: uniqueContributorsTotal,
        user_id: auth.userId,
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
          error instanceof Error ? error.message : "Unable to load campaigns.",
      },
      { status: 500 }
    );
  }
}