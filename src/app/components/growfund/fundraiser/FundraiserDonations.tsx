"use client";

import { useRouter } from "next/navigation";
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
import { campaignImage } from "@/lib/dashboard/campaignMedia";
import { Icon } from "@iconify/react";
import useSWR from "swr";

const USD_SIGN = String.fromCharCode(36);

const COMPLETED_STATUS_SET = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_PAYMENT_SET = new Set([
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

function dollarsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 5);
}

function centsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 3);
}

function formatMicro5(micro5: number, rawCurrency?: unknown): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  const trimmed = String(rawCurrency ?? USD_SIGN).trim();
  const prefix =
    !trimmed ||
    trimmed === USD_SIGN ||
    trimmed.toUpperCase() === "USD" ||
    trimmed.toUpperCase() === "US" + USD_SIGN
      ? USD_SIGN
      : /^[A-Z]{3}$/i.test(trimmed)
        ? trimmed.toUpperCase() + " "
        : trimmed;
  return prefix + whole.toLocaleString("en-US") + "." + frac;
}

/**
 * Computes exact 5-decimal net amount strictly from checkout-recorded columns:
 * `net = max(0, amount - (gateway_fee + platform_fee))`
 */
function netAmountMicro5(r: any): number {
  if (
    typeof r?.net_amount_exact === "string" &&
    r.net_amount_exact.trim() !== ""
  ) {
    return dollarsToMicro5(r.net_amount_exact);
  }

  const hasFeeColumns =
    (r?.gateway_fee !== undefined && r?.gateway_fee !== null) ||
    (r?.platform_fee !== undefined && r?.platform_fee !== null);

  if (hasFeeColumns) {
    const grossMicro5 = dollarsToMicro5(
      r?.amount ?? r?.donation_amount ?? r?.total ?? r?.gross_amount ?? 0
    );
    const gatewayMicro5 = centsToMicro5(r?.gateway_fee);
    const platformMicro5 = centsToMicro5(r?.platform_fee);
    return Math.max(0, grossMicro5 - (gatewayMicro5 + platformMicro5));
  }

  if (r?.net_amount !== undefined && r?.net_amount !== null) {
    return dollarsToMicro5(r.net_amount);
  }

  return dollarsToMicro5(
    r?.amount ?? r?.donation_amount ?? r?.total ?? r?.gross_amount ?? 0
  );
}

/* -------------------------------------------------------------------------- */
/*                               Row Helpers                                  */
/* -------------------------------------------------------------------------- */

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

function value(r: any, ...keys: string[]) {
  for (const k of keys) {
    const v = r?.[k];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return v;
    }
  }
  return undefined;
}

function isAnonymous(r: any): boolean {
  const v = r?.is_anonymous ?? r?.anonymous;
  return (
    v === true ||
    v === 1 ||
    String(v ?? "").trim().toLowerCase() === "true" ||
    String(v ?? "").trim() === "1"
  );
}

function campaignId(r: any): number {
  const camp = parseJsonObj(r?.campaign) ?? r?.campaign;
  return Number(camp?.id ?? value(r, "campaign_id") ?? 0);
}

function rawDate(r: any): string {
  return String(
    value(r, "created_at", "date_created", "date", "created") ?? ""
  ).trim();
}

