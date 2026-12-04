"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import CardBox from "@/app/components/shared/CardBox";
import ColumnVisibilityControl from "@/app/components/growfund/shared/ColumnVisibilityControl";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Icon } from "@iconify/react";
import useSWR from "swr";

function idOf(r: any): number {
  const n = Number(
    r?.donor?.id ??
      r?.donor?.ID ??
      r?.donor?.user_id ??
      r?.user?.id ??
      r?.user?.ID ??
      r?.user?.user_id ??
      r?.donor_id ??
      r?.user_id ??
      r?.id ??
      0
  );
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function nameOf(r: any): string {
  return (
    [r?.first_name, r?.last_name].filter(Boolean).join(" ") ||
    r?.display_name ||
    r?.name ||
    r?.username ||
    r?.user_login ||
    ""
  );
}

function displayShortName(r: any, donorId: number): string {
  if (r?.is_anonymous) return "Anonymous";
  const raw = String(
    r?.first_name || nameOf(r) || (donorId > 0 ? `Donor #${donorId}` : "Guest")
  ).trim();
  return raw.split(/\s+/)[0] || "Guest";
}

function count(r: any): number {
  return Number(
    r?.donations_count ??
      r?.donation_count ??
      r?.total_donations ??
      r?.donations?.length ??
      0
  );
}

function total(r: any): number {
  return Number(
    r?.total_given ??
      r?.total_donated ??
      r?.donation_total ??
      r?.total_amount ??
      0
  );
}

function latest(r: any) {
  return (
    r?.latest_donation ??
    r?.last_donation ??
    r?.latest_donation_amount ??
    r?.last_donation_amount
  );
}

function created(r: any) {
  return (
    r?.date_created ??
    r?.joined_at ??
    r?.created_at ??
    r?.registered_at ??
    r?.user_registered
  );
}

function fmtDate(v: any): string {
  if (!v) return "—";
  const str = String(v).trim();
  if (!str) return "—";
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const d = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? `${normalized}T00:00:00` : normalized
  );
  return Number.isNaN(d.getTime()) ? str : d.toLocaleDateString();
}

