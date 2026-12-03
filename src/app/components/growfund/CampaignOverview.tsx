"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import CardBox from "@/app/components/shared/CardBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";
import { dashboardRole, savedDashboardUser } from "@/lib/dashboard/roles";

type AnyRecord = Record<string, any>;

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

const PAID_STATUSES = new Set([
  "paid",
  "completed",
  "complete",
  "successful",
  "success",
  "approved",
]);

function unwrapPayload(value: any, entityKey?: string): AnyRecord {
  let current = value;

  for (
    let i = 0;
    i < 4 &&
    current &&
    typeof current === "object" &&
    !Array.isArray(current);
    i++
  ) {
    if (
      entityKey &&
      current[entityKey] &&
      typeof current[entityKey] === "object"
    ) {
      return current[entityKey];
    }

    if (
      current.data &&
      typeof current.data === "object" &&
      !Array.isArray(current.data)
    ) {
      current = current.data;
      continue;
    }

    break;
  }

  if (
    entityKey &&
    current?.[entityKey] &&
    typeof current[entityKey] === "object"
  ) {
    return current[entityKey];
  }

  return current && typeof current === "object" ? current : {};
}

function rowsFromPayload(value: any): any[] {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];

  for (const key of [
    "data",
    "items",
    "results",
    "rows",
    "records",
    "donations",
  ]) {
    const rows = rowsFromPayload(value[key]);
    if (rows.length) return rows;
  }

  return [];
}