function parseLocalDate(raw: string): Date | null {
  if (!raw) return null;
  if (raw.length === 10 && raw[4] === "-" && raw[7] === "-") {
    const d = new Date(raw + "T00:00:00");
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const normalized =
    raw.includes(" ") && !raw.includes("T") ? raw.replace(" ", "T") : raw;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function dateValue(r: any): string {
  const d = parseLocalDate(rawDate(r));
  return d ? d.toLocaleDateString() : "—";
}

function donorType(r: any): "Registered" | "Guest" {
  if (isAnonymous(r)) {
    return "Guest";
  }

  const donorObj = parseJsonObj(r?.donor) ?? r?.donor;
  const userObj = parseJsonObj(r?.user) ?? r?.user;

  const explicitType =
    r?.donor_type ?? r?.user_type ?? donorObj?.type ?? userObj?.type;

  if (explicitType) {
    const normalized = String(explicitType).trim().toLowerCase();
    if (normalized === "guest" || normalized === "anonymous") {
      return "Guest";
    }
    return "Registered";
  }

  const registeredId =
    r?.user_id ??
    r?.donor_id ??
    donorObj?.id ??
    userObj?.id ??
    donorObj?.user_id ??
    userObj?.user_id;

  if (
    registeredId !== undefined &&
    registeredId !== null &&
    Number(registeredId) > 0
  ) {
    return "Registered";
  }

  return "Guest";
}

function donorFirstNameOf(r: any): string {
  if (isAnonymous(r)) return "Anonymous";
  const donor =
    parseJsonObj(r?.donor) ??
    parseJsonObj(r?.user) ??
    r?.donor ??
    r?.user ??
    {};
  const donorName =
    [donor?.first_name, donor?.last_name].filter(Boolean).join(" ") ||
    value(r, "donor_name", "name") ||
    donor?.display_name ||
    value(r, "email") ||
    "Guest";
  return (
    String(donor?.first_name || value(r, "first_name") || donorName)
      .trim()
      .split(/\s+/)[0] || "Guest"
  );
}

function effectiveStatus(r: any): string {
  const raw = String(value(r, "status", "donation_status") ?? "")
    .trim()
    .toLowerCase();
  const pay = String(value(r, "payment_status", "order_status") ?? "")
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
  if (pay && NON_COMPLETED_PAYMENT_SET.has(pay)) return "pending";
  if (
    (raw && COMPLETED_STATUS_SET.has(raw)) ||
    (pay && COMPLETED_STATUS_SET.has(pay))
  ) {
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

  const pretty = status
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return {
    label: pretty || "Unknown",
    icon: "solar:info-circle-outline",
    className:
      "border-ld bg-lightgray text-darklink [.dark_&]:bg-darkgray [.dark_&]:text-gray-300",
  };
}

function resolveCampaignImg(r: any): string {
  const viaHelper = campaignImage(r);
  if (viaHelper) return viaHelper;
  try {
    const camp = parseJsonObj(r?.campaign) ?? r?.campaign ?? {};
    let imgs = camp?.images;
    if (typeof imgs === "string" && imgs.trim().startsWith("[")) {
      imgs = JSON.parse(imgs);
    }
    if (Array.isArray(imgs) && imgs.length > 0) {
      const first = imgs[0];
      if (typeof first === "string") return first;
      return first?.sizes?.thumbnail?.url || first?.url || first?.src || "";
    }
  } catch {
    // Ignore malformed image JSON
  }
  return "";
}

function normalizeIdSearch(raw: string): string {
  const trimmed = raw.trim();
  return /^#\d+$/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

export default function FundraiserDonations() {
  const router = useRouter();
  const [campaignFilter, setCampaignFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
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

  const swrKey = useMemo(
    () =>
      [
        "fundraiser_donations",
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

      const qs = q.toString();
      const res = await fetch(
        "/api/dashboard/fundraiser-donations" + (qs ? "?" + qs : ""),
        {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
        }
      );
      const json: any = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.message || "Unable to load donations.");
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

  useEffect(() => {
    if (bundle?.campaigns) {
      setCachedCampaigns(bundle.campaigns);
      return;
    }
    if (bundle && bundle.campaigns === null && cachedCampaigns.length === 0) {
      const token = localStorage.getItem("access_token") || "";
      fetch("/api/dashboard/campaigns", {
        headers: { Authorization: "Bearer " + token },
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
      : "Unable to load donations."
    : "";

  const names = useMemo(
    () =>
      new Map(
        campaigns.map((c: any) => [
          Number(c.id),
          String(c.title || "Campaign #" + String(c.id)),
        ])
      ),
    [campaigns]
  );

  const filtered = useMemo(() => {
    const startBound = queryDates.start
      ? new Date(queryDates.start + "T00:00:00")
      : null;
    const endBound = queryDates.end
      ? new Date(queryDates.end + "T23:59:59.999")
      : null;
    const q = debouncedSearch.toLowerCase();

    return rows.filter((r: any) => {
      const cid = campaignId(r);
      if (campaignFilter && String(cid) !== campaignFilter) return false;

      const st = effectiveStatus(r);
      if (statusFilter !== "all") {
        if (statusFilter === "cancelled") {
          if (st !== "cancelled" && st !== "refunded") return false;
        } else if (st !== statusFilter) {
          return false;
        }
      }

      if (startBound || endBound) {
        const d = parseLocalDate(rawDate(r));
        if (!d) return false;
        if (startBound && d < startBound) return false;
        if (endBound && d > endBound) return false;
      }

      if (q) {
        const did = value(r, "id", "donation_id");
        const campTitle =
          r?.campaign?.title ??
          names.get(cid) ??
          "Campaign #" + String(cid || "");
        const haystack = [
          did != null ? String(did) : "",
          r?.uid,
          r?.transaction_id,
          campTitle,
          donorFirstNameOf(r),
          donorType(r),
          st,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    rows,
    campaignFilter,
    statusFilter,
    queryDates.start,
    queryDates.end,
    debouncedSearch,
    names,
  ]);

  useEffect(() => {
    setPage(1);
  }, [
    campaignFilter,
    statusFilter,
    debouncedSearch,
    queryDates.start,
    queryDates.end,
  ]);

  const pages = Math.max(1, Math.ceil(filtered.length / 10));
  const visibleRows = useMemo(
    () => filtered.slice((page - 1) * 10, page * 10),
    [filtered, page]
  );

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);

  return (
    <CardBox className="w-full !max-w-none">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Donations</h5>
            {isValidating && !loading && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-darklink">
            Donations received by your campaigns only.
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

      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_170px_220px_240px]">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search #ID, donor, or campaign..."
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="all">All statuses</option>
          <option value="completed">Completed</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled / Refunded</option>
        </select>

        <select
          value={campaignFilter}
          onChange={(e) => setCampaignFilter(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="">All Campaigns</option>
          {campaigns.map((c: any) => (
            <option key={c.id} value={c.id}>
              {c.title || "Campaign #" + String(c.id)}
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

      {(search.trim() ||
        statusFilter !== "all" ||
        campaignFilter ||
        hasDateFilter) && (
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

          {campaignFilter && (
            <button
              type="button"
              onClick={() => setCampaignFilter("")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Campaign:{" "}
              {campaigns.find((c: any) => String(c.id) === campaignFilter)
                ?.title || "Campaign #" + campaignFilter}{" "}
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
                ? "Date: " +
                  (startDate || "…") +
                  " – " +
                  (endDate || "Select end")
                : "Date: " + dateRange.replaceAll("_", " ")}{" "}
              ×
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSearch("");
              setDebouncedSearch("");
              setStatusFilter("all");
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
          tableClass="fundraiser-donations-table"
          columns={[
            "ID",
            "Campaign",
            "Donor",
            "Donor Type",
            "Amount",
            "Status",
            "Date",
            "Actions",
          ]}
        />
      </div>

      <div className="mt-5 overflow-x-auto">
        <Table className="fundraiser-donations-table">
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Campaign</TableHead>
              <TableHead>Donor</TableHead>
              <TableHead>Donor Type</TableHead>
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
                  colSpan={8}
                  className="py-10 text-center text-darklink"
                >
                  Loading donations…
                </TableCell>
              </TableRow>
            ) : visibleRows.length ? (
              visibleRows.map((r: any, i: number) => {
                const st = effectiveStatus(r);
                const statusVisual = getStatusPillVisual(st);
                const cid = campaignId(r);
                const donorFirst = donorFirstNameOf(r);
                const did = value(r, "id", "donation_id");
                const imgUrl = resolveCampaignImg(r);
                const typeLabel = donorType(r);

                return (
                  <TableRow
                    key={String(did ?? i)}
                    className="cursor-pointer"
                    onClick={() =>
                      did &&
                      router.push("/dashboard/donations/" + String(did))
                    }
                  >
                    <TableCell className="font-medium tabular-nums">
                      #{did ?? "—"}
                    </TableCell>

                    <TableCell>
                      <div className="flex items-center gap-3">
                        {imgUrl ? (
                          <img
                            src={imgUrl}
                            alt=""
                            className="h-10 w-10 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <span className="h-10 w-10 shrink-0 rounded-md bg-lightgray dark:bg-gray-800" />
                        )}

                        <span className="line-clamp-1">
                          {r?.campaign?.title ??
                            names.get(cid) ??
                            "Campaign #" + String(cid || "—")}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lightprimary text-primary">
                          <Icon
                            icon="solar:user-rounded-line-duotone"
                            height={18}
                          />
                        </span>
                        <span>{donorFirst}</span>
                      </div>
                    </TableCell>

                    <TableCell>
                      <Badge variant="lightPrimary">{typeLabel}</Badge>
                    </TableCell>

                    <TableCell className="font-medium tabular-nums text-success">
                      {formatMicro5(netAmountMicro5(r), r?.currency)}
                    </TableCell>

                    <TableCell>
                      <span
                        className={
                          "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium " +
                          statusVisual.className
                        }
                      >
                        <Icon
                          icon={statusVisual.icon}
                          className="shrink-0 text-sm"
                        />
                        {statusVisual.label}
                      </span>
                    </TableCell>

                    <TableCell className="whitespace-nowrap">
                      {dateValue(r)}
                    </TableCell>

                    <TableCell className="text-right">
                      <button
                        type="button"
                        className="text-sm font-medium text-primary hover:underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (did) {
                            router.push("/dashboard/donations/" + String(did));
                          }
                        }}
                      >
                        View donation
                      </button>
                    </TableCell>
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell
                  colSpan={8}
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
        totalPages={pages}
        totalRecords={filtered.length}
        pageSize={10}
        recordLabel="donations"
        onPageChange={setPage}
      />
    </CardBox>
  );
}