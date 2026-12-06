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

const USD_SIGN = String.fromCharCode(36);

interface FundraiserDonorsBundle {
  rows: any[];
  donations: any[] | null;
  campaigns: any[] | null;
}

interface ClientDonorAgg {
  key: string;
  id: number;
  donor_id: number;
  first_name: string;
  last_name: string;
  display_name: string;
  email: string;
  phone: string;
  is_anonymous: boolean;
  is_guest: boolean;
  donations_count: number;
  total_net_micro5: number;
  currency: string;
  latest_ts: number;
  latest_id: number;
  latest_donation: {
    net_micro5: number;
    currency: string;
    date: string;
  };
  date_created: string;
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

function dollarsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 5);
}

function getCurrencyPrefix(rawCurrency?: unknown): string {
  const trimmed = String(rawCurrency ?? USD_SIGN).trim();
  if (
    !trimmed ||
    trimmed === USD_SIGN ||
    trimmed.toUpperCase() === "USD" ||
    trimmed.toUpperCase() === "US" + USD_SIGN
  ) {
    return USD_SIGN;
  }
  if (/^[A-Z]{3}$/i.test(trimmed)) {
    try {
      const parts = new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: trimmed.toUpperCase(),
      }).formatToParts(0);
      const sym = parts.find((p) => p.type === "currency")?.value;
      if (sym) return /^[A-Z]{2,3}$/i.test(sym) ? sym + " " : sym;
    } catch {
      return trimmed.toUpperCase() + " ";
    }
  }
  return trimmed;
}

function formatMicro5Money(micro5: number, rawCurrency?: unknown): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return (
    getCurrencyPrefix(rawCurrency) + whole.toLocaleString("en-US") + "." + frac
  );
}

/* -------------------------------------------------------------------------- */
/*                          Donor & Date Helpers                              */
/* -------------------------------------------------------------------------- */

function isAnonymousRow(r: any): boolean {
  const v = r?.is_anonymous ?? r?.anonymous;
  return (
    v === true ||
    v === 1 ||
    String(v ?? "").trim().toLowerCase() === "true" ||
    String(v ?? "").trim() === "1"
  );
}

function idOf(r: any): number {
  if (isAnonymousRow(r)) return 0;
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
  if (isAnonymousRow(r)) return "Anonymous";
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
  if (isAnonymousRow(r)) return "Anonymous";
  const raw = String(
    r?.first_name || nameOf(r) || (donorId > 0 ? `Donor #${donorId}` : "Guest")
  ).trim();
  return raw.split(/\s+/)[0] || "Guest";
}

function countOf(r: any): number {
  return Number(
    r?.donations_count ??
      r?.donation_count ??
      r?.total_donations ??
      r?.donations?.length ??
      0
  );
}

function totalNetMicro5Of(r: any): number {
  if (typeof r?.total_net_micro5 === "number") {
    return r.total_net_micro5;
  }
  if (
    typeof r?.total_given_exact === "string" &&
    r.total_given_exact.trim() !== ""
  ) {
    return dollarsToMicro5(r.total_given_exact);
  }
  return dollarsToMicro5(
    r?.total_given ??
      r?.total_donated ??
      r?.donation_total ??
      r?.total_amount ??
      0
  );
}

function latestOf(r: any) {
  return (
    r?.latest_donation ??
    r?.last_donation ??
    r?.latest_donation_amount ??
    r?.last_donation_amount
  );
}

function createdOf(r: any) {
  return (
    r?.date_created ??
    r?.joined_at ??
    r?.created_at ??
    r?.registered_at ??
    r?.user_registered
  );
}

