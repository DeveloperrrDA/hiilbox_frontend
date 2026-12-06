"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { Icon } from "@iconify/react";

import CardBox from "@/app/components/shared/CardBox";
import ColumnVisibilityControl from "@/app/components/growfund/shared/ColumnVisibilityControl";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import DonationDetailsModal from "@/app/components/growfund/donor/DonationDetailsModal";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import {
  currentUserId,
  dashboardApi,
  dashboardRows,
} from "@/lib/dashboard/api";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";
import { campaignImage } from "@/lib/dashboard/campaignMedia";

const COMPLETED_SET = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_SET = new Set([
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

function val(d: any, ...keys: string[]) {
  for (const k of keys) {
    const v = d?.[k];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return v;
    }
  }
  return undefined;
}

function parseJsonObj(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? parsed
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
  return typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, any>)
    : null;
}

function rawDate(d: any) {
  return val(d, "created_at", "date_created", "date", "created");
}

function parseLocalDate(raw: unknown): Date | null {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const dt = new Date(`${str}T00:00:00`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const dt = new Date(normalized);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function donationId(d: any): number {
  const n = Number(val(d, "id", "donation_id") ?? 0);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function normalizeStatus(d: any): string {
  const raw = String(val(d, "status", "donation_status") ?? "")
    .trim()
    .toLowerCase();
  const pay = String(val(d, "payment_status", "order_status") ?? "")
    .trim()
    .toLowerCase();

  if (raw === "refunded" || pay === "refunded") return "refunded";
  if (
    raw === "cancelled" ||
    raw === "canceled" ||
    pay === "cancelled" ||
    pay === "canceled"
  ) {
    return "cancelled";
  }
  if (
    raw === "failed" ||
    raw === "declined" ||
    raw === "rejected" ||
    pay === "failed" ||
    pay === "declined" ||
    pay === "rejected"
  ) {
    return "failed";
  }
  if (pay && NON_COMPLETED_SET.has(pay)) return "pending";
  if ((raw && COMPLETED_SET.has(raw)) || (pay && COMPLETED_SET.has(pay))) {
    return "completed";
  }
  if (
    raw === "pending" ||
    raw === "processing" ||
    raw === "on-hold" ||
    raw === "unpaid"
  ) {
    return "pending";
  }
  return raw || pay || "pending";
}

function getStatusPillVisual(status: string): {
  label: string;
  icon: string;
  className: string;
} {
  if (status === "completed") {
    return {
      label: "Completed",
      icon: "solar:check-circle-outline",
      className:
        "border-[#bbf7d0] bg-[#dcfce7] text-[#166534] [.dark_&]:border-[#22c55e]/30 [.dark_&]:bg-[#22c55e]/15 [.dark_&]:text-[#4ade80]",
    };
  }
  if (status === "pending") {
    return {
      label: "Pending",
      icon: "solar:clock-circle-outline",
      className:
        "border-[#fde68a] bg-[#fef3c7] text-[#b45309] [.dark_&]:border-[#f59e0b]/30 [.dark_&]:bg-[#f59e0b]/15 [.dark_&]:text-[#fbbf24]",
    };
  }
  if (status === "failed") {
    return {
      label: "Failed",
      icon: "solar:close-circle-outline",
      className:
        "border-[#fecaca] bg-[#fee2e2] text-[#dc2626] [.dark_&]:border-[#ef4444]/30 [.dark_&]:bg-[#ef4444]/15 [.dark_&]:text-[#f87171]",
    };
  }
  if (status === "cancelled") {
    return {
      label: "Cancelled",
      icon: "solar:forbidden-circle-outline",
      className:
        "border-[#fecdd3] bg-[#ffe4e6] text-[#e11d48] [.dark_&]:border-[#f43f5e]/30 [.dark_&]:bg-[#f43f5e]/15 [.dark_&]:text-[#fb7185]",
    };
  }
  if (status === "refunded") {
    return {
      label: "Refunded",
      icon: "solar:restart-line-duotone",
      className:
        "border-[#bfdbfe] bg-[#dbeafe] text-[#1d4ed8] [.dark_&]:border-[#3b82f6]/30 [.dark_&]:bg-[#3b82f6]/15 [.dark_&]:text-[#60a5fa]",
    };
  }
  return {
    label: status.charAt(0).toUpperCase() + status.slice(1),
    icon: "solar:info-circle-outline",
    className:
      "border-ld bg-lightgray text-darklink [.dark_&]:bg-darkgray [.dark_&]:text-gray-300",
  };
}

function amountToCents(d: any): number {
  const n = Number(
    val(d, "amount", "donation_amount", "total", "gross_amount") ?? 0
  );
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}

function formatCents(cents: number): string {
  const safe = Math.max(0, cents) / 100;
  return `$${safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function campaignTitleOf(d: any): string {
  const camp = parseJsonObj(d?.campaign) ?? d?.campaign;
  const cid = val(d, "campaign_id") ?? camp?.id;
  return String(
    camp?.title ||
      val(d, "campaign_title", "title") ||
      `Campaign #${cid ?? "—"}`
  );
}

function normalizeIdSearch(raw: string): string {
  const trimmed = raw.trim();
  return /^#\d+$/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

export default function DonorDonations() {
  const [uid, setUid] = useState<number>(0);
  const [idChecked, setIdChecked] = useState(false);

  const [busy, setBusy] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [detail, setDetail] = useState<any>(null);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  const [page, setPage] = useState(1);

  // Resolve donor ID safely on client (with `/api/dashboard/me` fallback if localStorage was cold)
  useEffect(() => {
    const localId = currentUserId();
    if (localId > 0) {
      setUid(localId);
      setIdChecked(true);
      return;
    }

    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("access_token") || ""
        : "";
    if (!token) {
      setIdChecked(true);
      return;
    }

    let cancelled = false;
    fetch("/api/dashboard/me", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: any) => {
        if (cancelled) return;
        const resolved = Number(json?.data?.id ?? 0);
        if (resolved > 0) setUid(resolved);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIdChecked(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Debounce search by 200ms (instant clear)
  useEffect(() => {
    const cleaned = normalizeIdSearch(search);
    if (!cleaned) {
      setDebouncedSearch("");
      return;
    }
    const timer = setTimeout(() => setDebouncedSearch(cleaned), 200);
    return () => clearTimeout(timer);
  }, [search]);

  const {
    data: rows = [],
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR<any[]>(
    uid > 0 ? (["donor_user_donations", uid] as const) : null,
    async ([, donorId]) => {
      const data = await dashboardApi(
        `donor/${donorId}/donations?page=1&per_page=500&orderby=id&order=desc`
      );
      return dashboardRows(data);
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const loading = !idChecked || (uid > 0 && isLoading);
  const error =
    actionError ||
    (!uid && idChecked
      ? "Unable to identify donor."
      : swrError instanceof Error
        ? swrError.message
        : swrError
          ? "Unable to load donations."
          : "");

  // Resolve preset bounds OR wait until BOTH custom dates are chosen on the calendar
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

  const dateScopedRows = useMemo(() => {
    const startBound = queryDates.start
      ? new Date(`${queryDates.start}T00:00:00`)
      : null;
    const endBound = queryDates.end
      ? new Date(`${queryDates.end}T23:59:59.999`)
      : null;

    if (!startBound && !endBound) return rows;

    return rows.filter((d: any) => {
      const dt = parseLocalDate(rawDate(d));
      if (!dt) return false;
      if (startBound && dt < startBound) return false;
      if (endBound && dt > endBound) return false;
      return true;
    });
  }, [rows, queryDates.start, queryDates.end]);

  // Exact integer-cent KPI stats derived in 0ms from completed donations (zero synthetic fees)
  const kpiStats = useMemo(() => {
    const completed = dateScopedRows.filter(
      (d: any) => normalizeStatus(d) === "completed"
    );
    const totalCents = completed.reduce(
      (sum: number, d: any) => sum + amountToCents(d),
      0
    );
    const avgCents =
      completed.length > 0 ? Math.round(totalCents / completed.length) : 0;

    const supportedCampaignIds = new Set<number>();
    for (let i = 0; i < completed.length; i += 1) {
      const d = completed[i];
      const camp = parseJsonObj(d?.campaign) ?? d?.campaign;
      const cid = Number(val(d, "campaign_id") ?? camp?.id ?? 0);
      if (Number.isSafeInteger(cid) && cid > 0) {
        supportedCampaignIds.add(cid);
      }
    }

    return {
      totalDonations: completed.length,
      supportedCampaigns: supportedCampaignIds.size,
      totalContributions: formatCents(totalCents),
      averageContributions: formatCents(avgCents),
    };
  }, [dateScopedRows]);

  const filteredRows = useMemo(() => {
    const term = debouncedSearch.toLowerCase();

    return dateScopedRows.filter((d: any) => {
      const status = normalizeStatus(d);

      if (statusFilter !== "all") {
        if (statusFilter === "paid" || statusFilter === "completed") {
          if (status !== "completed") return false;
        } else if (statusFilter === "cancelled") {
          if (status !== "cancelled" && status !== "refunded") return false;
        } else if (status !== statusFilter) {
          return false;
        }
      }

      if (term) {
        const id = donationId(d);
        const searchable = [
          id > 0 ? String(id) : "",
          campaignTitleOf(d),
          val(d, "campaign_id"),
          val(d, "uid", "donation_uid", "transaction_id"),
          (amountToCents(d) / 100).toFixed(2),
          status,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        if (!searchable.includes(term)) {
          return false;
        }
      }

      return true;
    });
  }, [dateScopedRows, debouncedSearch, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, queryDates.start, queryDates.end]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / 10));

  useEffect(() => {
    setPage((cur) => Math.min(cur, totalPages));
  }, [totalPages]);

  const paginatedRows = useMemo(
    () => filteredRows.slice((page - 1) * 10, page * 10),
    [filteredRows, page]
  );

  async function cancelDonation(donation: any) {
    const id = donationId(donation);

    if (!id) {
      setActionError("Unable to identify this donation.");
      return;
    }

    if (normalizeStatus(donation) !== "pending") {
      setActionError("Only pending donations can be cancelled.");
      return;
    }

    if (!window.confirm("Cancel this pending donation?")) {
      return;
    }

    setBusy(id);
    setActionError("");
    setNotice("");

    try {
      const response: any = await dashboardApi(`donation/${id}/update-status`, {
        method: "POST",
        body: JSON.stringify({ action: "cancel" }),
      });

      setNotice(response?.message || "Donation cancelled.");

      // Optimistically mark row cancelled immediately, then pull fresh WP state (`bypass_d1=1`)
      await mutate(
        (prev = []) =>
          prev.map((row: any) =>
            donationId(row) === id
              ? { ...row, status: "cancelled", payment_status: "cancelled" }
              : row
          ),
        { revalidate: false }
      );

      if (uid > 0) {
        const fresh = await dashboardApi(
          `donor/${uid}/donations?page=1&per_page=500&orderby=id&order=desc&bypass_d1=1`
        );
        await mutate(dashboardRows(fresh), { revalidate: false });
      }
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to cancel donation."
      );
    } finally {
      setBusy(null);
    }
  }

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);

  return (
    <CardBox className="w-full !max-w-none">
      <div>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h5 className="card-title">My Donations</h5>
              {isValidating && !loading && (
                <span className="text-xs text-primary animate-pulse">
                  Syncing...
                </span>
              )}
            </div>

            <p className="mt-1 text-sm text-darklink">
              Your personal donation history across supported campaigns.
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={isValidating || loading}
            onClick={() => void mutate()}
          >
            <Icon
              icon="solar:refresh-line-duotone"
              className={isValidating && !loading ? "animate-spin" : ""}
            />
            Refresh
          </Button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-md border border-ld p-4">
            <p className="text-sm text-darklink">Total Donations</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {loading ? "…" : kpiStats.totalDonations.toLocaleString()}
            </p>
          </div>

          <div className="rounded-md border border-ld p-4">
            <p className="text-sm text-darklink">Supported Campaigns</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {loading ? "…" : kpiStats.supportedCampaigns.toLocaleString()}
            </p>
          </div>

          <div className="rounded-md border border-ld p-4">
            <p className="text-sm text-darklink">Total Contributions</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {loading ? "…" : kpiStats.totalContributions}
            </p>
          </div>

          <div className="rounded-md border border-ld p-4">
            <p className="text-sm text-darklink">Average Contribution</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {loading ? "…" : kpiStats.averageContributions}
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_200px_240px]">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search campaign, #ID, or amount..."
            className="rounded-md border border-ld bg-transparent px-3 py-2.5 text-sm outline-none"
          />

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-ld bg-transparent px-3 py-2.5 text-sm outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="pending">Pending</option>
            <option value="cancelled">Cancelled / Refunded</option>
            <option value="failed">Failed</option>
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

        {(search.trim() || statusFilter !== "all" || hasDateFilter) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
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

            {statusFilter !== "all" && (
              <button
                type="button"
                onClick={() => setStatusFilter("all")}
                className="rounded-full border border-ld px-3 py-1 text-xs capitalize hover:bg-lightgray"
              >
                Status: {statusFilter} ×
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
                setStatusFilter("all");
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
      </div>

      {notice && (
        <div className="mt-5 rounded-md border border-success/30 bg-lightsuccess px-4 py-3 text-sm text-success">
          {notice}
        </div>
      )}

      {error && (
        <div className="mt-5 rounded-md border border-error/30 bg-lighterror px-4 py-3 text-sm text-error">
          {error}
        </div>
      )}

      <div className="mt-4 flex justify-end">
        <ColumnVisibilityControl
          tableClass="donor-donations-table"
          columns={[
            "Donation",
            "Campaign",
            "Amount",
            "Status",
            "Date",
            "Actions",
          ]}
        />
      </div>

      <div className="mt-5 overflow-x-auto">
        <Table className="donor-donations-table">
          <TableHeader>
            <TableRow>
              <TableHead>Donation</TableHead>
              <TableHead>Campaign</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-darklink"
                >
                  Loading donations…
                </TableCell>
              </TableRow>
            ) : paginatedRows.length ? (
              paginatedRows.map((d: any, i: number) => {
                const id = donationId(d);
                const status = normalizeStatus(d);
                const pill = getStatusPillVisual(status);
                const date = parseLocalDate(rawDate(d));
                const image = campaignImage(d);
                const pending = status === "pending";

                return (
                  <TableRow key={String(id || d?.uid || i)}>
                    <TableCell className="font-medium tabular-nums">
                      #{id || "—"}
                    </TableCell>

                    <TableCell>
                      <div className="flex items-center gap-3">
                        {image ? (
                          <img
                            src={String(image)}
                            alt=""
                            className="h-10 w-10 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <span className="h-10 w-10 shrink-0 rounded-md bg-lightgray dark:bg-gray-800" />
                        )}

                        <div className="min-w-0">
                          <span className="font-medium">
                            {campaignTitleOf(d)}
                          </span>
                          {Boolean(d?.is_anonymous) && (
                            <span className="ml-2 rounded bg-lightgray px-2 py-0.5 text-[11px] font-medium text-darklink dark:bg-gray-800">
                              Anonymous
                            </span>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="font-medium tabular-nums">
                      {formatCents(amountToCents(d))}
                    </TableCell>

                    <TableCell>
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${pill.className}`}
                      >
                        <Icon icon={pill.icon} className="shrink-0 text-sm" />
                        {pill.label}
                      </span>
                    </TableCell>

                    <TableCell className="whitespace-nowrap">
                      {date ? date.toLocaleDateString() : "—"}
                    </TableCell>

                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDetail(d)}
                        >
                          View Details
                        </Button>

                        {pending && id > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-error"
                            disabled={busy === id}
                            onClick={() => void cancelDonation(d)}
                          >
                            {busy === id ? "Cancelling…" : "Cancel Donation"}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-darklink"
                >
                  No donations found for this period.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <ListPagination
        page={page}
        totalPages={totalPages}
        totalRecords={filteredRows.length}
        pageSize={10}
        recordLabel="donations"
        onPageChange={setPage}
      />

      {detail && (
        <DonationDetailsModal
          donation={detail}
          onClose={() => setDetail(null)}
        />
      )}
    </CardBox>
  );
}