"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CardBox from "@/app/components/shared/CardBox";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import { adminApi } from "./adminApi";

type KycRow = {
  user_id: number;
  first_name?: string;
  last_name?: string;
  email?: string;

  gfcm_kyc_type?: string;
  kyc_status?: string;
  growfund_status?: string;
  submitted_date?: string;

  gfcm_kyc_consent?: string;

  gfcm_kyc_id_number?: string;
  gfcm_kyc_id_upload?: string;

  gfcm_kyc_fundraiser_id?: string;
  gfcm_kyc_fundraiser_id_number?: string;
  gfcm_kyc_auth_id?: string;
  gfcm_kyc_auth_id_number?: string;

  gfcm_kyc_contact_name?: string;
  gfcm_kyc_contact_phone?: string;
  gfcm_kyc_contact_address?: string;
  gfcm_kyc_contact_city?: string;

  gfcm_kyc_beneficiary_name?: string;
  gfcm_kyc_beneficiary_contact?: string;
  gfcm_kyc_beneficiary_relation?: string;

  gfcm_kyc_org_name?: string;
  gfcm_kyc_org_reg_number?: string;
  gfcm_kyc_org_type?: string;
  gfcm_kyc_org_website?: string;
  gfcm_kyc_org_cert?: string;

  gfcm_kyc_rep_name?: string;
  gfcm_kyc_rep_role?: string;
  gfcm_kyc_rep_phone?: string;
  gfcm_kyc_rep_address?: string;
  gfcm_kyc_rep_city?: string;

  gfcm_kyc_payout_method?: string;
  gfcm_kyc_payout_currency?: string;
  gfcm_kyc_payout_currency_org?: string;

  gfcm_kyc_bank_name?: string;
  gfcm_kyc_bank_account_name?: string;
  gfcm_kyc_bank_account_number?: string;

  gfcm_kyc_mobile_provider?: string;
  gfcm_kyc_mobile_name?: string;
  gfcm_kyc_mobile_number?: string;

  gfcm_kyc_recipient_type?: string;
};

type KycSummary = {
  submitted: number;
  pending: number;
  rejected: number;
};

const EMPTY_SUMMARY: KycSummary = {
  submitted: 0,
  pending: 0,
  rejected: 0,
};

function formatStatusLabel(status?: string): string {
  const text = String(status ?? "").trim();
  if (!text) return "—";
  return text
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Palette 1: KYC Status (Document & Identity Verification)
 * Uses Sky / Teal / Amber / Rose with distinct light & dark mode contrast.
 */
function KycStatusBadge({ status }: { status?: string }) {
  const value = String(status ?? "").trim().toLowerCase();
  const label = formatStatusLabel(status);

  let icon = "solar:document-text-outline";
  let classes =
    "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300";

  if (value === "submitted" || value === "in_review" || value === "under_review") {
    icon = "solar:document-check-outline";
    classes =
      "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300";
  } else if (value === "approved" || value === "verified") {
    icon = "solar:shield-check-outline";
    classes =
      "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300";
  } else if (value === "pending") {
    icon = "solar:clock-circle-outline";
    classes =
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300";
  } else if (value === "rejected" || value === "declined") {
    icon = "solar:close-circle-outline";
    classes =
      "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300";
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${classes}`}
    >
      <Icon icon={icon} className="shrink-0 text-sm" />
      {label}
    </span>
  );
}

/**
 * Palette 2: Growfund Status (Account & Platform Standing)
 * Uses Emerald / Violet / Orange / Red so it never blends with KYC Status.
 */
function GrowfundStatusBadge({ status }: { status?: string }) {
  const value = String(status ?? "").trim().toLowerCase();
  const label = formatStatusLabel(status);

  let icon = "solar:user-circle-outline";
  let classes =
    "border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300";

  if (value === "active" || value === "approved") {
    icon = "solar:check-circle-outline";
    classes =
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300";
  } else if (value === "pending") {
    icon = "solar:hourglass-line-duotone";
    classes =
      "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-500/30 dark:bg-violet-500/15 dark:text-violet-300";
  } else if (value === "inactive") {
    icon = "solar:pause-circle-outline";
    classes =
      "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-500/30 dark:bg-orange-500/15 dark:text-orange-300";
  } else if (
    value === "rejected" ||
    value === "declined" ||
    value === "suspended"
  ) {
    icon = "solar:forbidden-circle-outline";
    classes =
      "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300";
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${classes}`}
    >
      <Icon icon={icon} className="shrink-0 text-sm" />
      {label}
    </span>
  );
}

