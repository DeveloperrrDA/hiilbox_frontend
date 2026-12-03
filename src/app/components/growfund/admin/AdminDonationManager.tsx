"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import CardBox from "@/app/components/shared/CardBox";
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
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Icon } from "@iconify/react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { adminApi, fmtDate, idOf, money, rowsFrom } from "./adminApi";
import { campaignImage } from "@/lib/dashboard/campaignMedia";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";

type SummaryKey = "all" | "completed" | "pending" | "failed";
type DonationSummary = Record<SummaryKey, number | null>;

const SUMMARY_CARDS: { key: SummaryKey; label: string; color: string }[] = [
  { key: "all", label: "Total Donations", color: "text-primary" },
  { key: "completed", label: "Completed", color: "text-success" },
  { key: "pending", label: "Pending", color: "text-warning" },
  { key: "failed", label: "Failed", color: "text-error" },
];

const EMPTY_SUMMARY: DonationSummary = {
  all: null,
  completed: null,
  pending: null,
  failed: null,
};

function isTrashedStatus(s: string) {
  return s === "trash" || s === "trashed";
}

function statusOf(r: any) {
  const rawStatus = String(r?.status || "").trim().toLowerCase();
  if (isTrashedStatus(rawStatus)) return "trashed";
  const paymentStatus = String(r?.payment_status || "").trim().toLowerCase();
  return rawStatus || paymentStatus || "unknown";
}

function backendStatusParam(uiStatus: string): string | null {
  switch (uiStatus) {
    case "all":
      return null;
    case "paid":
      return "paid,completed";
    case "declined":
      return "declined,cancelled,canceled";
    default:
      return uiStatus;
  }
}

function statusMatchesClient(row: any, wanted: string): boolean {
  if (wanted === "all") {
    return !isTrashedStatus(String(row?.status || "").trim().toLowerCase());
  }
  const rawSt = String(row?.status || "").trim().toLowerCase();
  const paySt = String(row?.payment_status || "").trim().toLowerCase();

  if (wanted === "trash") {
    return isTrashedStatus(rawSt);
  }
  if (isTrashedStatus(rawSt)) return false;

  if (wanted === "paid") {
    return (
      paySt === "paid" ||
      rawSt === "paid" ||
      rawSt === "completed" ||
      rawSt === "complete"
    );
  }
  if (wanted === "declined") {
    return ["declined", "cancelled", "canceled", "rejected"].includes(rawSt);
  }
  return rawSt === wanted || paySt === wanted;
}

function normalizeIdSearch(raw: string): string {
  const trimmed = raw.trim();
  return /^#\d+$/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

function normalizeCampaignIdInput(raw: string): string {
  return raw.trim().replace(/^#/, "").trim();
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

function campaignIdOf(r: any) {
  const v = r?.campaign_id ?? r?.campaign?.id;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function campaignName(r: any) {
  return (
    r?.campaign?.title ??
    r?.campaign_title ??
    r?.campaign_name ??
    (campaignIdOf(r) ? `Campaign #${campaignIdOf(r)}` : "—")
  );
}

function donorName(r: any) {
  const d = r?.donor ?? r?.user ?? {};
  const combined = [d?.first_name, d?.last_name].filter(Boolean).join(" ");
  return (
    (r?.is_anonymous
      ? "Anonymous"
      : d?.display_name ||
        d?.name ||
        combined ||
        r?.donor_name ||
        r?.display_name ||
        r?.name ||
        d?.email ||
        r?.email) || "Anonymous"
  );
}

function donorFirstName(r: any) {
  if (r?.is_anonymous) return "Anonymous";
  const d = r?.donor ?? r?.user ?? {};
  return (
    String(d?.first_name ?? r?.first_name ?? donorName(r))
      .trim()
      .split(/\s+/)[0] || "Anonymous"
  );
}

function donorType(r: any) {
  const explicitType =
    r?.donor_type ?? r?.user_type ?? r?.donor?.type ?? r?.user?.type;

  if (explicitType) {
    const value = String(explicitType).toLowerCase();
    if (value === "guest" || value === "anonymous") {
      return "Guest";
    }
    return "Registered";
  }

  const registeredId =
    r?.user_id ??
    r?.donor_id ??
    r?.donor?.id ??
    r?.user?.id ??
    r?.donor?.user_id ??
    r?.user?.user_id;

  if (
    registeredId !== undefined &&
    registeredId !== null &&
    Number(registeredId) > 0
  ) {
    return "Registered";
  }

  return "Guest";
}

function dateOf(r: any) {
  return r?.date ?? r?.created_at ?? r?.date_created ?? r?.created_date;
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
      str = Math.abs(n).toFixed(9);
    }
  } else {
    const n = Number(value);
    if (!Number.isFinite(n) || n === 0) return 0;
    str = Math.abs(n).toFixed(9);
  }

  const [wholePart = "0", fracPart = ""] = str.split(".");
  const scaledFrac = fracPart.slice(0, decimals).padEnd(decimals, "0");
  return Number(wholePart) * Math.pow(10, decimals) + Number(scaledFrac);
}

/** Major currency units (e.g. $0.96) -> integer units of 0.00001 */
function dollarsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 5);
}