function findByKeys(input: any, keys: string[]): any {
  if (!input || typeof input !== "object") return undefined;
  for (const key of keys) {
    if (
      Object.prototype.hasOwnProperty.call(input, key) &&
      input[key] !== null &&
      input[key] !== ""
    ) {
      return input[key];
    }
  }
  for (const value of Object.values(input)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const found = findByKeys(value, keys);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function numberFrom(data: AnyRecord, keys: string[]) {
  const value = findByKeys(data, keys);
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function textFrom(data: AnyRecord, keys: string[]) {
  const value = findByKeys(data, keys);
  return value === undefined || value === null ? "" : String(value);
}

function formatMoney(value: number, currency = "USD") {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `$${value.toLocaleString()}`;
  }
}

function donationAmount(row: any) {
  const value =
    row?.amount ??
    row?.donation_amount ??
    row?.total ??
    row?.gross_amount ??
    row?.order_total ??
    0;

  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function donationNet(row: any) {
  const direct =
    row?.net_amount ??
    row?.amount_after_fees ??
    row?.net ??
    row?.net_donation;

  if (direct !== undefined && direct !== null && direct !== "") {
    const number = Number(direct);
    return Number.isFinite(number) ? number : 0;
  }

  const gross = donationAmount(row);
  const gatewayFee =
    Math.abs(
      Number(
        row?.gateway_fee ?? row?.payment_gateway_fee ?? row?.processing_fee ?? 0
      )
    ) / 100;
  const platformFee = Math.abs(Number(row?.platform_fee ?? 0)) / 100;

  return Math.max(
    0,
    gross -
      (Number.isFinite(gatewayFee) ? gatewayFee : 0) -
      (Number.isFinite(platformFee) ? platformFee : 0)
  );
}

function donationDate(row: any): Date | null {
  const raw =
    row?.created_at ??
    row?.date_created ??
    row?.date ??
    row?.created ??
    row?.paid_at ??
    row?.completed_at;

  if (!raw) return null;

  const str = String(raw).trim();
  if (!str) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(`${str}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function donationIsPaid(row: any) {
  const rawStatus = String(row?.status ?? "").trim().toLowerCase();
  if (rawStatus === "trash" || rawStatus === "trashed") return false;

  const paymentStatus = String(row?.payment_status ?? "").trim().toLowerCase();
  return paymentStatus
    ? PAID_STATUSES.has(paymentStatus)
    : PAID_STATUSES.has(rawStatus);
}

async function fetchAllCampaignDonations(
  baseDonationPath: string,
  campaignId: string,
  headers: Record<string, string>
): Promise<any[]> {
  const perPage = 200;
  const firstUrl = `${baseDonationPath}?page=1&per_page=${perPage}&campaign_id=${encodeURIComponent(
    campaignId
  )}&orderby=id&order=desc&include_summary=0`;

  const firstRes = await fetch(firstUrl, { headers, cache: "no-store" });
  if (!firstRes.ok) return [];

  const firstJson: any = await firstRes.json().catch(() => null);
  if (!firstJson) return [];

  let allRows = rowsFromPayload(firstJson);
  const meta = firstJson?.pagination ?? firstJson?.paginated ?? firstJson?.data ?? firstJson;
  const total = Number(meta?.total ?? firstJson?.total ?? allRows.length);
  const totalPages = Math.max(
    1,
    Number(meta?.total_pages ?? meta?.last_page ?? Math.ceil(total / perPage))
  );

  if (totalPages > 1 && allRows.length > 0) {
    const pagePromises: Promise<any>[] = [];
    for (let p = 2; p <= Math.min(totalPages, 50); p += 1) {
      pagePromises.push(
        fetch(
          `${baseDonationPath}?page=${p}&per_page=${perPage}&campaign_id=${encodeURIComponent(
            campaignId
          )}&orderby=id&order=desc&include_summary=0`,
          { headers, cache: "no-store" }
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      );
    }
    const extraPages = await Promise.all(pagePromises);
    for (const pageJson of extraPages) {
      if (pageJson) {
        allRows = allRows.concat(rowsFromPayload(pageJson));
      }
    }
  }

  return allRows;
}

export default function CampaignOverview({ id }: { id: string }) {
  const [updatedNotice, setUpdatedNotice] = useState(false);

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{
    mode: DateRangeKey;
    start: string;
    end: string;
  }>({
    mode: "all",
    start: "",
    end: "",
  });

  useEffect(() => {
    if (sessionStorage.getItem("growfund_campaign_updated") === id) {
      setUpdatedNotice(true);
      sessionStorage.removeItem("growfund_campaign_updated");
    }
  }, [id]);

  // Wait until BOTH custom dates are selected on the calendar before committing
  const activeFilter = useMemo(() => {
    if (dateRange === "all") {
      const next = { mode: "all" as DateRangeKey, start: "", end: "" };
      lastCommittedDatesRef.current = next;
      return next;
    }

    if (dateRange === "custom") {
      if (startDate && endDate) {
        const [orderedStart, orderedEnd] =
          startDate <= endDate ? [startDate, endDate] : [endDate, startDate];
        const next = {
          mode: "custom" as DateRangeKey,
          start: orderedStart,
          end: orderedEnd,
        };
        lastCommittedDatesRef.current = next;
        return next;
      }
      return lastCommittedDatesRef.current;
    }

    const range = getDateRange(dateRange);
    const next = {
      mode: dateRange,
      start: range.start ? formatDateParam(range.start) : "",
      end: range.end ? formatDateParam(range.end) : "",
    };
    lastCommittedDatesRef.current = next;
    return next;
  }, [dateRange, startDate, endDate]);

  const swrKey = useMemo(
    () =>
      [
        "campaign_overview",
        id,
        activeFilter.mode,
        activeFilter.start,
        activeFilter.end,
      ] as const,
    [id, activeFilter.mode, activeFilter.start, activeFilter.end]
  );

  const {
    data: bundle,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR(
    swrKey,
    async ([, campaignId, mode, filterStart, filterEnd]) => {
      const token = localStorage.getItem("access_token") || "";
      if (!token) {
        throw new Error("Please sign in to view campaign analytics.");
      }

      const headers = { Authorization: `Bearer ${token}` };
      const isAdmin = dashboardRole(savedDashboardUser()) === "admin";

      const qs = new URLSearchParams();
      if (mode === "all") {
        // `all_dates=1` tells D1 to aggregate all-time metrics; `start_date` & `end_date` satisfy WP fallback
        qs.set("all_dates", "1");
        const today = new Date();
        const oneYearAgo = new Date(today);
        oneYearAgo.setFullYear(today.getFullYear() - 1);
        qs.set("start_date", formatDateParam(oneYearAgo));
        qs.set("end_date", formatDateParam(today));
      } else {
        if (filterStart) qs.set("start_date", filterStart);
        if (filterEnd) qs.set("end_date", filterEnd);
      }

      const queryString = qs.toString();
      const overviewUrl = isAdmin
        ? `/api/admin/growfund/campaigns/${campaignId}/overview${
            queryString ? `?${queryString}` : ""
          }`
        : `/api/dashboard/campaigns/${campaignId}/overview${
            queryString ? `?${queryString}` : ""
          }`;

      // 1. Primary Request: D1 Batched Campaign Overview (returns overview + campaign + donations in 1 call)
      const overviewResponse = await fetch(overviewUrl, {
        headers,
        cache: "no-store",
      });
      const overviewJson: any = await overviewResponse.json().catch(() => null);
      const unwrappedOverview = overviewResponse.ok
        ? unwrapPayload(overviewJson)
        : null;

      if (
        unwrappedOverview &&
        unwrappedOverview.campaign &&
        typeof unwrappedOverview.campaign === "object" &&
        Array.isArray(unwrappedOverview.donation_rows)
      ) {
        return {
          overview: unwrappedOverview,
          campaign: unwrappedOverview.campaign as AnyRecord,
          donationRows: unwrappedOverview.donation_rows as any[],
        };
      }

      // 2. Automatic WordPress / Secondary Fallback (fetches campaign details + all donation pages in parallel)
      const campaignUrl = isAdmin
        ? `/api/admin/growfund/campaigns/${campaignId}`
        : `/api/dashboard/campaigns/${campaignId}`;

      const donationBasePath = isAdmin
        ? "/api/admin/growfund/donations/paginated"
        : "/api/dashboard/growfund/donations/paginated";

      const [campaignResponse, fetchedDonations] = await Promise.all([
        fetch(campaignUrl, { headers, cache: "no-store" }),
        fetchAllCampaignDonations(donationBasePath, campaignId, headers).catch(
          () => [] as any[]
        ),
      ]);

      const campaignJson: any = await campaignResponse.json().catch(() => null);

      if (!overviewResponse.ok && !campaignResponse.ok) {
        throw new Error(
          overviewJson?.message ||
            campaignJson?.message ||
            "Unable to load campaign overview."
        );
      }

      const resolvedCampaign = campaignResponse.ok
        ? unwrapPayload(campaignJson, "campaign")
        : {};

      return {
        overview: unwrappedOverview ?? {},
        campaign: resolvedCampaign,
        donationRows: fetchedDonations,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const data: AnyRecord = bundle?.overview ?? {};
  const campaign: AnyRecord = bundle?.campaign ?? {};
  const donationRows: any[] = bundle?.donationRows ?? [];
  const loading = isLoading;
  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load campaign overview."
    : "";

  const currency =
    textFrom(data, ["currency", "currency_code"]) ||
    textFrom(campaign, ["currency", "currency_code"]) ||
    "USD";
  const metrics = data?.metrics ?? {};

  const metricNumber = (metric: any): number => {
    if (metric === null || metric === undefined) return 0;
    if (typeof metric === "number") {
      return Number.isFinite(metric) ? metric : 0;
    }
    if (typeof metric === "string") {
      const parsed = Number(metric.replace(/[^0-9.-]/g, ""));
      return Number.isFinite(parsed) ? parsed : 0;
    }
    if (typeof metric === "object") {
      const raw =
        metric.value ??
        metric.amount ??
        metric.total ??
        metric.count ??
        metric.current ??
        metric.total_amount ??
        metric.donation_amount;

      if (raw !== undefined && raw !== null) {
        const parsed = Number(String(raw).replace(/[^0-9.-]/g, ""));
        return Number.isFinite(parsed) ? parsed : 0;
      }
    }
    return 0;
  };

  const paidDonationsForRange = useMemo(() => {
    const startBound = activeFilter.start
      ? new Date(`${activeFilter.start}T00:00:00`)
      : null;
    const endBound = activeFilter.end
      ? new Date(`${activeFilter.end}T23:59:59.999`)
      : null;

    return donationRows.filter((donation: any) => {
      if (!donationIsPaid(donation)) return false;
      const date = donationDate(donation);
      if (!date) return false;
      if (startBound && date < startBound) return false;
      if (endBound && date > endBound) return false;
      return true;
    });
  }, [donationRows, activeFilter.start, activeFilter.end]);

  const fallbackGrossTotal = useMemo(
    () =>
      paidDonationsForRange.reduce(
        (sum: number, d: any) => sum + donationAmount(d),
        0
      ),
    [paidDonationsForRange]
  );

  const calculatedNetDonation = useMemo(
    () =>
      paidDonationsForRange.reduce(
        (sum: number, d: any) => sum + donationNet(d),
        0
      ),
    [paidDonationsForRange]
  );

  const fallbackUniqueDonors = useMemo(() => {
    const set = new Set<string>();
    for (const d of paidDonationsForRange) {
      const donorId =
        d?.donor?.id ?? d?.user?.id ?? d?.donor_id ?? d?.user_id;
      const email = d?.donor?.email ?? d?.user?.email ?? d?.email;
      const key =
        donorId && String(donorId) !== "0"
          ? `donor-${donorId}`
          : email
            ? `email-${String(email).trim().toLowerCase()}`
            : `donation-${d?.id ?? d?.uid ?? d?.transaction_id}`;
      set.add(key);
    }
    return set.size;
  }, [paidDonationsForRange]);

  const donations =
    paidDonationsForRange.length ||
    numberFrom(data, [
      "donations",
      "donation_count",
      "total_donations",
      "number_of_donations",
      "contributions",
      "contribution_count",
    ]);

  const totalDonation =
    metricNumber(metrics.total_donation) ||
    numberFrom(data, [
      "total_donation",
      "total_donations_amount",
      "gross_donation",
      "gross_amount",
      "raised_amount",
      "fund_raised",
      "total_raised",
      "raised",
      "amount_raised",
    ]) ||
    fallbackGrossTotal;

  const netDonation =
    donationRows.length > 0
      ? calculatedNetDonation
      : metricNumber(metrics.net_donation) ||
        numberFrom(data, ["net_donation", "net_amount"]);

  const totalDonors =
    metricNumber(metrics.total_donors) ||
    numberFrom(data, [
      "total_donors",
      "donors",
      "donor_count",
      "unique_donors",
      "contributors",
      "number_of_contributors",
    ]) ||
    fallbackUniqueDonors;

  const averageDonation =
    metricNumber(metrics.average_donation) ||
    numberFrom(data, ["average_donation", "avg_donation", "average_amount"]) ||
    (donations > 0 ? totalDonation / donations : 0);

  const rangeStart =
    activeFilter.start || textFrom(data, ["start_date", "from_date"]);
  const rangeEnd =
    activeFilter.end || textFrom(data, ["end_date", "to_date"]);

  const revenueBreakdown = useMemo(() => {
    type RevenueGroup = {
      date: string;
      donors: Set<string>;
      totalDonation: number;
      netDonation: number;
    };

    const grouped = new Map<string, RevenueGroup>();
    const today = new Date();

    const isYearly =
      activeFilter.mode === "this_year" || activeFilter.mode === "last_year";
    const isMonthly =
      activeFilter.mode === "this_month" || activeFilter.mode === "last_month";
    const useMonths = isYearly;

    const makeKey = (date: Date) => {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      return useMonths ? `${year}-${month}` : `${year}-${month}-${day}`;
    };

    const makeLabel = (date: Date) =>
      date.toLocaleDateString(
        "en-US",
        useMonths
          ? { month: "short", year: "numeric" }
          : { month: "short", day: "numeric", year: "numeric" }
      );

    const addEmptyDate = (date: Date) => {
      const key = makeKey(date);
      if (!grouped.has(key)) {
        grouped.set(key, {
          date: makeLabel(date),
          donors: new Set<string>(),
          totalDonation: 0,
          netDonation: 0,
        });
      }
    };

    if (isYearly) {
      const year =
        today.getFullYear() - (activeFilter.mode === "last_year" ? 1 : 0);
      for (let month = 0; month < 12; month++) {
        addEmptyDate(new Date(year, month, 1));
      }
    } else if (isMonthly) {
      const offset = activeFilter.mode === "last_month" ? -1 : 0;
      const start = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      const end = new Date(
        today.getFullYear(),
        today.getMonth() + offset + 1,
        0
      );
      const cursor = new Date(start);
      while (cursor <= end) {
        addEmptyDate(cursor);
        cursor.setDate(cursor.getDate() + 1);
      }
    } else if (activeFilter.start && activeFilter.end) {
      const start = new Date(`${activeFilter.start}T00:00:00`);
      const end = new Date(`${activeFilter.end}T00:00:00`);
      if (
        !Number.isNaN(start.getTime()) &&
        !Number.isNaN(end.getTime()) &&
        start <= end
      ) {
        const diffDays = Math.round(
          (end.getTime() - start.getTime()) / 86_400_000
        );
        // Cap empty row generation to <= 370 days so huge custom spans stay snappy
        if (diffDays <= 370) {
          const cursor = new Date(start);
          while (cursor <= end) {
            addEmptyDate(cursor);
            cursor.setDate(cursor.getDate() + 1);
          }
        }
      }
    }

    for (const donation of paidDonationsForRange) {
      const date = donationDate(donation);
      if (!date) continue;

      const key = makeKey(date);
      if (!grouped.has(key)) {
        addEmptyDate(date);
      }

      const current = grouped.get(key)!;

      const donorId =
        donation?.donor?.id ??
        donation?.user?.id ??
        donation?.donor_id ??
        donation?.user_id;

      const email =
        donation?.donor?.email ?? donation?.user?.email ?? donation?.email;

      const donorKey =
        donorId && String(donorId) !== "0"
          ? `donor-${donorId}`
          : email
            ? `email-${String(email).trim().toLowerCase()}`
            : `donation-${
                donation?.id ?? donation?.uid ?? donation?.transaction_id
              }`;

      current.donors.add(donorKey);
      current.totalDonation += donationAmount(donation);
      current.netDonation += donationNet(donation);
    }

    return Array.from(grouped.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([, row]) => ({
        date: row.date,
        donors: row.donors.size,
        totalDonation: row.totalDonation,
        netDonation: row.netDonation,
      }));
  }, [
    paidDonationsForRange,
    activeFilter.mode,
    activeFilter.start,
    activeFilter.end,
  ]);

  const revenueRows = useMemo(() => {
    const serverRows = Array.isArray(data?.revenue_chart_data)
      ? data.revenue_chart_data
      : [];

    if (serverRows.length > 0) {
      return serverRows.map((row: any) => ({
        date: String(row?.date ?? ""),
        revenue: Number(row?.revenue ?? 0) || 0,
      }));
    }

    // Fallback synthesis if WP `/overview` returned no chart points while D1 donations loaded
    if (revenueBreakdown.length > 0) {
      return [...revenueBreakdown].reverse().map((row) => ({
        date: row.date,
        revenue: Math.round(row.totalDonation * 100) / 100,
      }));
    }

    return [];
  }, [data, revenueBreakdown]);

  const revenueChartOptions = useMemo(
    () => ({
      chart: {
        toolbar: { show: false },
        zoom: { enabled: false },
        fontFamily: "inherit",
      },
      colors: ["#2e9b62"],
      stroke: {
        curve: "straight" as const,
        width: 3,
      },
      dataLabels: {
        enabled: false,
      },
      markers: {
        size: 3,
        strokeWidth: 0,
        hover: {
          size: 6,
        },
      },
      grid: {
        borderColor: "rgba(0,0,0,.08)",
        strokeDashArray: 0,
      },
      xaxis: {
        categories: revenueRows.map((row: { date: string }) => row.date),
        labels: {
          rotate: 0,
          trim: true,
          hideOverlappingLabels: true,
        },
      },
      yaxis: {
        min: 0,
        forceNiceScale: true,
        labels: {
          formatter: (value: number) =>
            Number.isInteger(value) ? value.toString() : value.toFixed(0),
        },
      },
      tooltip: {
        y: {
          formatter: (value: number) =>
            `Revenue: ${formatMoney(value, currency)}`,
        },
      },
      legend: {
        show: false,
      },
    }),
    [revenueRows, currency]
  );

  const revenueChartSeries = useMemo(
    () => [
      {
        name: "Revenue",
        data: revenueRows.map((row: { revenue: number }) => row.revenue),
      },
    ],
    [revenueRows]
  );

  const stats = [
    [
      "Total Donation",
      formatMoney(totalDonation, currency),
      "solar:wallet-money-line-duotone",
    ],
    [
      "Net Donation",
      formatMoney(netDonation, currency),
      "solar:hand-money-line-duotone",
    ],
    [
      "Average Donation",
      formatMoney(averageDonation, currency),
      "solar:chart-square-line-duotone",
    ],
    [
      "Total Donors",
      totalDonors.toLocaleString(),
      "solar:users-group-rounded-line-duotone",
    ],
  ];

  return (
    <div className="space-y-6">
      {updatedNotice && (
        <div className="rounded-md border border-success/30 bg-lightsuccess px-4 py-3 text-sm text-success">
          Campaign changes were saved and submitted to GrowFund for review.
        </div>
      )}

      <CardBox>
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h5 className="card-title">
                {campaign.title || `Campaign #${id}`}
              </h5>
              {campaign.status && (
                <Badge variant="lightPrimary">{campaign.status}</Badge>
              )}
              {isValidating && !loading && (
                <span className="text-xs text-primary animate-pulse">
                  Syncing...
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-darklink">
              GrowFund campaign overview
              {activeFilter.mode === "all"
                ? " · All dates"
                : rangeStart || rangeEnd
                  ? ` · ${rangeStart || "…"} to ${rangeEnd || "…"}`
                  : ""}
              .
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <DatePresetSelect
              value={dateRange}
              onChange={setDateRange}
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={setStartDate}
              onEndDateChange={setEndDate}
            />
            <Button
              type="button"
              variant="outline"
              disabled={isValidating}
              onClick={() => void mutate()}
            >
              <Icon
                icon="solar:refresh-line-duotone"
                className={isValidating && !loading ? "animate-spin" : ""}
              />
              Refresh
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/dashboard/campaigns/${id}/edit`}>
                <Icon icon="solar:pen-2-line-duotone" /> Edit
              </Link>
            </Button>
          </div>
        </div>
        {error && (
          <div className="mt-5 rounded-md border border-error/30 bg-lighterror px-4 py-3 text-sm text-error">
            {error}
          </div>
        )}
      </CardBox>

      <div className="grid grid-cols-12 gap-6">
        {stats.map(([label, value, icon]) => (
          <CardBox
            key={String(label)}
            className="col-span-12 sm:col-span-6 xl:col-span-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-darklink">{label}</p>
                <h4 className="mt-2 text-2xl font-semibold">
                  {loading ? "…" : value}
                </h4>
              </div>
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightprimary text-primary">
                <Icon icon={String(icon)} height={25} />
              </span>
            </div>
          </CardBox>
        ))}
      </div>

      {/* Revenue for Period */}
      <CardBox>
        <div className="flex items-center gap-2">
          <h5 className="card-title">Revenue for Period</h5>
          <Icon
            icon="solar:info-circle-line-duotone"
            height={18}
            className="text-darklink"
          />
        </div>

        <div className="mt-5">
          {loading ? (
            <div className="flex h-[330px] items-center justify-center text-darklink">
              Loading revenue data...
            </div>
          ) : revenueRows.length > 0 ? (
            <Chart
              type="line"
              height={330}
              series={revenueChartSeries}
              options={revenueChartOptions as any}
            />
          ) : (
            <div className="flex h-[330px] items-center justify-center text-darklink">
              No revenue data available for this period.
            </div>
          )}
        </div>
      </CardBox>

      {/* Revenue Breakdown */}
      <CardBox>
        <div className="flex items-center gap-2">
          <h5 className="card-title">Revenue Breakdown</h5>
          <Icon
            icon="solar:info-circle-line-duotone"
            height={18}
            className="text-darklink"
          />
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[800px] text-left">
            <thead>
              <tr className="border-b border-ld">
                <th className="px-3 py-4 font-medium text-darklink">Date</th>
                <th className="px-3 py-4 font-medium text-darklink">Donors</th>
                <th className="px-3 py-4 font-medium text-darklink">
                  Total Donation
                </th>
                <th className="px-3 py-4 font-medium text-darklink">
                  Net Donation
                </th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-8 text-center text-darklink"
                  >
                    Loading revenue breakdown...
                  </td>
                </tr>
              ) : revenueBreakdown.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-8 text-center text-darklink"
                  >
                    No revenue data available for this period.
                  </td>
                </tr>
              ) : (
                revenueBreakdown.map((row, index: number) => (
                  <tr
                    key={`${row.date}-${index}`}
                    className={
                      index % 2 === 1 ? "bg-lightgray dark:bg-darkgray" : ""
                    }
                  >
                    <td className="px-3 py-5">{row.date}</td>
                    <td className="px-3 py-5">
                      {row.donors.toLocaleString()}
                    </td>
                    <td className="px-3 py-5">
                      {formatMoney(row.totalDonation, currency)}
                    </td>
                    <td className="px-3 py-5">
                      {formatMoney(row.netDonation, currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </CardBox>
    </div>
  );
}