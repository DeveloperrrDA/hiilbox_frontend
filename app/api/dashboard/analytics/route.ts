import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { apiBase, growfundJson, requireUser } from "../campaigns/_server";
import {
  extractRows,
  isAdminUser,
  isListedAsFundraiser,
  ownedCampaigns,
} from "../_owned";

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

function isCompletedDonation(row: any): boolean {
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
    return false;
  }
  if (payStatus && NON_COMPLETED_PAYMENT_STATUSES.has(payStatus)) {
    return false;
  }
  if (rawStatus && COMPLETED_STATUSES.has(rawStatus)) return true;
  if (payStatus && COMPLETED_STATUSES.has(payStatus)) return true;
  return false;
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

async function getD1Database(): Promise<any> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return (env as Record<string, any> | undefined)?.growfund_db ?? null;
  } catch {
    return null;
  }
}

function buildOverviewBundle(rawCampaigns: any[], rawDonations: any[]) {
  const campaignStats = new Map<
    number,
    { count: number; netMicro5: number; grossMicro5: number }
  >();
  const seenDonationKeys = new Set<string>();
  const leanDonations: any[] = [];

  for (let i = 0; i < rawDonations.length; i += 1) {
    const d = rawDonations[i];
    if (!isCompletedDonation(d)) continue;

    const cid = campaignIdOf(d);
    if (cid <= 0) continue;

    const dId = Number(d?.id ?? d?.donation_id ?? 0);
    const dedupeKey =
      dId > 0
        ? "id:" + String(dId)
        : "uid:" + String(d?.uid ?? d?.transaction_id ?? i);
    if (seenDonationKeys.has(dedupeKey)) continue;
    seenDonationKeys.add(dedupeKey);

    // Strictly checkout-recorded `amount`, `gateway_fee`, and `platform_fee` (zero synthetic fees)
    const amountMicro5 = toAmountMicro5(
      firstVal(
        d,
        "amount",
        "donation_amount",
        "total",
        "gross_amount",
        "order_total"
      )
    );
    const gatewayFeeMicro5 = toFeeMicro5(d?.gateway_fee);
    const platformFeeMicro5 = toFeeMicro5(d?.platform_fee);
    const processingFeesMicro5 = gatewayFeeMicro5 + platformFeeMicro5;
    const netMicro5 = Math.max(0, amountMicro5 - processingFeesMicro5);

    const agg = campaignStats.get(cid) || {
      count: 0,
      netMicro5: 0,
      grossMicro5: 0,
    };
    agg.count += 1;
    agg.netMicro5 += netMicro5;
    agg.grossMicro5 += amountMicro5;
    campaignStats.set(cid, agg);

    leanDonations.push({
      id: dId > 0 ? dId : String(d?.uid ?? i + 1),
      campaign_id: cid,
      amount: micro5ToExactNumber(amountMicro5),
      gateway_fee: d?.gateway_fee ?? 0,
      platform_fee: d?.platform_fee ?? 0,
      net_amount: micro5ToExactNumber(netMicro5),
      net_amount_exact: micro5ToFixed5String(netMicro5),
      status: "completed",
      created_at: dateRawOf(d),
    });
  }

  const hydratedCampaigns = rawCampaigns.map((c: any) => {
    const cid = Number(c?.id ?? 0);
    const agg = campaignStats.get(cid);
    const netMicro5 = agg ? agg.netMicro5 : 0;
    const count = agg ? agg.count : 0;
    const parsedImages = safeParse(c?.images);

    return {
      id: cid,
      title: String(c?.title || "Campaign #" + String(cid)),
      slug: String(c?.slug || ""),
      status: String(c?.status || "unknown"),
      secondary_status: c?.secondary_status ? String(c.secondary_status) : null,
      currency: String(c?.currency ?? c?.currency_code ?? "USD").toUpperCase(),
      has_goal:
        c?.has_goal === undefined || c?.has_goal === null
          ? Number(c?.goal_amount ?? c?.goal ?? 0) > 0
          : Boolean(
              c.has_goal === true ||
                c.has_goal === 1 ||
                String(c.has_goal).trim().toLowerCase() === "true" ||
                String(c.has_goal).trim() === "1"
            ),
      goal_type: String(c?.goal_type || "raised-amount"),
      goal_amount: Number(c?.goal_amount ?? c?.goal ?? 0),
      fund_raised: Number(c?.fund_raised ?? c?.raised_amount ?? 0),
      net_raised: micro5ToExactNumber(netMicro5),
      net_raised_exact: micro5ToFixed5String(netMicro5),
      paid_donations_count: count,
      number_of_contributions: count,
      images: Array.isArray(parsedImages) ? parsedImages : [],
      start_date: c?.start_date ?? c?.created_at ?? null,
      end_date: c?.end_date ?? null,
      is_featured: Boolean(c?.is_featured),
      is_paused: Boolean(c?.is_paused),
      is_hidden: Boolean(c?.is_hidden),
      is_launched: Boolean(c?.is_launched),
      is_ended: Boolean(c?.is_ended),
    };
  });

  return {
    campaigns: hydratedCampaigns,
    donations: leanDonations,
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  const sp = req.nextUrl.searchParams;
  const type = sp.get("type")?.trim() || "";
  const startDate = sp.get("start_date")?.trim() || "";
  const endDate = sp.get("end_date")?.trim() || "";

  try {
    // =========================================================================
    // ⚡ FAST BATCHED FUNDRAISER DASHBOARD OVERVIEW (`type=fundraiser-overview`)
    // =========================================================================
    if (type === "fundraiser-overview") {
      const db = await getD1Database();

      // 1. D1 Edge Intercept (Single `db.batch()` round-trip)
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

          const campaignsSql =
            "SELECT " +
            "c.id, c.title, c.slug, c.images, c.status, c.has_goal, c.goal_type, " +
            "c.goal_amount, c.fund_raised, c.start_date, c.end_date, " +
            "c.is_featured, c.is_paused, c.is_hidden, c.is_launched, c.is_ended, c.fundraiser " +
            "FROM campaigns c " +
            "WHERE LOWER(TRIM(COALESCE(c.status, ''))) NOT IN ('trash', 'trashed') " +
            "AND " +
            fundraiserMatchExpr("c.fundraiser") +
            " ORDER BY c.id DESC";

          const donationsSql =
            "SELECT " +
            "d.id, d.uid, d.campaign_id, d.amount, d.gateway_fee, d.platform_fee, " +
            "d.status, d.payment_status, d.created_at " +
            "FROM donations d " +
            "INNER JOIN campaigns c ON d.campaign_id = c.id " +
            "WHERE LOWER(TRIM(COALESCE(c.status, ''))) NOT IN ('trash', 'trashed') " +
            "AND " +
            fundraiserMatchExpr("c.fundraiser") +
            " AND LOWER(TRIM(COALESCE(d.status, ''))) NOT IN ('trash', 'trashed', 'pending', 'unpaid', 'failed', 'cancelled', 'canceled', 'declined', 'rejected', 'refunded') " +
            "AND COALESCE(LOWER(NULLIF(TRIM(d.payment_status), '')), 'completed') NOT IN ('trash', 'trashed', 'pending', 'unpaid', 'failed', 'cancelled', 'canceled', 'declined', 'rejected', 'refunded') " +
            "AND (" +
            "LOWER(TRIM(COALESCE(d.status, ''))) IN ('completed', 'complete', 'paid', 'approved', 'success', 'successful') " +
            "OR LOWER(TRIM(COALESCE(d.payment_status, ''))) IN ('completed', 'complete', 'paid', 'approved', 'success', 'successful')" +
            ") " +
            "ORDER BY d.created_at DESC, d.id DESC";

          const [campRes, donRes, probeRes] = await db.batch([
            db.prepare(campaignsSql).bind(auth.userId, auth.userId),
            db.prepare(donationsSql).bind(auth.userId, auth.userId),
            db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
          ]);

          if (probeRes?.results?.length) {
            const strictOwnedCampaigns = (campRes?.results || [])
              .map((c: any) => ({
                ...c,
                fundraiser: safeParse(c.fundraiser),
              }))
              .filter((c: any) => isListedAsFundraiser(c, auth.userId));

            const ownedIds = new Set<number>(
              strictOwnedCampaigns
                .map((c: any) => Number(c.id))
                .filter((id: number) => id > 0)
            );

            const scopedDonations = (donRes?.results || []).filter((d: any) =>
              ownedIds.has(campaignIdOf(d))
            );

            const bundle = buildOverviewBundle(
              strictOwnedCampaigns,
              scopedDonations
            );

            return NextResponse.json(
              { success: true, data: bundle },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }
        } catch (d1Error) {
          console.error(
            "D1 FUNDRAISER OVERVIEW INTERCEPT FAILED, FALLING BACK TO WP:",
            d1Error
          );
        }
      }

      // 2. Automatic WordPress API Fallback
      const wpCampaigns = await ownedCampaigns(req, auth.userId);
      const strictWpCampaigns = (Array.isArray(wpCampaigns) ? wpCampaigns : []).filter(
        (c: any) => isListedAsFundraiser(c, auth.userId)
      );

      const wpOwnedIds = new Set<number>(
        strictWpCampaigns
          .map((c: any) => Number(c.id))
          .filter((id: number) => id > 0)
      );

      if (wpOwnedIds.size === 0) {
        return NextResponse.json(
          { success: true, data: { campaigns: [], donations: [] } },
          {
            headers: {
              "Cache-Control": "private, no-store",
              "X-Hiilbox-Source": "WP-Fallback",
            },
          }
        );
      }

      const allWpDonations: any[] = [];
      for (let wpPage = 1; wpPage <= 25; wpPage += 1) {
        const q = new URLSearchParams({
          page: String(wpPage),
          per_page: "100",
          orderby: "id",
          order: "desc",
          status: "completed",
        });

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

      const scopedWpDonations = allWpDonations.filter((d: any) =>
        wpOwnedIds.has(campaignIdOf(d))
      );

      const wpBundle = buildOverviewBundle(strictWpCampaigns, scopedWpDonations);

      return NextResponse.json(
        { success: true, data: wpBundle },
        {
          headers: {
            "Cache-Control": "private, no-store",
            "X-Hiilbox-Source": "WP-Fallback",
          },
        }
      );
    }

    // =========================================================================
    // SINGLE-CAMPAIGN ANALYTICS (`campaign_id=...`) — D1 FIRST + WP FALLBACK
    // =========================================================================
    const q = new URLSearchParams();
    for (const k of ["start_date", "end_date", "type", "campaign_id"]) {
      const v = sp.get(k);
      if (v) q.set(k, v);
    }

    const cid = Number(q.get("campaign_id") || 0);
    if (!isAdminUser(auth.user)) {
      if (!cid) {
        return NextResponse.json(
          {
            success: false,
            message: "Select one of your campaigns to view analytics.",
          },
          { status: 400 }
        );
      }
      const owned = await ownedCampaigns(req, auth.userId);
      if (!owned.some((c: any) => Number(c.id) === cid)) {
        return NextResponse.json(
          {
            success: false,
            message: "You can only view analytics for your own campaigns.",
          },
          { status: 403 }
        );
      }
    }

    if (cid > 0 && type === "metrics") {
      const db = await getD1Database();
      if (db) {
        try {
          const { results } = await db
            .prepare(
              "SELECT id, donor_id, donor, is_anonymous, amount, gateway_fee, platform_fee, status, payment_status, created_at " +
                "FROM donations " +
                "WHERE campaign_id = ? AND LOWER(TRIM(COALESCE(status, ''))) NOT IN ('trash', 'trashed')"
            )
            .bind(cid)
            .all();

          if (Array.isArray(results)) {
            let grossMicro5 = 0;
            let netMicro5 = 0;
            let paidCount = 0;
            const donors = new Set<string>();

            for (let i = 0; i < results.length; i += 1) {
              const r = results[i];
              if (!isCompletedDonation(r)) continue;
              const ymd = extractYmd(r.created_at);
              if (startDate && (!ymd || ymd < startDate)) continue;
              if (endDate && (!ymd || ymd > endDate)) continue;

              const amt = toAmountMicro5(r.amount);
              const fee =
                toFeeMicro5(r.gateway_fee) + toFeeMicro5(r.platform_fee);
              grossMicro5 += amt;
              netMicro5 += Math.max(0, amt - fee);
              paidCount += 1;

              const parsedDonor = safeParse(r.donor);
              const dId = Number(parsedDonor?.id ?? r.donor_id ?? 0);
              const dEmail = String(
                parsedDonor?.email ?? parsedDonor?.user_email ?? ""
              )
                .trim()
                .toLowerCase();
              const dKey = Boolean(r.is_anonymous)
                ? "anon:" + String(r.id ?? i)
                : dId > 0
                  ? "id:" + String(dId)
                  : dEmail
                    ? "email:" + dEmail
                    : "guest:" + String(r.id ?? i);
              donors.add(dKey);
            }

            const gross = micro5ToExactNumber(grossMicro5);
            const net = micro5ToExactNumber(netMicro5);
            const netExact = micro5ToFixed5String(netMicro5);

            return NextResponse.json(
              {
                success: true,
                data: {
                  total_donation: gross,
                  net_donation: net,
                  net_donation_exact: netExact,
                  average_donation: paidCount > 0 ? net / paidCount : 0,
                  total_donors: donors.size,
                  total_donations: paidCount,
                },
              },
              { status: 200, headers: D1_EDGE_HEADERS }
            );
          }
        } catch {
          // Fall through to WordPress analytics endpoint
        }
      }
    }

    const { response, data } = await growfundJson(
      `${apiBase}/analytics?${q.toString()}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: auth.authorization,
        },
      },
      WP_TIMEOUT_MS
    );
    return NextResponse.json(data, { status: response.status });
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