/** Minor currency units / cents (e.g. 0.576 cents = $0.00576) -> integer units of 0.00001 */
function centsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 3);
}

function getCurrencyPrefix(rawCurrency?: string): string {
  const trimmed = String(rawCurrency ?? "$").trim();
  if (
    !trimmed ||
    trimmed === "$" ||
    trimmed.toUpperCase() === "USD" ||
    trimmed.toUpperCase() === "US$"
  ) {
    return "$";
  }
  if (/^[A-Z]{3}$/i.test(trimmed)) {
    try {
      const parts = new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: trimmed.toUpperCase(),
      }).formatToParts(0);
      const sym = parts.find((p) => p.type === "currency")?.value;
      if (sym) {
        return /^[A-Z]{2,3}$/i.test(sym) ? `${sym} ` : sym;
      }
    } catch {
      return `${trimmed.toUpperCase()} `;
    }
  }
  return trimmed;
}

function formatMicro5(micro5: number, rawCurrency?: string): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return `${getCurrencyPrefix(rawCurrency)}${whole.toLocaleString("en-US")}.${frac}`;
}

function amountMicro5Of(r: any): number {
  return dollarsToMicro5(r?.amount ?? r?.donation_amount ?? r?.total ?? 0);
}

function gatewayFeeMicro5Of(r: any): number {
  return centsToMicro5(r?.gateway_fee);
}

function platformFeeMicro5Of(r: any): number {
  return centsToMicro5(r?.platform_fee);
}

function tipAmountMicro5Of(r: any): number {
  return centsToMicro5(r?.tip_amount);
}

function netAmountMicro5Of(r: any): number {
  const processingFeesMicro5 =
    gatewayFeeMicro5Of(r) + platformFeeMicro5Of(r);
  return Math.max(0, amountMicro5Of(r) - processingFeesMicro5);
}

function totalPagesFrom(data: any, page: number, rowCount: number) {
  const candidates = [
    data?.data?.last_page,
    data?.data?.total_pages,
    data?.last_page,
    data?.total_pages,
    data?.data?.pagination?.total_pages,
    data?.pagination?.total_pages,
    data?.paginated?.total_pages,
  ];
  for (const v of candidates) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return rowCount < 10 ? page : page + 1;
}

