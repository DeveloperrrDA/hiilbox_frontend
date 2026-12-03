"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import CardBox from "@/app/components/shared/CardBox";
import ColumnVisibilityControl from "@/app/components/growfund/shared/ColumnVisibilityControl";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

import {
  adminApi,
  fmtDate,
  money,
  nameOf,
  rowsFrom,
} from "./adminApi";

import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";

interface WithdrawalServerSummary {
  total_pending: number;
  total_approved: number;
  total_pending_fundraisers: number;
}

function deepValue(
  input: any,
  keys: string[]
): any {
  if (!input || typeof input !== "object") {
    return undefined;
  }

  for (const key of keys) {
    if (
      input[key] !== undefined &&
      input[key] !== null &&
      input[key] !== ""
    ) {
      return input[key];
    }
  }

  for (const value of Object.values(input)) {
    if (value && typeof value === "object") {
      const found = deepValue(value, keys);

      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

function requestId(row: any) {
  return Number(
    row?.withdrawal_request_id ??
      row?.withdrawal_id ??
      row?.request_id ??
      row?.id ??
      row?.ID ??
      0
  );
}

function requestStatus(row: any) {
  return String(
    row?.status ??
      row?.withdrawal_status ??
      row?.request_status ??
      "pending"
  )
    .trim()
    .toLowerCase();
}

function statusVariant(
  status: string
):
  | "lightSuccess"
  | "lightError"
  | "lightWarning"
  | "lightPrimary" {
  if (
    [
      "approved",
      "paid",
      "completed",
      "complete",
      "success",
      "successful",
    ].includes(status)
  ) {
    return "lightSuccess";
  }

  if (
    [
      "declined",
      "rejected",
      "failed",
      "cancelled",
      "canceled",
    ].includes(status)
  ) {
    return "lightError";
  }

  if (
    [
      "pending",
      "processing",
      "review",
      "submitted",
    ].includes(status)
  ) {
    return "lightWarning";
  }

  return "lightPrimary";
}

function fundraiserFromRow(row: any) {
  return (
    row?.fundraiser ??
    row?.user ??
    row?.requester ??
    row?.owner ??
    null
  );
}

function fundraiserIdFromRow(row: any) {
  return Number(
    row?.fundraiser_id ??
      row?.fundraiser?.id ??
      row?.fundraiser?.ID ??
      row?.user_id ??
      row?.user?.id ??
      row?.user?.ID ??
      0
  );
}

function decisionDate(row: any, status: string) {
  if (
    status === "approved" ||
    status === "declined" ||
    status === "rejected"
  ) {
    return deepValue(row, [
      "approved_at",
      "declined_at",
      "rejected_at",
      "approval_date",
      "decline_date",
      "updated_at",
    ]);
  }

  return undefined;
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

function fmtDateTime(value: any) {
  if (!value) return "";

  const ts = parseLocalTimestamp(value);
  if (Number.isNaN(ts)) {
    return String(value);
  }

  return new Date(ts).toLocaleString();
}

function normalizeIdSearch(raw: string): string {
  const trimmed = raw.trim();
  return /^#\d+$/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

async function fetchAllWithdrawalPages(): Promise<{
  rows: any[];
  serverSummary: WithdrawalServerSummary | null;
}> {
  const allRows: any[] = [];
  let currentPage = 1;
  let expectedTotal: number | null = null;
  let serverSummary: WithdrawalServerSummary | null = null;
  const perPage = 200;

  while (true) {
    const q = new URLSearchParams({
      page: String(currentPage),
      per_page: String(perPage),
      orderby: "id",
      order: "desc",
    });

    const response: any = await adminApi(
      `fundraiser/withdrawal/requests/paginated?${q.toString()}`
    );
    const batch = rowsFrom(response);

    if (
      currentPage === 1 &&
      response?.summary &&
      typeof response.summary === "object"
    ) {
      serverSummary = {
        total_pending: Number(response.summary.total_pending ?? 0),
        total_approved: Number(response.summary.total_approved ?? 0),
        total_pending_fundraisers: Number(
          response.summary.total_pending_fundraisers ?? 0
        ),
      };
    }

    if (expectedTotal === null) {
      const totalCandidates = [
        response?.total,
        response?.paginated?.total,
        response?.pagination?.total,
        response?.data?.total,
      ];
      const found = totalCandidates
        .map(Number)
        .find((n) => Number.isFinite(n) && n >= 0);
      expectedTotal = found ?? batch.length;
    }

    allRows.push(...batch);

    if (
      batch.length === 0 ||
      (expectedTotal !== null &&
        expectedTotal > 0 &&
        allRows.length >= expectedTotal) ||
      batch.length < perPage
    ) {
      break;
    }

    currentPage += 1;
    if (currentPage > 50) break;
  }

  // Dedupe by request ID and sort newest-first
  const seen = new Set<number>();
  const deduped: any[] = [];
  for (const row of allRows) {
    const id = requestId(row);
    if (id > 0) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    deduped.push(row);
  }

  deduped.sort((a: any, b: any) => {
    const aTime =
      parseLocalTimestamp(
        deepValue(a, [
          "created_at",
          "date_created",
          "requested_at",
          "request_date",
          "date",
        ])
      ) || 0;
    const bTime =
      parseLocalTimestamp(
        deepValue(b, [
          "created_at",
          "date_created",
          "requested_at",
          "request_date",
          "date",
        ])
      ) || 0;
    return bTime - aTime || requestId(b) - requestId(a);
  });

  return { rows: deduped, serverSummary };
}

export default function AdminWithdrawalManager() {
  const [busy, setBusy] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("all");

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("this_year");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  const [page, setPage] = useState(1);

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
  const activeDates = useMemo(() => {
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

  // 1. SWR Fetcher for Withdrawal Requests (D1 intercept with automatic WP fallback)
  const {
    data: fetchResult,
    error: swrError,
    isLoading: isRowsLoading,
    isValidating: isRowsValidating,
    mutate: mutateRows,
  } = useSWR(["admin_withdrawals"], fetchAllWithdrawalPages, {
    revalidateOnFocus: false,
    dedupingInterval: 30000,
    keepPreviousData: true,
  });

  // 2. SWR Fetcher for Total Payable Summary
  const {
    data: totalPayableResult,
    error: payableError,
    isLoading: isPayableLoading,
    isValidating: isPayableValidating,
    mutate: mutatePayable,
  } = useSWR(
    ["admin_total_payable"],
    async () => {
      const token = localStorage.getItem("access_token") || "";
      const response = await fetch("/api/admin/total-payable", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });

      const result: any = await response.json();
      if (!response.ok) {
        throw new Error(result.message || "Unable to load Total Payable.");
      }
      return result.total_payable;
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 60000,
      keepPreviousData: true,
    }
  );

  const rows: any[] = fetchResult?.rows ?? [];
  const serverSummary = fetchResult?.serverSummary ?? null;
  const totalPayable = totalPayableResult ?? null;

  // Withdrawal table & local summary cards only wait for withdrawal data
  const loading = isRowsLoading;

  // Only the "Total Payable" card waits on /api/admin/total-payable
  const payableLoading = isPayableLoading;

  const isValidating = isRowsValidating || isPayableValidating;

  const displayError =
    actionError ||
    (swrError instanceof Error
      ? swrError.message
      : swrError
        ? "Unable to load withdrawal requests."
        : "") ||
    (payableError instanceof Error
      ? payableError.message
      : payableError
        ? "Unable to load total payable."
        : "");

  // Client-side fallback summary (used when WordPress handled the request without D1 summary)
  const localSummary = useMemo(() => {
    let totalPending = 0;
    let totalApproved = 0;
    const pendingFundraisers = new Set<number>();

    for (const row of rows) {
      const rawAmount = deepValue(row, [
        "amount",
        "withdrawal_amount",
        "requested_amount",
      ]);

      const parsedAmount = Number(rawAmount);
      const amount = Number.isFinite(parsedAmount) ? parsedAmount : 0;
      const rowStatus = requestStatus(row);

      if (
        ["pending", "processing", "review", "submitted"].includes(rowStatus)
      ) {
        totalPending += amount;

        const fundraiserId = fundraiserIdFromRow(row);
        if (fundraiserId > 0) {
          pendingFundraisers.add(fundraiserId);
        }
      }

      if (
        [
          "approved",
          "paid",
          "completed",
          "complete",
          "success",
          "successful",
        ].includes(rowStatus)
      ) {
        totalApproved += amount;
      }
    }

    return {
      totalPending,
      totalApproved,
      totalPendingFundraisers: pendingFundraisers.size,
    };
  }, [rows]);

  const effectiveSummary = {
    totalPending: serverSummary
      ? serverSummary.total_pending
      : localSummary.totalPending,
    totalApproved: serverSummary
      ? serverSummary.total_approved
      : localSummary.totalApproved,
    totalPendingFundraisers: serverSummary
      ? serverSummary.total_pending_fundraisers
      : localSummary.totalPendingFundraisers,
  };

  const visibleRows: any[] = useMemo(() => {
    const q = debouncedSearch.toLowerCase();
    const startMs = activeDates.start
      ? new Date(`${activeDates.start}T00:00:00`).getTime()
      : null;
    const endMs = activeDates.end
      ? new Date(`${activeDates.end}T23:59:59.999`).getTime()
      : null;

    return rows.filter((row: any) => {
      const st = requestStatus(row);

      if (status !== "all") {
        if (status === "declined") {
          if (st !== "declined" && st !== "rejected") return false;
        } else if (st !== status) {
          return false;
        }
      }

      if (q) {
        const fundraiser = fundraiserFromRow(row);
        const fundraiserId = fundraiserIdFromRow(row);

        const haystack = [
          requestId(row),
          fundraiserId,
          nameOf(fundraiser),
          fundraiser?.email,
          fundraiser?.user_email,
          deepValue(row, [
            "fundraiser_name",
            "display_name",
            "user_name",
          ]),
          deepValue(row, [
            "fundraiser_email",
            "email",
            "user_email",
          ]),
          deepValue(row, [
            "method",
            "payment_method",
            "payout_method",
            "withdrawal_method",
          ]),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(q)) {
          return false;
        }
      }

      if (startMs !== null || endMs !== null) {
        const rawDate = deepValue(row, [
          "created_at",
          "date_created",
          "requested_at",
          "request_date",
          "date",
        ]);
        const ts = parseLocalTimestamp(rawDate);
        if (Number.isNaN(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
      }

      return true;
    });
  }, [
    rows,
    debouncedSearch,
    status,
    activeDates.start,
    activeDates.end,
  ]);

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / 10));
  const pageRows = useMemo(
    () => visibleRows.slice((page - 1) * 10, page * 10),
    [visibleRows, page]
  );

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, status, activeDates.start, activeDates.end]);

  const refreshAll = useCallback(async () => {
    await Promise.all([mutateRows(), mutatePayable()]);
  }, [mutateRows, mutatePayable]);

  async function updateStatus(
    row: any,
    action: "approve" | "decline"
  ) {
    const id = requestId(row);

    if (!id) {
      setActionError("Unable to identify this withdrawal request.");
      return;
    }

    if (
      !confirm(
        `${
          action === "approve" ? "Approve" : "Decline"
        } withdrawal request #${id}?`
      )
    ) {
      return;
    }

    const note = prompt("Optional note:", "");
    if (note === null) {
      return;
    }

    setBusy(id);
    setActionError("");
    setNotice("");

    try {
      const response: any = await adminApi(
        "fundraiser/withdrawal/request/update-status",
        {
          method: "POST",
          body: JSON.stringify({
            withdrawal_request_id: id,
            action,
            ...(note.trim() ? { note: note.trim() } : {}),
          }),
        }
      );

      setNotice(
        response?.message ||
          `Withdrawal ${
            action === "approve" ? "approved" : "declined"
          }.`
      );

      await refreshAll();
    } catch (e) {
      setActionError(
        e instanceof Error
          ? e.message
          : "Unable to update withdrawal request."
      );
    } finally {
      setBusy(null);
    }
  }

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);

  return (
    <CardBox className="w-full !max-w-none">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Withdrawals</h5>
            {isValidating && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>

          <p className="mt-1 text-sm text-darklink">
            Review fundraiser withdrawal requests and approve or decline them.
          </p>
        </div>

        <Button
          variant="outline"
          onClick={() => void refreshAll()}
          disabled={loading}
        >
          <Icon
            icon="solar:refresh-line-duotone"
            className={isValidating && !loading ? "animate-spin" : ""}
          />
          Refresh
        </Button>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-ld p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-darklink">Total Payable</p>

              <h4 className="mt-2 text-2xl font-semibold flex items-center gap-2">
                {payableLoading
                  ? "…"
                  : totalPayable === null
                    ? "—"
                    : money(totalPayable)}
              </h4>
            </div>

            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightprimary text-primary">
              <Icon icon="solar:wallet-money-line-duotone" height={25} />
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-ld p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-darklink">Total Pending</p>

              <h4 className="mt-2 text-2xl font-semibold">
                {loading ? "…" : money(effectiveSummary.totalPending)}
              </h4>
            </div>

            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightwarning text-warning">
              <Icon icon="solar:hourglass-line-duotone" height={25} />
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-ld p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-darklink">Total Approved</p>

              <h4 className="mt-2 text-2xl font-semibold">
                {loading ? "…" : money(effectiveSummary.totalApproved)}
              </h4>
            </div>

            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightsuccess text-success">
              <Icon icon="solar:check-circle-line-duotone" height={25} />
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-ld p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-darklink">
                Total Pending Fundraisers
              </p>

              <h4 className="mt-2 text-2xl font-semibold">
                {loading
                  ? "…"
                  : effectiveSummary.totalPendingFundraisers}
              </h4>
            </div>

            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightprimary text-primary">
              <Icon
                icon="solar:users-group-rounded-line-duotone"
                height={25}
              />
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_180px_240px]">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search withdrawals or fundraiser"
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="declined">Declined</option>
          <option value="processing">Processing</option>
          <option value="paid">Paid</option>
        </select>

        <DatePresetSelect
          value={dateRange}
          onChange={(nextValue) => {
            setDateRange(nextValue);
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

      {(search.trim() || status !== "all" || hasDateFilter) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-darklink">Active filters:</span>

          {search.trim() && (
            <Badge variant="lightPrimary">Search: {search.trim()}</Badge>
          )}

          {status !== "all" && (
            <Badge variant="lightPrimary">Status: {status}</Badge>
          )}

          {hasDateFilter && (
            <Badge variant="lightPrimary">
              {dateRange === "custom"
                ? `Date: ${startDate || "…"} – ${endDate || "Select end"}`
                : `Date: ${dateRange.replaceAll("_", " ")}`}
            </Badge>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSearch("");
              setDebouncedSearch("");
              setStatus("all");
              setDateRange("all");
              setStartDate("");
              setEndDate("");
              setPage(1);
            }}
          >
            Clear filters
          </Button>
        </div>
      )}

      {notice && (
        <div className="mt-4 rounded-md bg-lightsuccess px-4 py-3 text-sm text-success">
          {notice}
        </div>
      )}

      {displayError && (
        <div className="mt-4 rounded-md bg-lighterror px-4 py-3 text-sm text-error">
          {displayError}
        </div>
      )}

      <div className="mt-4 flex justify-end">
        <ColumnVisibilityControl
          tableClass="admin-withdrawals-table"
          columns={[
            "Request",
            "Fundraiser",
            "Amount",
            "Method",
            "Status",
            "Date",
            "Actions",
          ]}
        />
      </div>

      <div className="mt-4 overflow-x-auto">
        <Table className="admin-withdrawals-table">
          <TableHeader>
            <TableRow>
              <TableHead>Request</TableHead>
              <TableHead>Fundraiser</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Method</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center">
                  Loading withdrawals…
                </TableCell>
              </TableRow>
            ) : visibleRows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-darklink"
                >
                  No withdrawal requests found.
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row: any, index: number) => {
                const id = requestId(row);
                const st = requestStatus(row);
                const statusDate = decisionDate(row, st);
                const fundraiser = fundraiserFromRow(row);
                const fundraiserId = fundraiserIdFromRow(row);

                const fundraiserName =
                  nameOf(fundraiser) ||
                  String(
                    deepValue(row, [
                      "fundraiser_name",
                      "display_name",
                      "user_name",
                    ]) ?? ""
                  );

                const fundraiserEmail =
                  fundraiser?.email ||
                  fundraiser?.user_email ||
                  deepValue(row, [
                    "fundraiser_email",
                    "email",
                    "user_email",
                  ]);

                const rowCurrency = String(
                  deepValue(row, [
                    "currency",
                    "currency_code",
                    "currency_symbol",
                  ]) ?? "$"
                );

                const amount = deepValue(row, [
                  "amount",
                  "withdrawal_amount",
                  "requested_amount",
                ]);

                const method = deepValue(row, [
                  "method",
                  "payment_method",
                  "payout_method",
                  "withdrawal_method",
                ]);

                const date = deepValue(row, [
                  "created_at",
                  "date_created",
                  "requested_at",
                  "request_date",
                  "date",
                ]);

                const canReview = [
                  "pending",
                  "review",
                  "submitted",
                  "processing",
                ].includes(st);

                return (
                  <TableRow
                    key={`${id || "request"}-${
                      fundraiserId || "fundraiser"
                    }-${index}`}
                  >
                    <TableCell>#{id || "—"}</TableCell>

                    <TableCell>
                      <div className="font-medium">
                        {fundraiserName ||
                          (fundraiserId
                            ? `Fundraiser #${fundraiserId}`
                            : "—")}
                      </div>

                      <div className="text-xs text-darklink">
                        {fundraiserEmail || "—"}
                      </div>
                    </TableCell>

                    <TableCell className="font-medium">
                      {money(amount ?? 0, rowCurrency)}
                    </TableCell>

                    <TableCell>{String(method ?? "—")}</TableCell>

                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Badge variant={statusVariant(st)}>{st}</Badge>

                        {["approved", "declined", "rejected"].includes(st) &&
                          statusDate && (
                            <button
                              type="button"
                              title={`${
                                st === "approved" ? "Approved" : "Declined"
                              }: ${fmtDateTime(statusDate)}`}
                              aria-label={`${
                                st === "approved" ? "Approved" : "Declined"
                              } on ${fmtDateTime(statusDate)}`}
                              className="flex h-5 w-5 items-center justify-center rounded-full border border-ld text-xs font-semibold text-darklink hover:bg-lightgray"
                            >
                              i
                            </button>
                          )}
                      </div>
                    </TableCell>

                    <TableCell>{fmtDate(date)}</TableCell>

                    <TableCell className="text-right">
                      {canReview ? (
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-success"
                            disabled={busy === id}
                            onClick={() => void updateStatus(row, "approve")}
                          >
                            <Icon icon="solar:check-circle-line-duotone" />
                            Approve
                          </Button>

                          <Button
                            size="sm"
                            variant="outline"
                            className="text-error"
                            disabled={busy === id}
                            onClick={() => void updateStatus(row, "decline")}
                          >
                            <Icon icon="solar:close-circle-line-duotone" />
                            Decline
                          </Button>
                        </div>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <ListPagination
        page={page}
        totalPages={totalPages}
        totalRecords={visibleRows.length}
        pageSize={10}
        onPageChange={setPage}
      />
    </CardBox>
  );
}