function money(v: any, currency: any = "$ "): string {
  const n = Number(v ?? 0);
  const c = String(currency || "");
  if (/^[A-Z]{3}$/.test(c)) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: c,
      }).format(n);
    } catch {
      // Fallback below
    }
  }
  return `${c || "$ "}${n.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function normalizeIdSearch(raw: string): string {
  const trimmed = raw.trim();
  return /^#\d+$/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

export default function FundraiserDonors() {
  const [campaignFilter, setCampaignFilter] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [cachedCampaigns, setCachedCampaigns] = useState<any[]>([]);

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  const [page, setPage] = useState(1);

  // Debounce search by 250ms (instant clear)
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

  const swrKey = useMemo(
    () =>
      [
        "fundraiser_donors",
        campaignFilter,
        queryDates.start,
        queryDates.end,
      ] as const,
    [campaignFilter, queryDates.start, queryDates.end]
  );

  const {
    data: bundle,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR(
    swrKey,
    async ([, selectedCampaign, currentStart, currentEnd]) => {
      const token = localStorage.getItem("access_token") || "";
      const q = new URLSearchParams();
      if (currentStart) q.set("start_date", currentStart);
      if (currentEnd) q.set("end_date", currentEnd);
      if (selectedCampaign) q.set("campaign_id", selectedCampaign);

      const res = await fetch(
        `/api/dashboard/fundraiser-donors${q.toString() ? `?${q.toString()}` : ""}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }
      );
      const json: any = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.message || "Unable to load donors.");
      }

      return {
        rows: (Array.isArray(json?.data) ? json.data : []) as any[],
        campaigns: Array.isArray(json?.campaigns)
          ? (json.campaigns as any[])
          : null,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  // Sync owned campaigns returned from `/api/dashboard/fundraiser-donors` (or fallback once if omitted)
  useEffect(() => {
    if (bundle?.campaigns) {
      setCachedCampaigns(bundle.campaigns);
      return;
    }
    if (bundle && bundle.campaigns === null && cachedCampaigns.length === 0) {
      const token = localStorage.getItem("access_token") || "";
      fetch("/api/dashboard/campaigns", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      })
        .then((r) => r.json())
        .then((x: any) => {
          if (Array.isArray(x?.data)) setCachedCampaigns(x.data);
        })
        .catch(() => {});
    }
  }, [bundle, cachedCampaigns.length]);

  const rows: any[] = bundle?.rows || [];
  const campaigns = cachedCampaigns;
  const loading = isLoading;
  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load donors."
    : "";

  const filteredRows = useMemo(() => {
    const q = debouncedSearch.toLowerCase();
    if (!q) return rows;

    return rows.filter((r: any) => {
      const donorId = idOf(r);
      const haystack = [
        donorId > 0 ? String(donorId) : "",
        nameOf(r),
        r?.email,
        r?.user_email,
        r?.phone,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [rows, debouncedSearch]);

  useEffect(() => {
    setPage(1);
  }, [campaignFilter, debouncedSearch, queryDates.start, queryDates.end]);

  const pages = Math.max(1, Math.ceil(filteredRows.length / 10));
  const visible = useMemo(
    () => filteredRows.slice((page - 1) * 10, page * 10),
    [filteredRows, page]
  );

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);

  return (
    <CardBox className="w-full !max-w-none">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Donors</h5>
            {isValidating && !loading && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-darklink">
            People with completed donations to your campaigns during the
            selected period.
          </p>
        </div>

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
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_220px_240px]">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search donor name, email, phone or #ID..."
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />

        <select
          value={campaignFilter}
          onChange={(e) => setCampaignFilter(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="">All Campaigns</option>

          {campaigns.map((c: any) => (
            <option key={c.id} value={c.id}>
              {c.title || `Campaign #${c.id}`}
            </option>
          ))}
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

      {(search.trim() || campaignFilter || hasDateFilter) && (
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

          {campaignFilter && (
            <button
              type="button"
              onClick={() => setCampaignFilter("")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Campaign:{" "}
              {campaigns.find(
                (c: any) => String(c.id) === campaignFilter
              )?.title || `Campaign #${campaignFilter}`}{" "}
              ×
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
              setCampaignFilter("");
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
        <div className="mt-4 rounded-md bg-lighterror px-4 py-3 text-sm text-error">
          {error}
        </div>
      )}

      <div className="mt-4 flex justify-end">
        <ColumnVisibilityControl
          tableClass="fundraiser-donors-table"
          columns={[
            "ID",
            "Donor Details",
            "Donations",
            "Total Given",
            "Latest Donation",
            "Date Created",
          ]}
        />
      </div>

      <div className="mt-5 overflow-x-auto">
        <Table className="fundraiser-donors-table">
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Donor Details</TableHead>
              <TableHead>Donations</TableHead>
              <TableHead>Total Given</TableHead>
              <TableHead>Latest Donation</TableHead>
              <TableHead>Date Created</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-darklink"
                >
                  Loading donors…
                </TableCell>
              </TableRow>
            ) : visible.length ? (
              visible.map((r: any, i: number) => {
                const donorId = idOf(r);
                const l = latest(r);
                const shortName = displayShortName(r, donorId);

                return (
                  <TableRow
                    key={
                      donorId > 0
                        ? `donor-${donorId}`
                        : `guest-${r?.email || i}`
                    }
                  >
                    <TableCell className="font-medium">
                      {donorId > 0 ? `#${donorId}` : "—"}
                    </TableCell>

                    <TableCell>
                      <div className="flex items-start gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lightprimary text-primary">
                          <Icon
                            icon="solar:user-rounded-line-duotone"
                            height={18}
                          />
                        </span>

                        <div>
                          {donorId > 0 ? (
                            <Link
                              href={`/dashboard/donors/${donorId}`}
                              className="font-medium hover:text-primary"
                            >
                              {shortName}
                            </Link>
                          ) : (
                            <span className="font-medium">{shortName}</span>
                          )}

                          <div className="text-xs text-darklink">
                            {r?.is_anonymous
                              ? "Anonymous donor"
                              : `${r?.email || r?.user_email || "—"}${
                                  r?.phone ? ` · ${r.phone}` : ""
                                }`}
                          </div>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="tabular-nums">{count(r)}</TableCell>

                    <TableCell className="tabular-nums">
                      {money(total(r), r?.currency || "$ ")}
                    </TableCell>

                    <TableCell className="tabular-nums">
                      {l && typeof l === "object"
                        ? `${money(
                            l.amount,
                            l.currency || r?.currency || "$ "
                          )} · ${fmtDate(l.date || l.created_at)}`
                        : l != null
                          ? money(l, r?.currency || "$ ")
                          : "—"}
                    </TableCell>

                    <TableCell>{fmtDate(created(r))}</TableCell>
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-darklink"
                >
                  No donors found for this period.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <ListPagination
        page={page}
        totalPages={pages}
        totalRecords={filteredRows.length}
        pageSize={10}
        recordLabel="donors"
        onPageChange={setPage}
      />
    </CardBox>
  );
}