function totalRecordsFrom(data: any, rowCount: number) {
  const candidates = [
    data?.data?.total,
    data?.total,
    data?.data?.pagination?.total,
    data?.pagination?.total,
    data?.paginated?.total,
  ];
  for (const v of candidates) {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return rowCount;
}

type ColumnKey =
  | "donationId"
  | "amount"
  | "campaign"
  | "donor"
  | "donorType"
  | "date"
  | "status"
  | "net"
  | "gateway"
  | "platform"
  | "tip";

const labels: Record<ColumnKey, string> = {
  donationId: "Donation ID",
  amount: "Amount",
  campaign: "Campaign",
  donor: "Donor Name",
  donorType: "Donor Type",
  date: "Date",
  status: "Status",
  net: "Net Amount",
  gateway: "Gateway Fee",
  platform: "Platform Fee",
  tip: "Tip",
};

export default function AdminDonationManager() {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [debouncedCampaignId, setDebouncedCampaignId] = useState("");

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    campaign_id: "",
    email: "",
    amount: "",
    notes: "",
    status: "pending",
    payment_method: "",
    payment_status: "pending",
    is_anonymous: false,
  });

  const [visible, setVisible] = useState<Record<ColumnKey, boolean>>(
    () =>
      Object.fromEntries(
        Object.keys(labels).map((k) => [k, true])
      ) as Record<ColumnKey, boolean>
  );
  const visibleCount = useMemo(
    () => Object.values(visible).filter(Boolean).length + 2,
    [visible]
  );

  // Resolve active API date bounds; when picking a custom range on the calendar,
  // wait until BOTH startDate and endDate are selected before firing SWR.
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

  // Debounce text inputs so typing doesn't fire a query on every character
  useEffect(() => {
    const cleaned = normalizeIdSearch(search);
    if (!cleaned) {
      setDebouncedSearch("");
      return;
    }
    const timer = setTimeout(() => setDebouncedSearch(cleaned), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const cleaned = normalizeCampaignIdInput(campaignId);
    if (!cleaned) {
      setDebouncedCampaignId("");
      return;
    }
    const timer = setTimeout(() => setDebouncedCampaignId(cleaned), 250);
    return () => clearTimeout(timer);
  }, [campaignId]);

  useEffect(() => {
    setSelected([]);
  }, [
    status,
    debouncedSearch,
    debouncedCampaignId,
    queryDates.start,
    queryDates.end,
  ]);

  // 1. Primary SWR Fetcher (fetches table rows + batched D1 summary in 1 request)
  const swrKey = useMemo(
    () =>
      [
        "admin_donations",
        status,
        debouncedSearch,
        debouncedCampaignId,
        queryDates.start,
        queryDates.end,
        page,
      ] as const,
    [
      status,
      debouncedSearch,
      debouncedCampaignId,
      queryDates.start,
      queryDates.end,
      page,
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
      currentStatus,
      currentSearch,
      currentCampaignId,
      currentStart,
      currentEnd,
      currentPage,
    ]) => {
      if (
        currentCampaignId &&
        (!/^\d+$/.test(currentCampaignId) || Number(currentCampaignId) <= 0)
      ) {
        return {
          rows: [] as any[],
          totalPages: 1,
          totalRecords: 0,
          hasServerSummary: true,
          summary: {
            all: 0,
            completed: 0,
            pending: 0,
            failed: 0,
          } as DonationSummary,
        };
      }

      const q = new URLSearchParams({
        page: String(currentPage),
        per_page: "10",
        orderby: "id",
        order: "desc",
        include_summary: "1",
      });

      const mappedStatus = backendStatusParam(currentStatus);
      if (mappedStatus) q.set("status", mappedStatus);
      if (currentSearch) q.set("search", currentSearch);
      if (currentCampaignId) q.set("campaign_id", currentCampaignId);
      if (currentStart) q.set("start_date", currentStart);
      if (currentEnd) q.set("end_date", currentEnd);

      const data: any = await adminApi(`donations/paginated?${q.toString()}`);
      const list: any[] = rowsFrom(data);
      const hasServerSummary = Boolean(
        data?.summary && typeof data.summary === "object"
      );

      const parsedSummary: DonationSummary | null = hasServerSummary
        ? {
            all: Number(data.summary.all ?? 0),
            completed: Number(data.summary.completed ?? 0),
            pending: Number(data.summary.pending ?? 0),
            failed: Number(data.summary.failed ?? 0),
          }
        : null;

      return {
        rows: list,
        totalPages: totalPagesFrom(data, Number(currentPage), list.length),
        totalRecords: totalRecordsFrom(data, list.length),
        hasServerSummary,
        summary: parsedSummary,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  // 2. WordPress Fallback Summary Fetcher (runs ONLY if D1 intercept didn't return `data.summary`)
  const needsWpSummary = Boolean(fetchResult && !fetchResult.hasServerSummary);
  const wpSummarySwrKey = useMemo(
    () =>
      needsWpSummary
        ? ([
            "admin_donations_wp_summary",
            debouncedCampaignId,
            debouncedSearch,
            queryDates.start,
            queryDates.end,
          ] as const)
        : null,
    [
      needsWpSummary,
      debouncedCampaignId,
      debouncedSearch,
      queryDates.start,
      queryDates.end,
    ]
  );

  const {
    data: wpSummaryResult,
    isLoading: wpSummaryLoading,
    mutate: mutateWpSummary,
  } = useSWR(
    wpSummarySwrKey,
    async ([, currentCampaignId, currentSearch, currentStart, currentEnd]) => {
      const statuses: SummaryKey[] = ["all", "completed", "pending", "failed"];
      const entries = await Promise.all(
        statuses.map(async (item) => {
          try {
            const q = new URLSearchParams({
              page: "1",
              per_page: "1",
              orderby: "id",
              order: "desc",
              include_summary: "0",
            });

            if (item !== "all") q.set("status", item);
            if (currentCampaignId) q.set("campaign_id", currentCampaignId);
            if (currentSearch) q.set("search", currentSearch);
            if (currentStart) q.set("start_date", currentStart);
            if (currentEnd) q.set("end_date", currentEnd);

            const data: any = await adminApi(
              `donations/paginated?${q.toString()}`
            );
            const candidates = [
              data?.data?.total,
              data?.total,
              data?.data?.pagination?.total,
              data?.pagination?.total,
              data?.paginated?.total,
            ];
            const count = candidates
              .map(Number)
              .find((value) => Number.isFinite(value) && value >= 0);
            return [item, count ?? null] as const;
          } catch {
            return [item, null] as const;
          }
        })
      );
      return Object.fromEntries(entries) as DonationSummary;
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 60000,
      keepPreviousData: true,
    }
  );

  const rows: any[] = fetchResult?.rows || [];
  const isD1Source = Boolean(fetchResult?.hasServerSummary);

  // Client-side filter safety net when WordPress fallback handled the request
  const filteredRows: any[] = useMemo(() => {
    if (isD1Source) return rows;

    const startMs = queryDates.start
      ? new Date(`${queryDates.start}T00:00:00`).getTime()
      : null;
    const endMs = queryDates.end
      ? new Date(`${queryDates.end}T23:59:59.999`).getTime()
      : null;
    const wantedCid = debouncedCampaignId ? Number(debouncedCampaignId) : 0;

    return rows.filter((row: any) => {
      if (!statusMatchesClient(row, status)) return false;

      if (wantedCid > 0 && campaignIdOf(row) !== wantedCid) {
        return false;
      }

      if (startMs !== null || endMs !== null) {
        const ts = parseLocalTimestamp(dateOf(row));
        if (Number.isNaN(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
      }

      return true;
    });
  }, [
    rows,
    isD1Source,
    status,
    debouncedCampaignId,
    queryDates.start,
    queryDates.end,
  ]);

  const totalPages = fetchResult?.totalPages || 1;
  const totalRecords = fetchResult?.totalRecords ?? filteredRows.length;
  const loading = isLoading;
  const summaryLoading = isLoading || (needsWpSummary && wpSummaryLoading);
  const summary: DonationSummary =
    fetchResult?.summary ?? wpSummaryResult ?? EMPTY_SUMMARY;

  const displayError =
    actionError ||
    (swrError instanceof Error
      ? swrError.message
      : swrError
        ? "Unable to load donations."
        : "");

  async function refreshAll() {
    await mutate();
    if (needsWpSummary) {
      await mutateWpSummary();
    }
  }

  async function act(id: number, path: string, payload: any, msg: string) {
    setBusy(id);
    setActionError("");
    setNotice("");
    try {
      const d: any = await adminApi(path, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setNotice(d?.message || msg);
      await refreshAll();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  }

  async function trash(r: any) {
    const id = idOf(r);
    if (confirm("Move this donation to trash?")) {
      await act(
        id,
        `donation/${id}/delete`,
        { is_permanent: false },
        "Donation moved to trash."
      );
    }
  }

  async function restoreSingle(r: any) {
    const id = idOf(r);
    await act(
      id,
      "donations/bulk-action",
      { ids: [id], action: "restore" },
      "Donation restored."
    );
  }

  async function createDonation(e: FormEvent) {
    e.preventDefault();
    setActionError("");
    try {
      const payload = {
        ...createForm,
        campaign_id: Number(createForm.campaign_id),
        amount: Number(createForm.amount),
      };
      const d: any = await adminApi("donations/create", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setNotice(d?.message || "Donation created successfully.");
      setCreateOpen(false);
      setCreateForm({
        campaign_id: "",
        email: "",
        amount: "",
        notes: "",
        status: "pending",
        payment_method: "",
        payment_status: "pending",
        is_anonymous: false,
      });
      setPage(1);
      await refreshAll();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to create donation."
      );
    }
  }

  async function emptyTrash() {
    if (!confirm("Permanently delete all trashed donations?")) return;
    try {
      const d: any = await adminApi("donations/empty-trash", {
        method: "POST",
        body: "{}",
      });
      setNotice(d?.message || "Donation trash emptied.");
      await refreshAll();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Unable to empty trash.");
    }
  }

  async function bulk(action: string) {
    if (!selected.length) return;
    try {
      const d: any = await adminApi("donations/bulk-action", {
        method: "POST",
        body: JSON.stringify({ ids: selected, action }),
      });
      setNotice(d?.message || "Donations updated.");
      setSelected([]);
      await refreshAll();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Bulk action failed.");
    }
  }

  const pageIds = filteredRows
    .map((r: any) => idOf(r))
    .filter((id): id is number => Boolean(id));
  const allSelected =
    pageIds.length > 0 && pageIds.every((id) => selected.includes(id));

  const toggleAll = () => {
    setSelected((current) => {
      if (allSelected) return current.filter((id) => !pageIds.includes(id));
      return Array.from(new Set([...current, ...pageIds]));
    });
  };

  const toggle = (id: number) => {
    if (!id) return;
    setSelected((current) =>
      current.includes(id)
        ? current.filter((x) => x !== id)
        : [...current, id]
    );
  };

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);

  return (
    <CardBox className="w-full !max-w-none">
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {SUMMARY_CARDS.map((item) => (
          <div
            key={item.key}
            className="rounded-xl border border-ld bg-white/60 p-5 shadow-sm dark:bg-white/5"
          >
            <p className="text-sm text-darklink">{item.label}</p>

            <p className="mt-2 text-3xl font-semibold text-black dark:text-white flex items-center gap-2">
              {summaryLoading && summary[item.key] === null
                ? "…"
                : summary[item.key] === null
                  ? "—"
                  : summary[item.key]?.toLocaleString()}
              {isValidating && !summaryLoading && (
                <span className="text-xs text-primary animate-pulse ml-2 font-normal">
                  Updating...
                </span>
              )}
            </p>

            <p className="mt-2 text-xs text-darklink">Number of donations</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Donations</h5>
            {isValidating && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-darklink">
            Manage donation records, statuses and trash.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {selected.length > 0 && (
            <>
              <Button variant="outline" onClick={() => bulk("restore")}>
                <Icon icon="solar:restart-line-duotone" /> Restore selected
              </Button>
              <Button variant="outline" onClick={() => bulk("trash")}>
                Trash selected
              </Button>
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <Icon icon="solar:settings-minimalistic-line-duotone" />{" "}
                Show/Hide Columns
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Columns</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {(Object.keys(labels) as ColumnKey[]).map((k) => (
                <DropdownMenuCheckboxItem
                  key={k}
                  checked={visible[k]}
                  onCheckedChange={(v) =>
                    setVisible((x) => ({ ...x, [k]: Boolean(v) }))
                  }
                >
                  {labels[k]}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" onClick={emptyTrash}>
            <Icon icon="solar:trash-bin-trash-line-duotone" /> Empty trash
          </Button>
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button>
                <Icon icon="solar:add-circle-line-duotone" /> New Donation
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New Donation</DialogTitle>
              </DialogHeader>
              <form
                onSubmit={createDonation}
                className="grid gap-4 sm:grid-cols-2"
              >
                <label className="text-sm">
                  Campaign ID
                  <input
                    required
                    type="number"
                    value={createForm.campaign_id}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        campaign_id: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
                  />
                </label>
                <label className="text-sm">
                  Amount
                  <input
                    required
                    min="0"
                    step="0.01"
                    type="number"
                    value={createForm.amount}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, amount: e.target.value })
                    }
                    className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
                  />
                </label>
                <label className="text-sm">
                  Donor email
                  <input
                    type="email"
                    value={createForm.email}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, email: e.target.value })
                    }
                    className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
                  />
                </label>
                <label className="text-sm">
                  Payment method
                  <input
                    value={createForm.payment_method}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        payment_method: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
                  />
                </label>
                <label className="text-sm">
                  Status
                  <select
                    value={createForm.status}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, status: e.target.value })
                    }
                    className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
                  >
                    <option value="pending">Pending</option>
                    <option value="completed">Completed</option>
                  </select>
                </label>
                <label className="text-sm">
                  Payment status
                  <select
                    value={createForm.payment_status}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        payment_status: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
                  >
                    <option value="pending">Pending</option>
                    <option value="completed">Completed</option>
                    <option value="failed">Failed</option>
                  </select>
                </label>
                <label className="sm:col-span-2 text-sm">
                  Notes
                  <textarea
                    value={createForm.notes}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, notes: e.target.value })
                    }
                    rows={3}
                    className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
                  />
                </label>
                <label className="sm:col-span-2 flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={createForm.is_anonymous}
                    onCheckedChange={(v) =>
                      setCreateForm({
                        ...createForm,
                        is_anonymous: Boolean(v),
                      })
                    }
                  />{" "}
                  Anonymous donation
                </label>
                <div className="sm:col-span-2 flex justify-end">
                  <Button type="submit">Create donation</Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="all">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="paid">Paid</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="declined">Declined</option>
          <option value="trash">Trash</option>
        </select>

        <input
          value={campaignId}
          onChange={(e) => {
            setCampaignId(e.target.value);
            setPage(1);
          }}
          placeholder="Campaign ID (e.g. 12)"
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />

        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search ID, donor, email or campaign..."
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />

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

      {(status !== "all" ||
        campaignId.trim() ||
        search.trim() ||
        hasDateFilter) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Active filters:</span>

          {status !== "all" && (
            <button
              type="button"
              onClick={() => {
                setStatus("all");
                setPage(1);
              }}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Status: {status} ×
            </button>
          )}

          {campaignId.trim() && (
            <button
              type="button"
              onClick={() => {
                setCampaignId("");
                setDebouncedCampaignId("");
                setPage(1);
              }}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Campaign ID: {normalizeCampaignIdInput(campaignId)} ×
            </button>
          )}

          {search.trim() && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setDebouncedSearch("");
                setPage(1);
              }}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Search: {search.trim()} ×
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
              setStatus("all");
              setCampaignId("");
              setDebouncedCampaignId("");
              setSearch("");
              setDebouncedSearch("");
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

      <div className="mt-4 w-full overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={() => toggleAll()}
                  aria-label="Select all donations on this page"
                />
              </TableHead>

              {visible.donationId && <TableHead>Donation ID</TableHead>}
              {visible.amount && <TableHead>Amount</TableHead>}
              {visible.campaign && <TableHead>Campaign</TableHead>}
              {visible.donor && <TableHead>Donor Name</TableHead>}
              {visible.donorType && <TableHead>Donor Type</TableHead>}
              {visible.date && <TableHead>Date</TableHead>}
              {visible.status && <TableHead>Status</TableHead>}
              {visible.net && <TableHead>Net Amount</TableHead>}
              {visible.gateway && <TableHead>Gateway Fee</TableHead>}
              {visible.platform && <TableHead>Platform Fee</TableHead>}
              {visible.tip && <TableHead>Tip</TableHead>}
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={visibleCount} className="py-10 text-center">
                  Loading donations…
                </TableCell>
              </TableRow>
            ) : filteredRows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={visibleCount}
                  className="py-10 text-center text-darklink"
                >
                  No donations found.
                </TableCell>
              </TableRow>
            ) : (
              filteredRows.map((r: any) => {
                const id = idOf(r);
                const st = statusOf(r);
                const trashed = isTrashedStatus(st);
                const currency = r?.currency_symbol || r?.currency || "$";

                return (
                  <TableRow key={id}>
                    <TableCell>
                      <Checkbox
                        checked={selected.includes(id)}
                        onCheckedChange={() => toggle(id)}
                        aria-label={`Select donation ${id}`}
                      />
                    </TableCell>

                    {visible.donationId && (
                      <TableCell className="font-medium">
                        {id ? `#${id}` : "—"}
                      </TableCell>
                    )}

                    {visible.amount && (
                      <TableCell>
                        <button
                          type="button"
                          onClick={() =>
                            router.push(`/dashboard/donations/${id}`)
                          }
                          className="font-medium text-success hover:underline"
                        >
                          {money(r?.amount, currency)}
                        </button>
                      </TableCell>
                    )}

                    {visible.campaign && (
                      <TableCell className="max-w-80">
                        <button
                          type="button"
                          onClick={() =>
                            router.push(`/dashboard/donations/${id}`)
                          }
                          className="flex max-w-full items-center gap-3 text-left hover:text-primary"
                        >
                          {campaignImage(r) ? (
                            <img
                              src={campaignImage(r)}
                              alt=""
                              className="h-10 w-10 shrink-0 rounded-md object-cover"
                            />
                          ) : (
                            <span className="h-10 w-10 shrink-0 rounded-md bg-lightgray" />
                          )}

                          <span className="truncate">{campaignName(r)}</span>
                        </button>
                      </TableCell>
                    )}

                    {visible.donor && (
                      <TableCell>
                        <button
                          type="button"
                          onClick={() =>
                            router.push(`/dashboard/donations/${id}`)
                          }
                          className="flex items-center gap-2 hover:text-primary"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lightprimary text-primary">
                            <Icon
                              icon="solar:user-rounded-line-duotone"
                              height={18}
                            />
                          </span>
                          <span>{donorFirstName(r)}</span>
                        </button>
                      </TableCell>
                    )}

                    {visible.donorType && (
                      <TableCell>
                        <Badge variant="lightPrimary">{donorType(r)}</Badge>
                      </TableCell>
                    )}

                    {visible.date && <TableCell>{fmtDate(dateOf(r))}</TableCell>}

                    {visible.status && (
                      <TableCell>
                        <Badge
                          variant={
                            ["completed", "approved", "paid"].includes(st)
                              ? "lightSuccess"
                              : trashed ||
                                  [
                                    "declined",
                                    "failed",
                                    "cancelled",
                                    "canceled",
                                  ].includes(st)
                                ? "lightError"
                                : "lightWarning"
                          }
                        >
                          {st}
                        </Badge>
                      </TableCell>
                    )}

                    {visible.net && (
                      <TableCell className="font-medium tabular-nums text-success">
                        {formatMicro5(netAmountMicro5Of(r), currency)}
                      </TableCell>
                    )}

                    {visible.gateway && (
                      <TableCell className="tabular-nums">
                        {formatMicro5(gatewayFeeMicro5Of(r), currency)}
                      </TableCell>
                    )}

                    {visible.platform && (
                      <TableCell className="tabular-nums">
                        {formatMicro5(platformFeeMicro5Of(r), currency)}
                      </TableCell>
                    )}

                    {visible.tip && (
                      <TableCell className="tabular-nums">
                        {formatMicro5(tipAmountMicro5Of(r), currency)}
                      </TableCell>
                    )}

                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy === id}
                          >
                            <Icon icon="solar:menu-dots-bold" />
                          </Button>
                        </DropdownMenuTrigger>

                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() =>
                              router.push(`/dashboard/donations/${id}`)
                            }
                          >
                            <Icon icon="solar:eye-line-duotone" />
                            View donation
                          </DropdownMenuItem>

                          {trashed ? (
                            <DropdownMenuItem
                              onClick={() => void restoreSingle(r)}
                            >
                              <Icon icon="solar:restart-line-duotone" />
                              Restore donation
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              className="text-error"
                              onClick={() => void trash(r)}
                            >
                              <Icon icon="solar:trash-bin-trash-line-duotone" />
                              Move to trash
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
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
        totalRecords={totalRecords}
        pageSize={10}
        recordLabel="donations"
        onPageChange={setPage}
      />
    </CardBox>
  );
}