function parseLocalDate(raw: unknown): Date | null {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(str + "T00:00:00");
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmtDate(v: any): string {
  const d = parseLocalDate(v);
  if (!d) {
    const fallback = String(v ?? "").trim();
    return fallback || "—";
  }
  return d.toLocaleDateString();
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

  // Single session SWR fetch: campaign & date filters run in 0ms in memory
  const {
    data: bundle,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR<FundraiserDonorsBundle>(
    ["fundraiser_donors_bundle"],
    async (): Promise<FundraiserDonorsBundle> => {
      const token = localStorage.getItem("access_token") || "";
      if (!token) {
        throw new Error("Please sign in to view your donors.");
      }

      const res = await fetch("/api/dashboard/fundraiser-donors", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const json: any = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.message || "Unable to load donors.");
      }

      return {
        rows: Array.isArray(json?.data) ? (json.data as any[]) : [],
        donations: Array.isArray(json?.donations)
          ? (json.donations as any[])
          : null,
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

  const campaigns = cachedCampaigns;
  const loading = isLoading;
  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load donors."
    : "";

  const allowedCampaignIds = useMemo(
    () =>
      new Set<number>(
        campaigns
          .map((c: any) => Number(c?.id ?? 0))
          .filter((id: number) => Number.isSafeInteger(id) && id > 0)
      ),
    [campaigns]
  );

  // 0ms client-side aggregation by campaign & date range from sanitized donation events
  const periodDonors: any[] = useMemo(() => {
    if (!bundle) return [];

    if (!Array.isArray(bundle.donations)) {
      return bundle.rows;
    }

    if (bundle.donations.length === 0) return [];

    const startBoundMs = queryDates.start
      ? new Date(queryDates.start + "T00:00:00").getTime()
      : null;
    const endBoundMs = queryDates.end
      ? new Date(queryDates.end + "T23:59:59.999").getTime()
      : null;
    const wantedCampId = campaignFilter ? Number(campaignFilter) : 0;

    const groups = new Map<string, ClientDonorAgg>();
    const seenDonations = new Set<string>();

    for (let i = 0; i < bundle.donations.length; i += 1) {
      const ev = bundle.donations[i];
      const cid = Number(ev?.campaign_id ?? 0);
      if (cid <= 0) continue;
      if (allowedCampaignIds.size > 0 && !allowedCampaignIds.has(cid)) continue;
      if (wantedCampId > 0 && cid !== wantedCampId) continue;

      const dt = parseLocalDate(ev?.created_at);
      const ts = dt ? dt.getTime() : 0;

      if (startBoundMs !== null || endBoundMs !== null) {
        if (!dt) continue;
        if (startBoundMs !== null && ts < startBoundMs) continue;
        if (endBoundMs !== null && ts > endBoundMs) continue;
      }

      const dKey = String(ev?.donation_key || ev?.donation_id || i);
      if (seenDonations.has(dKey)) continue;
      seenDonations.add(dKey);

      const netMicro5 =
        typeof ev?.net_amount_exact === "string" && ev.net_amount_exact
          ? dollarsToMicro5(ev.net_amount_exact)
          : dollarsToMicro5(ev?.net_amount ?? 0);

      const anon = isAnonymousRow(ev);
      const donorId = anon ? 0 : Number(ev?.donor_id ?? 0);
      const groupKey = anon
        ? "anon:" + dKey
        : String(
            ev?.donor_key ||
              (donorId > 0
                ? "id:" + String(donorId)
                : ev?.email
                  ? "email:" + String(ev.email).toLowerCase()
                  : "guest:" + dKey)
          );

      const currency = String(ev?.currency || "USD");
      const createdRaw = String(ev?.created_at || "");
      const accountCreated = String(ev?.date_created || createdRaw);
      const donationIdNum = Number(ev?.donation_id ?? 0);

      const existing = groups.get(groupKey);
      if (!existing) {
        groups.set(groupKey, {
          key: groupKey,
          id: donorId,
          donor_id: donorId,
          first_name: anon ? "Anonymous" : String(ev?.first_name || ""),
          last_name: anon ? "" : String(ev?.last_name || ""),
          display_name: anon ? "Anonymous" : String(ev?.display_name || ""),
          email: anon ? "" : String(ev?.email || ""),
          phone: anon ? "" : String(ev?.phone || ""),
          is_anonymous: anon,
          is_guest: !anon && donorId === 0,
          donations_count: 1,
          total_net_micro5: netMicro5,
          currency,
          latest_ts: ts,
          latest_id: donationIdNum,
          latest_donation: {
            net_micro5: netMicro5,
            currency,
            date: createdRaw,
          },
          date_created: anon ? createdRaw : accountCreated,
        });
        continue;
      }

      const isNewer =
        ts > existing.latest_ts ||
        (ts === existing.latest_ts && donationIdNum > existing.latest_id);
      const mergedId = existing.id > 0 ? existing.id : donorId;

      groups.set(groupKey, {
        ...existing,
        id: mergedId,
        donor_id: mergedId,
        is_guest: mergedId === 0,
        first_name: existing.first_name || String(ev?.first_name || ""),
        last_name: existing.last_name || String(ev?.last_name || ""),
        display_name: existing.display_name || String(ev?.display_name || ""),
        email: existing.email || String(ev?.email || ""),
        phone: existing.phone || String(ev?.phone || ""),
        donations_count: existing.donations_count + 1,
        total_net_micro5: existing.total_net_micro5 + netMicro5,
        latest_ts: isNewer ? ts : existing.latest_ts,
        latest_id: isNewer ? donationIdNum : existing.latest_id,
        latest_donation: isNewer
          ? {
              net_micro5: netMicro5,
              currency,
              date: createdRaw,
            }
          : existing.latest_donation,
        date_created: existing.date_created || accountCreated,
      });
    }

    return Array.from(groups.values()).sort(
      (a, b) =>
        b.total_net_micro5 - a.total_net_micro5 ||
        b.donations_count - a.donations_count ||
        b.latest_ts - a.latest_ts
    );
  }, [
    bundle,
    allowedCampaignIds,
    campaignFilter,
    queryDates.start,
    queryDates.end,
  ]);

  const filteredRows = useMemo(() => {
    const q = debouncedSearch.toLowerCase();
    if (!q) return periodDonors;

    return periodDonors.filter((r: any) => {
      if (isAnonymousRow(r)) {
        return "anonymous".includes(q);
      }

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
  }, [periodDonors, debouncedSearch]);

  useEffect(() => {
    setPage(1);
  }, [campaignFilter, debouncedSearch, queryDates.start, queryDates.end]);

  const pages = Math.max(1, Math.ceil(filteredRows.length / 10));

  useEffect(() => {
    setPage((cur) => Math.min(cur, pages));
  }, [pages]);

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
            People with completed donations to campaigns where you are listed as
            the fundraiser.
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
              {campaigns.find((c: any) => String(c.id) === campaignFilter)
                ?.title || `Campaign #${campaignFilter}`}{" "}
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
                const anon = isAnonymousRow(r);
                const donorId = idOf(r);
                const l = latestOf(r);
                const shortName = displayShortName(r, donorId);
                const rowCurrency = r?.currency || USD_SIGN;

                let latestText = "—";
                if (l && typeof l === "object") {
                  const latestMicro5 =
                    typeof l.net_micro5 === "number"
                      ? l.net_micro5
                      : typeof l.net_amount_exact === "string" &&
                          l.net_amount_exact
                        ? dollarsToMicro5(l.net_amount_exact)
                        : dollarsToMicro5(l.amount ?? 0);
                  latestText = `${formatMicro5Money(
                    latestMicro5,
                    l.currency || rowCurrency
                  )} · ${fmtDate(l.date || l.created_at)}`;
                } else if (l != null) {
                  latestText = formatMicro5Money(
                    dollarsToMicro5(l),
                    rowCurrency
                  );
                }

                return (
                  <TableRow
                    key={
                      r?.key ||
                      (donorId > 0
                        ? `donor-${donorId}`
                        : `guest-${r?.email || i}`)
                    }
                  >
                    <TableCell className="font-medium tabular-nums">
                      {!anon && donorId > 0 ? `#${donorId}` : "—"}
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
                          {!anon && donorId > 0 ? (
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
                            {anon
                              ? "Anonymous donor"
                              : `${r?.email || r?.user_email || "—"}${
                                  r?.phone ? ` · ${r.phone}` : ""
                                }`}
                          </div>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="tabular-nums">
                      {countOf(r).toLocaleString()}
                    </TableCell>

                    <TableCell className="font-medium tabular-nums text-success">
                      {formatMicro5Money(totalNetMicro5Of(r), rowCurrency)}
                    </TableCell>

                    <TableCell className="tabular-nums">{latestText}</TableCell>

                    <TableCell>{fmtDate(createdOf(r))}</TableCell>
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