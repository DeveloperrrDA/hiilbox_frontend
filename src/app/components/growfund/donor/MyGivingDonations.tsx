"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { Icon } from "@iconify/react";
import CardBox from "@/app/components/shared/CardBox";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";
import {
  currentUserId,
  dashboardApi,
  dashboardRows,
} from "@/lib/dashboard/api";
import DonationDetailsModal, {
  donationAmount,
  donationCampaign,
  donationDate,
  donationImage,
  donationStatus,
} from "./DonationDetailsModal";
import { Button } from "@/components/ui/button";

function amountToCents(d: any): number {
  const raw = donationAmount(d);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) : 0;
}

function formatDollarsFromCents(cents: number): string {
  const safe = Math.max(0, cents) / 100;
  return (
    "$" +
    safe.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function parseRowDate(d: any): Date | null {
  const raw = d?.created_at ?? d?.date_created ?? d?.date ?? d?.created;
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const dt = new Date(str + "T00:00:00");
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const dt = new Date(normalized);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function getStatusPillVisual(statusLabel: string): {
  icon: string;
  className: string;
} {
  const s = statusLabel.toLowerCase();
  if (s === "completed") {
    return {
      icon: "solar:check-circle-outline",
      className:
        "border-[#bbf7d0] bg-[#dcfce7] text-[#166534] [.dark_&]:border-[#22c55e]/30 [.dark_&]:bg-[#22c55e]/15 [.dark_&]:text-[#4ade80]",
    };
  }
  if (s === "pending") {
    return {
      icon: "solar:clock-circle-outline",
      className:
        "border-[#fde68a] bg-[#fef3c7] text-[#b45309] [.dark_&]:border-[#f59e0b]/30 [.dark_&]:bg-[#f59e0b]/15 [.dark_&]:text-[#fbbf24]",
    };
  }
  if (s === "failed") {
    return {
      icon: "solar:close-circle-outline",
      className:
        "border-[#fecaca] bg-[#fee2e2] text-[#dc2626] [.dark_&]:border-[#ef4444]/30 [.dark_&]:bg-[#ef4444]/15 [.dark_&]:text-[#f87171]",
    };
  }
  if (s === "cancelled") {
    return {
      icon: "solar:forbidden-circle-outline",
      className:
        "border-[#fecdd3] bg-[#ffe4e6] text-[#e11d48] [.dark_&]:border-[#f43f5e]/30 [.dark_&]:bg-[#f43f5e]/15 [.dark_&]:text-[#fb7185]",
    };
  }
  if (s === "refunded") {
    return {
      icon: "solar:restart-line-duotone",
      className:
        "border-[#bfdbfe] bg-[#dbeafe] text-[#1d4ed8] [.dark_&]:border-[#3b82f6]/30 [.dark_&]:bg-[#3b82f6]/15 [.dark_&]:text-[#60a5fa]",
    };
  }
  return {
    icon: "solar:info-circle-outline",
    className:
      "border-ld bg-lightgray text-darklink [.dark_&]:bg-darkgray [.dark_&]:text-gray-300",
  };
}

export default function MyGivingDonations() {
  const [detail, setDetail] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });
  const [page, setPage] = useState(1);

  const uid = currentUserId();

  const {
    data: rows = [],
    error: swrError,
    isLoading: loading,
    isValidating,
    mutate,
  } = useSWR<any[]>(
    ["my_giving_donations", uid],
    async () => {
      const qs = new URLSearchParams({
        scope: "my-giving",
        page: "1",
        per_page: "500",
        orderby: "id",
        order: "desc",
      });
      if (uid > 0) {
        qs.set("user_id", String(uid));
      }
      const res = await dashboardApi(`donations/paginated?${qs.toString()}`);
      return dashboardRows(res);
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load your donations."
    : "";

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

  // Date-scoped rows (used for both KPI cards and table filtering)
  const dateScopedRows = useMemo(() => {
    const startBound = queryDates.start
      ? new Date(queryDates.start + "T00:00:00")
      : null;
    const endBound = queryDates.end
      ? new Date(queryDates.end + "T23:59:59.999")
      : null;

    if (!startBound && !endBound) return rows;

    return rows.filter((d) => {
      const dt = parseRowDate(d);
      if (!dt) return false;
      if (startBound && dt < startBound) return false;
      if (endBound && dt > endBound) return false;
      return true;
    });
  }, [rows, queryDates.start, queryDates.end]);

  // Completed donations KPIs (includes donations made while logged in OR by email, even as a fundraiser)
  const stats = useMemo(() => {
    const completed = dateScopedRows.filter(
      (d) => donationStatus(d).toLowerCase() === "completed"
    );
    const totalCents = completed.reduce((sum, d) => sum + amountToCents(d), 0);
    const avgCents =
      completed.length > 0 ? Math.round(totalCents / completed.length) : 0;
    const distinctCampaigns = new Set(
      completed
        .map((d) => Number(d?.campaign_id ?? d?.campaign?.id ?? 0))
        .filter((cid) => cid > 0)
    ).size;

    return {
      totalFormatted: formatDollarsFromCents(totalCents),
      avgFormatted: formatDollarsFromCents(avgCents),
      campaignsCount: distinctCampaigns,
      completedCount: completed.length,
    };
  }, [dateScopedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().replace(/^#(?=\d+$)/, "").toLowerCase();

    return dateScopedRows.filter((d) => {
      const st = donationStatus(d).toLowerCase();
      if (statusFilter !== "all") {
        if (statusFilter === "cancelled") {
          if (st !== "cancelled" && st !== "refunded") return false;
        } else if (st !== statusFilter) {
          return false;
        }
      }

      if (q) {
        const hay = [
          String(d?.id ?? ""),
          String(d?.uid ?? ""),
          String(d?.transaction_id ?? ""),
          donationCampaign(d),
          st,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [dateScopedRows, statusFilter, search]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, queryDates.start, queryDates.end]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / 10));
  const visibleRows = useMemo(
    () => filteredRows.slice((page - 1) * 10, page * 10),
    [filteredRows, page]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-semibold">My Donations</h2>
          {isValidating && !loading && (
            <span className="text-xs text-primary animate-pulse">
              Syncing...
            </span>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isValidating}
          onClick={() => void mutate()}
        >
          <Icon
            icon="solar:refresh-line-duotone"
            className={isValidating && !loading ? "animate-spin" : ""}
          />
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[
          ["Total Donated", stats.totalFormatted],
          ["Average Donation", stats.avgFormatted],
          ["Donated Campaigns", stats.campaignsCount.toLocaleString()],
          ["Total Donations", stats.completedCount.toLocaleString()],
        ].map(([label, val]) => (
          <CardBox key={String(label)}>
            <p className="text-sm text-darklink">{label}</p>
            <h3 className="mt-3 text-2xl font-semibold tabular-nums">
              {loading ? "…" : val}
            </h3>
          </CardBox>
        ))}
      </div>

      {error && (
        <div className="rounded border border-error/30 bg-lighterror p-3 text-sm text-error">
          {error}
        </div>
      )}

      <CardBox>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h3 className="font-semibold">Donation history</h3>

          <div className="grid gap-2 sm:grid-cols-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search campaign or #ID..."
              className="rounded-md border border-ld bg-transparent px-3 py-2 text-sm"
            />

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-md border border-ld bg-transparent px-3 py-2 text-sm"
            >
              <option value="all">All statuses</option>
              <option value="completed">Completed</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled / Refunded</option>
            </select>

            <DatePresetSelect
              value={dateRange}
              onChange={(next) => {
                setDateRange(next);
                if (next === "all") {
                  setStartDate("");
                  setEndDate("");
                }
              }}
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={setStartDate}
              onEndDateChange={setEndDate}
            />
          </div>
        </div>

        <div className="mt-4 divide-y divide-ld">
          {loading ? (
            <div className="py-10 text-center text-sm text-darklink">
              Loading your donations…
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="py-10 text-center text-sm text-darklink">
              No personal donations found for this period.
            </div>
          ) : (
            visibleRows.map((d, i) => {
              const statusLabel = donationStatus(d);
              const pill = getStatusPillVisual(statusLabel);
              const img = donationImage(d);
              const amtCents = amountToCents(d);

              return (
                <div
                  key={String(d?.id ?? d?.uid ?? i)}
                  className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {img ? (
                      <img
                        src={img}
                        alt=""
                        className="h-12 w-12 shrink-0 rounded-md object-cover"
                      />
                    ) : (
                      <span className="h-12 w-12 shrink-0 rounded-md bg-lightgray dark:bg-gray-800" />
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="truncate">{donationCampaign(d)}</b>
                        {Boolean(d?.is_anonymous) && (
                          <span className="rounded bg-lightgray px-2 py-0.5 text-[11px] font-medium text-darklink dark:bg-gray-800">
                            Anonymous
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-darklink">
                        <span>{donationDate(d)}</span>
                        <span>·</span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${pill.className}`}
                        >
                          <Icon icon={pill.icon} className="text-xs" />
                          {statusLabel}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 sm:justify-end">
                    <b className="tabular-nums">
                      {formatDollarsFromCents(amtCents)}
                    </b>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDetail(d)}
                    >
                      View Details
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {!loading && filteredRows.length > 10 && (
          <ListPagination
            page={page}
            totalPages={totalPages}
            totalRecords={filteredRows.length}
            pageSize={10}
            recordLabel="donations"
            onPageChange={setPage}
          />
        )}
      </CardBox>

      {detail && (
        <DonationDetailsModal
          donation={detail}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}