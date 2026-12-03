import { getCloudflareContext } from "@opennextjs/cloudflare";
import { dashboardRole } from "@/lib/dashboard/roles";
import { NextRequest, NextResponse } from "next/server";
import {
  apiBase,
  belongsToUser,
  getOwnedCampaign,
  growfundJson,
  requireUser,
} from "../../_server";

const WP_OVERVIEW_TIMEOUT_MS = 10_000;

const D1_EDGE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Hiilbox-Source": "D1-Edge",
} as const;

const PAID_DONATION_STATUSES = new Set([
  "paid",
  "completed",
  "complete",
  "successful",
  "success",
  "approved",
]);

function isAdminOrManager(user: Record<string, unknown> | null | undefined): boolean {
  if (!user || typeof user !== "object") return false;
  if (dashboardRole(user) === "admin") return true;

  const record = user as Record<string, unknown>;
  const raw = record.roles ?? record.role ?? record.user_roles ?? [];
  const roles = (Array.isArray(raw) ? raw : [raw]).map((r: unknown) =>
    String(r ?? "").toLowerCase()
  );
  return roles.some((r: string) =>
    ["administrator", "admin", "shop_manager"].includes(r)
  );
}

function safeParse(val: unknown): any {
  if (val === null || val === undefined) return null;
  if (typeof val !== "string") return val;
  const trimmed = val.trim();
  if (!trimmed) return "";
  const first = trimmed[0];
  if (first !== "{" && first !== "[" && first !== '"') {
    return val;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return val;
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

function isPaidDonationRow(row: any): boolean {
  const rawStatus = String(row?.status ?? "").trim().toLowerCase();
  if (rawStatus === "trash" || rawStatus === "trashed") return false;
  const paymentStatus = String(row?.payment_status ?? "").trim().toLowerCase();
  return paymentStatus
    ? PAID_DONATION_STATUSES.has(paymentStatus)
    : PAID_DONATION_STATUSES.has(rawStatus);
}

function buildRevenueChartSeries(
  paidRows: { ymd: string; amount: number }[],
  startYmd: string,
  endYmd: string
): { date: string; revenue: number }[] {
  const [sy, sm, sd] = startYmd.split("-").map(Number);
  const [ey, em, ed] = endYmd.split("-").map(Number);
  const startUtc = new Date(Date.UTC(sy, sm - 1, sd));
  const endUtc = new Date(Date.UTC(ey, em - 1, ed));

  if (
    Number.isNaN(startUtc.getTime()) ||
    Number.isNaN(endUtc.getTime()) ||
    startUtc > endUtc
  ) {
    return [];
  }

  const diffDays = Math.round(
    (endUtc.getTime() - startUtc.getTime()) / 86_400_000
  );
  const useMonthly = diffDays > 92;
  const spansMultipleYears = sy !== ey;

  const totals = new Map<string, number>();
  for (const item of paidRows) {
    const key = useMonthly ? item.ymd.slice(0, 7) : item.ymd;
    totals.set(key, (totals.get(key) || 0) + item.amount);
  }

  const series: { date: string; revenue: number }[] = [];

  if (useMonthly) {
    const cursor = new Date(Date.UTC(sy, sm - 1, 1));
    const limit = new Date(Date.UTC(ey, em - 1, 1));
    while (cursor <= limit) {
      const y = cursor.getUTCFullYear();
      const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
      const key = `${y}-${m}`;
      const label = cursor.toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
      series.push({
        date: label,
        revenue: Math.round((totals.get(key) || 0) * 100) / 100,
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  } else {
    const cursor = new Date(startUtc);
    while (cursor <= endUtc) {
      const key = cursor.toISOString().slice(0, 10);
      const label = cursor.toLocaleDateString(
        "en-US",
        spansMultipleYears
          ? { month: "short", day: "numeric", year: "2-digit", timeZone: "UTC" }
          : { month: "short", day: "numeric", timeZone: "UTC" }
      );
      series.push({
        date: label,
        revenue: Math.round((totals.get(key) || 0) * 100) / 100,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  return series;
}

async function getD1Database(): Promise<any> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return (env as Record<string, any> | undefined)?.growfund_db ?? null;
  } catch {
    return null;
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  const isAdmin = isAdminOrManager(auth.user);
  const campaignId = Number(id);

  try {
    // =========================================================================
    // 1. D1 EDGE INTERCEPT (Single `db.batch()` round-trip + ownership check)
    // =========================================================================
    const db = await getD1Database();

    if (db && Number.isSafeInteger(campaignId) && campaignId > 0) {
      try {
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
                id, uid, transaction_id, campaign_id, donor_id, donor,
                amount, processing_fee, gateway_fee, platform_fee, tip_amount,
                status, payment_status, payment_method, is_anonymous, is_manual,
                created_at
              FROM donations
              WHERE campaign_id = ?
                AND LOWER(COALESCE(status, '')) NOT IN ('trash', 'trashed')
              ORDER BY created_at DESC, id DESC
            `)
            .bind(campaignId),
        ]);

        const campaignRow = campaignRes?.results?.[0];

        if (campaignRow) {
          const hydratedCampaign = {
            ...campaignRow,
            images: safeParse(campaignRow.images) ?? [],
            author: safeParse(campaignRow.author),
            fundraiser: safeParse(campaignRow.fundraiser),
            is_featured: Boolean(campaignRow.is_featured),
            has_goal: Boolean(campaignRow.has_goal),
            is_paused: Boolean(campaignRow.is_paused),
            is_hidden: Boolean(campaignRow.is_hidden),
            is_launched: Boolean(campaignRow.is_launched),
            is_ended: Boolean(campaignRow.is_ended),
          };

          const rawStatus = String(campaignRow.status ?? "")
            .trim()
            .toLowerCase();

          // Enforce ownership & trash visibility for non-admin fundraisers
          if (
            !isAdmin &&
            (rawStatus === "trash" ||
              rawStatus === "trashed" ||
              !belongsToUser(hydratedCampaign, auth.userId))
          ) {
            return NextResponse.json(
              {
                success: false,
                message: "Campaign not found for this fundraiser account.",
              },
              { status: 404 }
            );
          }

          const sp = req.nextUrl.searchParams;
          const allDates = sp.get("all_dates") === "1";
          const requestedStart = sp.get("start_date")?.trim() || "";
          const requestedEnd = sp.get("end_date")?.trim() || "";

          const filterStart =
            !allDates && /^\d{4}-\d{2}-\d{2}$/.test(requestedStart)
              ? requestedStart
              : "";
          const filterEnd =
            !allDates && /^\d{4}-\d{2}-\d{2}$/.test(requestedEnd)
              ? requestedEnd
              : "";

          let grossTotal = 0;
          let netTotal = 0;
          let paidCount = 0;
          let earliestPaidYmd: string | null = null;
          const uniqueDonors = new Set<string>();
          const paidChartItems: { ymd: string; amount: number }[] = [];

          const hydratedDonations = (donationsRes?.results || []).map(
            (row: any) => {
              const parsedDonor = safeParse(row.donor);
              const isAnon = Boolean(row.is_anonymous);

              // Compute server-side unique donor keys prior to masking anonymous PII
              if (isPaidDonationRow(row)) {
                const ymd = extractYmd(row.created_at);
                if (
                  ymd &&
                  (!filterStart || ymd >= filterStart) &&
                  (!filterEnd || ymd <= filterEnd)
                ) {
                  const amt = Number(row.amount ?? 0) || 0;
                  const gwFee =
                    Math.abs(
                      Number(row.gateway_fee ?? row.processing_fee ?? 0) || 0
                    ) / 100;
                  const pfFee = Math.abs(Number(row.platform_fee ?? 0) || 0) / 100;
                  const net = Math.max(0, amt - gwFee - pfFee);

                  grossTotal += amt;
                  netTotal += net;
                  paidCount += 1;

                  if (!earliestPaidYmd || ymd < earliestPaidYmd) {
                    earliestPaidYmd = ymd;
                  }

                  const dId = parsedDonor?.id ?? row.donor_id;
                  const dEmail = parsedDonor?.email ?? parsedDonor?.user_email;
                  const donorKey =
                    dId && String(dId) !== "0"
                      ? `donor-${dId}`
                      : dEmail
                        ? `email-${String(dEmail).trim().toLowerCase()}`
                        : `donation-${row.id ?? row.uid ?? paidCount}`;
                  uniqueDonors.add(donorKey);

                  paidChartItems.push({ ymd, amount: amt });
                }
              }

              // Mask anonymous donor PII when viewed by a non-admin fundraiser
              const safeDonor =
                !isAdmin && isAnon
                  ? { id: "0", first_name: "Anonymous", last_name: "", email: null }
                  : parsedDonor;

              return {
                ...row,
                donor_id: !isAdmin && isAnon ? 0 : row.donor_id,
                donor: safeDonor,
                payment_method: safeParse(row.payment_method),
                is_anonymous: isAnon,
                is_manual: Boolean(row.is_manual),
              };
            }
          );

          const todayYmd = new Date().toISOString().slice(0, 10);
          const campaignStartYmd = extractYmd(campaignRow.start_date);
          const defaultYearStartYmd = `${new Date().getUTCFullYear()}-01-01`;

          const chartStart =
            filterStart ||
            earliestPaidYmd ||
            (campaignStartYmd && campaignStartYmd <= todayYmd
              ? campaignStartYmd
              : defaultYearStartYmd);
          const chartEnd = filterEnd || todayYmd;

          const revenueChartData = buildRevenueChartSeries(
            paidChartItems,
            chartStart,
            chartEnd
          );

          const roundedGross = Math.round(grossTotal * 100) / 100;
          const roundedNet = Math.round(netTotal * 100) / 100;
          const roundedAvg =
            paidCount > 0 ? Math.round((grossTotal / paidCount) * 100) / 100 : 0;

          return NextResponse.json(
            {
              success: true,
              data: {
                campaign_id: campaignId,
                currency: "USD",
                start_date: filterStart || chartStart,
                end_date: filterEnd || chartEnd,
                donations: paidCount,
                donation_count: paidCount,
                total_donations: paidCount,
                total_donation: roundedGross,
                net_donation: roundedNet,
                average_donation: roundedAvg,
                total_donors: uniqueDonors.size,
                metrics: {
                  total_donation: roundedGross,
                  net_donation: roundedNet,
                  average_donation: roundedAvg,
                  total_donors: uniqueDonors.size,
                  total_donations: paidCount,
                },
                revenue_chart_data: revenueChartData,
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
      } catch (d1Error) {
        console.error(
          "D1 DASHBOARD CAMPAIGN OVERVIEW FAILED, FALLING BACK TO WP:",
          d1Error
        );
      }
    }

    // =========================================================================
    // 2. WORDPRESS API FALLBACK (When D1 is unavailable or campaign is unsynced)
    // =========================================================================
    if (!isAdmin) {
      const owned = await getOwnedCampaign(req, id, auth.userId);
      if (!owned.response.ok) {
        return NextResponse.json(owned.data, { status: owned.response.status });
      }
      if (!owned.campaign) {
        return NextResponse.json(
          {
            success: false,
            message: "Campaign not found for this fundraiser account.",
          },
          { status: 404 }
        );
      }
    }

    const url = new URL(
      `${apiBase}/campaigns/${encodeURIComponent(id)}/overview`
    );
    const start = req.nextUrl.searchParams.get("start_date");
    const end = req.nextUrl.searchParams.get("end_date");
    if (start) url.searchParams.set("start_date", start);
    if (end) url.searchParams.set("end_date", end);

    const { response, data } = await growfundJson(
      url.toString(),
      {
        method: "GET",
        headers: { Accept: "application/json" },
      },
      WP_OVERVIEW_TIMEOUT_MS
    );

    return NextResponse.json(data, {
      status: response.status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Hiilbox-Source": "WP-Fallback",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to load campaign overview.",
      },
      { status: 500 }
    );
  }
}