function formatValue(value?: string) {
  const text = String(value ?? "").trim();
  return text || "—";
}

function normalizeIdSearch(raw: string): string {
  const trimmed = raw.trim();
  return /^#\d+$/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

function parseLocalTimestamp(raw: unknown): number {
  if (!raw) return Number.NaN;
  const str = String(raw).trim();
  if (!str) return Number.NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return new Date(`${str}T00:00:00`).getTime();
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  return new Date(normalized).getTime();
}

export default function AdminKycManager() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [growfundStatus, setGrowfundStatus] = useState("all");
  const [kycStatus, setKycStatus] = useState("all");

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  const [selectedKyc, setSelectedKyc] = useState<KycRow | null>(null);

  // Debounce search input by 250ms (instant clear)
  useEffect(() => {
    const cleaned = normalizeIdSearch(search);
    if (!cleaned) {
      setDebouncedSearch("");
      return;
    }
    const timer = setTimeout(() => setDebouncedSearch(cleaned), 250);
    return () => clearTimeout(timer);
  }, [search]);

  // Wait until BOTH custom dates are selected on the calendar before committing
  const queryDates = useMemo(() => {
    if (dateRange === "all") {
      const next = { start: "", end: "" };
      lastCommittedDatesRef.current = next;
      return next;
    }

    if (dateRange === "custom") {
      if (startDate && endDate) {
        const next =
          startDate <= endDate
            ? { start: startDate, end: endDate }
            : { start: endDate, end: startDate };
        lastCommittedDatesRef.current = next;
        return next;
      }
      return lastCommittedDatesRef.current;
    }

    const range = getDateRange(dateRange);
    const next = {
      start: range.start ? formatDateParam(range.start) : "",
      end: range.end ? formatDateParam(range.end) : "",
    };
    lastCommittedDatesRef.current = next;
    return next;
  }, [dateRange, startDate, endDate]);

  // 1. Primary SWR Fetcher (fetches paginated rows + batched D1 summary in 1 request)
  const swrKey = useMemo(
    () =>
      [
        "admin_kyc",
        page,
        growfundStatus,
        kycStatus,
        debouncedSearch,
        queryDates.start,
        queryDates.end,
      ] as const,
    [
      page,
      growfundStatus,
      kycStatus,
      debouncedSearch,
      queryDates.start,
      queryDates.end,
    ]
  );

  const {
    data: fetchResult,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR(
    swrKey,
    async ([
      ,
      currentPage,
      currentGrowfundStatus,
      currentKycStatus,
      currentSearch,
      currentStart,
      currentEnd,
    ]) => {
      const query = new URLSearchParams({
        page: String(currentPage),
        per_page: "10",
        orderby: "user_registered",
        order: "DESC",
      });

      if (currentGrowfundStatus !== "all") {
        query.set("growfund_status", currentGrowfundStatus);
      }

      if (currentKycStatus !== "all") {
        query.set("kyc_status", currentKycStatus);
      }

      if (currentSearch) {
        query.set("search", currentSearch);
      }

      if (currentStart) {
        query.set("start_date", currentStart);
      }

      if (currentEnd) {
        query.set("end_date", currentEnd);
      }

      const response: any = await adminApi(
        `fundraiser/kyc/paginated?${query.toString()}`
      );

      const data: KycRow[] = Array.isArray(response?.data)
        ? response.data
        : [];

      const total = Number(
        response?.total ??
          response?.overall ??
          response?.pagination?.total ??
          data.length
      );
      const perPage = Number(
        response?.per_page ?? response?.pagination?.per_page ?? 10
      );

      const hasServerSummary = Boolean(
        response?.summary && typeof response.summary === "object"
      );

      const serverSummary: KycSummary | null = hasServerSummary
        ? {
            submitted: Number(response.summary.submitted ?? 0),
            pending: Number(response.summary.pending ?? 0),
            rejected: Number(response.summary.rejected ?? 0),
          }
        : null;

      return {
        rows: data,
        totalRecords: total,
        totalPages: Math.max(1, Math.ceil(total / perPage)),
        hasServerSummary,
        summary: serverSummary,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  // 2. WordPress Fallback Summary Fetcher (runs ONLY if D1 intercept didn't return `response.summary`)
  const needsWpSummary = Boolean(fetchResult && !fetchResult.hasServerSummary);

  const {
    data: wpSummaryResult,
    isLoading: wpSummaryLoading,
    mutate: mutateWpSummary,
  } = useSWR(
    needsWpSummary ? (["admin_kyc_wp_summary"] as const) : null,
    async () => {
      const perPage = 100;
      let currentPage = 1;
      let allRows: KycRow[] = [];
      let hasMore = true;

      while (hasMore) {
        const query = new URLSearchParams({
          page: String(currentPage),
          per_page: String(perPage),
          orderby: "user_registered",
          order: "DESC",
        });

        const response: any = await adminApi(
          `fundraiser/kyc/paginated?${query.toString()}`
        );

        const pageRows: KycRow[] = Array.isArray(response?.data)
          ? response.data
          : [];

        allRows = [...allRows, ...pageRows];

        const total = Number(response?.total ?? response?.overall ?? 0);

        if (pageRows.length === 0) {
          hasMore = false;
        } else if (total > 0) {
          hasMore = allRows.length < total;
        } else {
          hasMore = pageRows.length === perPage;
        }

        currentPage += 1;
        if (currentPage > 100) break;
      }

      let submitted = 0;
      let pending = 0;
      let rejected = 0;

      for (const row of allRows) {
        const kSt = String(row.kyc_status ?? "").trim().toLowerCase();
        const gSt = String(row.growfund_status ?? "").trim().toLowerCase();

        if (kSt === "submitted") submitted += 1;
        else if (kSt === "pending") pending += 1;

        if (gSt === "inactive") rejected += 1;
      }

      return { submitted, pending, rejected } as KycSummary;
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 60000,
      keepPreviousData: true,
    }
  );

  const rawRows: KycRow[] = fetchResult?.rows || [];
  const isD1Source = Boolean(fetchResult?.hasServerSummary);

  // Client-side filter safety net when WordPress fallback handled the request
  const rows: KycRow[] = useMemo(() => {
    if (isD1Source) return rawRows;

    const startMs = queryDates.start
      ? new Date(`${queryDates.start}T00:00:00`).getTime()
      : null;
    const endMs = queryDates.end
      ? new Date(`${queryDates.end}T23:59:59.999`).getTime()
      : null;
    const q = debouncedSearch.toLowerCase();

    return rawRows.filter((row: KycRow) => {
      if (
        growfundStatus !== "all" &&
        String(row.growfund_status ?? "").trim().toLowerCase() !==
          growfundStatus
      ) {
        return false;
      }

      if (
        kycStatus !== "all" &&
        String(row.kyc_status ?? "").trim().toLowerCase() !== kycStatus
      ) {
        return false;
      }

      if (q) {
        const haystack = [
          row.user_id,
          row.first_name,
          row.last_name,
          row.email,
          row.gfcm_kyc_org_name,
          row.gfcm_kyc_contact_phone,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (startMs !== null || endMs !== null) {
        const ts = parseLocalTimestamp(row.submitted_date);
        if (Number.isNaN(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
      }

      return true;
    });
  }, [
    rawRows,
    isD1Source,
    growfundStatus,
    kycStatus,
    debouncedSearch,
    queryDates.start,
    queryDates.end,
  ]);

  const totalPages = fetchResult?.totalPages || 1;
  const totalRecords = fetchResult?.totalRecords ?? rows.length;
  const loading = isLoading;
  const summaryLoading = isLoading || (needsWpSummary && wpSummaryLoading);
  const summary: KycSummary =
    fetchResult?.summary ?? wpSummaryResult ?? EMPTY_SUMMARY;

  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load KYC records."
    : "";

  const refreshAll = useCallback(async () => {
    await mutate();
    if (needsWpSummary) {
      await mutateWpSummary();
    }
  }, [mutate, mutateWpSummary, needsWpSummary]);

  useEffect(() => {
    setPage(1);
  }, [
    growfundStatus,
    kycStatus,
    debouncedSearch,
    queryDates.start,
    queryDates.end,
  ]);

  const selectedFundraiserType = String(selectedKyc?.gfcm_kyc_type ?? "")
    .trim()
    .toLowerCase();

  const isMyself = selectedFundraiserType === "myself";

  const isSomeoneElse =
    selectedFundraiserType === "someone_else" ||
    selectedFundraiserType === "someone else";

  const isOrganization =
    selectedFundraiserType === "organization" ||
    selectedFundraiserType === "organisation";

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);

  return (
    <CardBox>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">Fundraiser KYC</h2>
            {isValidating && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>
          <p className="text-sm text-darklink">
            Review KYC submissions from GrowFund fundraisers.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          disabled={isValidating}
          onClick={() => void refreshAll()}
        >
          <Icon
            icon="solar:refresh-line-duotone"
            className={isValidating ? "animate-spin" : ""}
          />
          Refresh
        </Button>
      </div>

      <div className="mb-5 grid gap-4 md:grid-cols-3">
        <CardBox>
          <p className="text-sm text-darklink">Total Submitted</p>
          <h3 className="mt-2 text-2xl font-semibold">
            {summaryLoading ? "…" : summary.submitted.toLocaleString()}
          </h3>
        </CardBox>

        <CardBox>
          <p className="text-sm text-darklink">Total Pending</p>
          <h3 className="mt-2 text-2xl font-semibold">
            {summaryLoading ? "…" : summary.pending.toLocaleString()}
          </h3>
        </CardBox>

        <CardBox>
          <p className="text-sm text-darklink">Total Rejected</p>
          <h3 className="mt-2 text-2xl font-semibold">
            {summaryLoading ? "…" : summary.rejected.toLocaleString()}
          </h3>
        </CardBox>
      </div>

      <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, org or user ID..."
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />

        <select
          value={growfundStatus}
          onChange={(e) => setGrowfundStatus(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="all">All GrowFund statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="rejected">Rejected</option>
          <option value="approved">Approved</option>
          <option value="pending">Pending</option>
        </select>

        <select
          value={kycStatus}
          onChange={(e) => setKycStatus(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="all">All KYC statuses</option>
          <option value="pending">Pending</option>
          <option value="submitted">Submitted</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>

        <DatePresetSelect
          value={dateRange}
          onChange={(nextValue) => {
            setDateRange(nextValue);
            if (nextValue === "all") {
              setStartDate("");
              setEndDate("");
            }
            if (nextValue !== "custom") {
              setPage(1);
            }
          }}
          startDate={startDate}
          endDate={endDate}
          onStartDateChange={setStartDate}
          onEndDateChange={(nextEnd) => {
            setEndDate(nextEnd);
            if (nextEnd) {
              setPage(1);
            }
          }}
          className="w-full"
        />
      </div>

      {(search.trim() ||
        growfundStatus !== "all" ||
        kycStatus !== "all" ||
        hasDateFilter) && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Active filters:</span>

          {search.trim() && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setDebouncedSearch("");
              }}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Search: {search.trim()} ×
            </button>
          )}

          {growfundStatus !== "all" && (
            <button
              type="button"
              onClick={() => setGrowfundStatus("all")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              GrowFund: {growfundStatus} ×
            </button>
          )}

          {kycStatus !== "all" && (
            <button
              type="button"
              onClick={() => setKycStatus("all")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              KYC: {kycStatus} ×
            </button>
          )}

          {hasDateFilter && (
            <button
              type="button"
              onClick={() => {
                setDateRange("all");
                setStartDate("");
                setEndDate("");
                setPage(1);
              }}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              {dateRange === "custom"
                ? `Date: ${startDate || "…"} – ${endDate || "Select end"}`
                : `Date: ${dateRange.replaceAll("_", " ")}`}{" "}
              ×
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSearch("");
              setDebouncedSearch("");
              setGrowfundStatus("all");
              setKycStatus("all");
              setDateRange("all");
              setStartDate("");
              setEndDate("");
              setPage(1);
            }}
            className="text-xs font-medium text-primary hover:underline"
          >
            Clear all
          </button>
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-md border border-error/30 bg-error/10 p-3 text-sm text-error">
          {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User ID</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Fundraiser Type</TableHead>
              <TableHead>KYC Status</TableHead>
              <TableHead>GrowFund Status</TableHead>
              <TableHead>Submitted</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center">
                  Loading KYC records...
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-darklink"
                >
                  No KYC records found.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row: KycRow) => {
                const fullName = `${row.first_name ?? ""} ${
                  row.last_name ?? ""
                }`.trim();

                return (
                  <TableRow key={row.user_id}>
                    <TableCell className="font-medium">
                      #{row.user_id}
                    </TableCell>

                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setSelectedKyc(row)}
                        className="font-medium text-primary hover:underline"
                      >
                        {fullName || `User #${row.user_id}`}
                      </button>
                    </TableCell>

                    <TableCell>{formatValue(row.email)}</TableCell>

                    <TableCell>
                      {formatValue(row.gfcm_kyc_type).replaceAll("_", " ")}
                    </TableCell>

                    <TableCell>
                      <KycStatusBadge status={row.kyc_status} />
                    </TableCell>

                    <TableCell>
                      <GrowfundStatusBadge status={row.growfund_status} />
                    </TableCell>

                    <TableCell>{formatValue(row.submitted_date)}</TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {!loading && !error && (
        <ListPagination
          page={page}
          totalPages={totalPages}
          totalRecords={totalRecords}
          pageSize={10}
          recordLabel="KYC records"
          onPageChange={setPage}
        />
      )}

      {selectedKyc && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedKyc(null)}
        >
          <div
            className="w-full max-w-2xl rounded-xl bg-white p-6 shadow-xl dark:bg-darkgray"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-xl font-semibold">KYC Details</h3>

                <p className="mt-1 text-sm text-darklink">
                  {`${selectedKyc.first_name ?? ""} ${
                    selectedKyc.last_name ?? ""
                  }`.trim() || `User #${selectedKyc.user_id}`}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedKyc(null)}
                className="rounded-md border border-ld px-3 py-1.5 text-sm"
              >
                Close
              </button>
            </div>

            <div className="max-h-[70vh] overflow-y-auto pr-2">
              <div className="grid grid-cols-1 gap-6">
                {/* Basic Information */}
                <div className="rounded-lg border border-ld p-4">
                  <h4 className="mb-3 font-semibold">Basic Information</h4>

                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs text-darklink">User ID</p>
                      <p className="font-medium">#{selectedKyc.user_id}</p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Email</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.email)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Fundraiser Type</p>
                      <p className="font-medium capitalize">
                        {formatValue(selectedKyc.gfcm_kyc_type).replaceAll(
                          "_",
                          " "
                        )}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Recipient Type</p>
                      <p className="font-medium capitalize">
                        {formatValue(
                          selectedKyc.gfcm_kyc_recipient_type
                        ).replaceAll("_", " ")}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Submitted</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.submitted_date)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Consent</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_consent)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Status */}
                <div className="rounded-lg border border-ld p-4">
                  <h4 className="mb-3 font-semibold">Status</h4>

                  <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                    <div>
                      <p className="mb-1.5 text-xs text-darklink">KYC Status</p>
                      <KycStatusBadge status={selectedKyc.kyc_status} />
                    </div>

                    <div>
                      <p className="mb-1.5 text-xs text-darklink">
                        GrowFund Status
                      </p>
                      <GrowfundStatusBadge
                        status={selectedKyc.growfund_status}
                      />
                    </div>
                  </div>
                </div>

                {/* Identification */}
                <div
                  className={`rounded-lg border border-ld p-4 ${
                    isMyself ? "" : "hidden"
                  }`}
                >
                  <h4 className="mb-3 font-semibold">Identification</h4>

                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs text-darklink">ID Number</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_id_number)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Fundraiser ID</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_fundraiser_id)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">
                        Fundraiser ID Number
                      </p>
                      <p className="font-medium">
                        {formatValue(
                          selectedKyc.gfcm_kyc_fundraiser_id_number
                        )}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Authorization ID</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_auth_id)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">
                        Authorization ID Number
                      </p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_auth_id_number)}
                      </p>
                    </div>

                    {selectedKyc.gfcm_kyc_id_upload && (
                      <div>
                        <p className="mb-1 text-xs text-darklink">
                          Uploaded ID
                        </p>

                        <a
                          href={selectedKyc.gfcm_kyc_id_upload}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-primary hover:underline"
                        >
                          View uploaded ID
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                {/* Contact Information */}
                <div className="rounded-lg border border-ld p-4">
                  <h4 className="mb-3 font-semibold">Contact Information</h4>

                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs text-darklink">Contact Name</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_contact_name)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Phone</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_contact_phone)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Address</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_contact_address)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">City</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_contact_city)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Beneficiary */}
                <div
                  className={`rounded-lg border border-ld p-4 ${
                    isSomeoneElse ? "" : "hidden"
                  }`}
                >
                  <h4 className="mb-3 font-semibold">Beneficiary</h4>

                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs text-darklink">Name</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_beneficiary_name)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Contact</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_beneficiary_contact)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Relationship</p>
                      <p className="font-medium">
                        {formatValue(
                          selectedKyc.gfcm_kyc_beneficiary_relation
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Organization */}
                <div
                  className={`rounded-lg border border-ld p-4 ${
                    isOrganization ? "" : "hidden"
                  }`}
                >
                  <h4 className="mb-3 font-semibold">Organization</h4>

                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs text-darklink">Organization Name</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_org_name)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">
                        Registration Number
                      </p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_org_reg_number)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Organization Type</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_org_type)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Website</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_org_website)}
                      </p>
                    </div>

                    {selectedKyc.gfcm_kyc_org_cert && (
                      <div>
                        <p className="mb-1 text-xs text-darklink">
                          Organization Certificate
                        </p>

                        <a
                          href={selectedKyc.gfcm_kyc_org_cert}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-primary hover:underline"
                        >
                          View organization certificate
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                {/* Organization Representative */}
                <div
                  className={`rounded-lg border border-ld p-4 ${
                    isOrganization ? "" : "hidden"
                  }`}
                >
                  <h4 className="mb-3 font-semibold">
                    Organization Representative
                  </h4>

                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs text-darklink">Name</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_rep_name)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Role</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_rep_role)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Phone</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_rep_phone)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Address</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_rep_address)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">City</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_rep_city)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Payout Information */}
                <div className="rounded-lg border border-ld p-4">
                  <h4 className="mb-3 font-semibold">Payout Information</h4>

                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs text-darklink">Method</p>
                      <p className="font-medium capitalize">
                        {formatValue(
                          selectedKyc.gfcm_kyc_payout_method
                        ).replaceAll("_", " ")}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Currency</p>
                      <p className="font-medium">
                        {formatValue(
                          selectedKyc.gfcm_kyc_payout_currency ||
                            selectedKyc.gfcm_kyc_payout_currency_org
                        )}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Bank</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_bank_name)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Account Name</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_bank_account_name)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Account Number</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_bank_account_number)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Mobile Provider</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_mobile_provider)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Mobile Name</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_mobile_name)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-darklink">Mobile Number</p>
                      <p className="font-medium">
                        {formatValue(selectedKyc.gfcm_kyc_mobile_number)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </CardBox>
  );
}