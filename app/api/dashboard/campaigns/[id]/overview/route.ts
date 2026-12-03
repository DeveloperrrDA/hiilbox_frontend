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

// Set to `true` only if your D1 sync script stores raw integer cents in `donations.amount`
const D1_AMOUNT_IS_CENTS = false;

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

interface ServerIntervalBucket {
  label: string;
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

function isAdminOrManager(
  user: Record<string, unknown> | null | undefined
): boolean {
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

/* -------------------------------------------------------------------------- */
/*       5-Decimal Exact Financial Helpers (10^-5 Units, No Rounding Up)      */
/* -------------------------------------------------------------------------- */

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
  padShortRanges: boolean
): ServerIntervalBucket[] {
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
            : { month: "short", day: "numeric", year: "2-digit", timeZone: "UTC" }
      );
      buckets.push({ label, startKey: key, endKey: key });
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
        startKey: d.toISOString().slice(0, 10),
        endKey: chunkEnd.toISOString().slice(0, 10),
      });
    }
  } else if (adjustedDiff <= 366) {
    let current = new Date(
      Date.UTC(actualStart.getUTCFullYear(), actualStart.getUTCMonth(), 1)
    );
    while (current <= actualEnd) {
      const lbl = current.toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
      const monthEnd = new Date(
        Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 0)
      );
      const sKey = current.toISOString().slice(0, 10);
      const eKey = monthEnd.toISOString().slice(0, 10);
      buckets.push({
        label: lbl,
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
      const qStart = new Date(Date.UTC(y, (q - 1) * 3, 1))
        .toISOString()
        .slice(0, 10);
      const qEnd = new Date(Date.UTC(y, q * 3, 0)).toISOString().slice(0, 10);
      buckets.push({
        label: `Q${q} ${y}`,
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
  const buckets = buildServerIntervalBuckets(startYmd, endYmd, true);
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
  const buckets = buildServerIntervalBuckets(startYmd, endYmd, false);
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
                amount, gateway_fee, platform_fee, tip_amount,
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

          let amountsTotalMicro5 = 0;
          let gatewayFeeTotalMicro5 = 0;
          let platformFeeTotalMicro5 = 0;
          let paidCount = 0;
          let earliestPaidYmd: string | null = null;
          const uniqueDonors = new Set<string>();
          const allPaidItems: ServerPaidItem[] = [];
          const rangePaidItems: ServerPaidItem[] = [];

          const hydratedDonations = (donationsRes?.results || []).map(
            (row: any, idx: number) => {
              const parsedDonor = safeParse(row.donor);
              const isAnon = Boolean(row.is_anonymous);
              const amountMicro5 = toAmountMicro5(row.amount);
              const gatewayFeeMicro5 = toFeeMicro5(row.gateway_fee);
              const platformFeeMicro5 = toFeeMicro5(row.platform_fee);
              const processingFeesMicro5 = gatewayFeeMicro5 + platformFeeMicro5;
              const rowNetMicro5 = Math.max(
                0,
                amountMicro5 - processingFeesMicro5
              );

              let resolvedDonorKey = `donation-${row.id ?? row.uid ?? idx}`;

              if (isPaidDonationRow(row)) {
                const ymd = extractYmd(row.created_at);
                if (ymd) {
                  const dId = parsedDonor?.id ?? row.donor_id;
                  const dEmail = parsedDonor?.email ?? parsedDonor?.user_email;
                  resolvedDonorKey =
                    dId && String(dId) !== "0"
                      ? `donor-${dId}`
                      : dEmail
                        ? `email-${String(dEmail).trim().toLowerCase()}`
                        : `donation-${row.id ?? row.uid ?? idx}`;

                  const paidItem: ServerPaidItem = {
                    ymd,
                    donorKey: resolvedDonorKey,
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
                    uniqueDonors.add(resolvedDonorKey);
                    rangePaidItems.push(paidItem);
                  }
                }
              }

              const safeDonor =
                !isAdmin && isAnon
                  ? {
                      id: "0",
                      first_name: "Anonymous",
                      last_name: "",
                      email: null,
                    }
                  : parsedDonor;

              // Preserve raw unrounded `gateway_fee`, `platform_fee`, and `tip_amount` from D1
              return {
                ...row,
                amount: micro5ToExactNumber(amountMicro5),
                gateway_fee: row.gateway_fee ?? 0,
                platform_fee: row.platform_fee ?? 0,
                tip_amount: row.tip_amount ?? 0,
                processing_fees: micro5ToExactNumber(processingFeesMicro5),
                net_amount: micro5ToExactNumber(rowNetMicro5),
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