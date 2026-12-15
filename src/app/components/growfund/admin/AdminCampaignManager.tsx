"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CardBox from "@/app/components/shared/CardBox";
import ColumnVisibilityControl from "@/app/components/growfund/shared/ColumnVisibilityControl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  adminToken,
  dataFrom,
  fmtDate,
  idOf,
  money,
  rowsFrom,
} from "./adminApi";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";

const USD_PREFIX = String.fromCharCode(36) + " ";

export const PRIMARY_CAMPAIGN_STATUSES = {
  PUBLISHED: "published",
  DRAFT: "draft",
  PENDING: "pending",
  FUNDED: "funded",
  DECLINED: "declined",
  TRASHED: "trashed",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
} as const;

export const SECONDARY_CAMPAIGN_STATUSES = {
  END: "end",
  HIDE: "hide",
  VISIBLE: "visible",
  PAUSE: "pause",
  RESUME: "resume",
} as const;

type PrimaryStatusKey =
  (typeof PRIMARY_CAMPAIGN_STATUSES)[keyof typeof PRIMARY_CAMPAIGN_STATUSES];
type SecondaryStatusKey =
  (typeof SECONDARY_CAMPAIGN_STATUSES)[keyof typeof SECONDARY_CAMPAIGN_STATUSES];
type CampaignFilterStatus = "all" | PrimaryStatusKey | SecondaryStatusKey;

type SortField =
  | "id"
  | "title"
  | "goal"
  | "donations"
  | "created"
  | "status"
  | null;
type SortDirection = "asc" | "desc";

interface SummaryCardItem {
  key: CampaignFilterStatus;
  label: string;
  count: number;
  subtitle: string;
  icon: string;
  iconBoxClass: string;
  activeCardClass: string;
}

const STATUS_SORT_ORDER: Record<PrimaryStatusKey, number> = {
  pending: 1,
  published: 2,
  funded: 3,
  completed: 4,
  draft: 5,
  declined: 6,
  cancelled: 7,
  trashed: 8,
};

const STATUS_FILTER_LABELS: Record<CampaignFilterStatus, string> = {
  all: "All",
  published: "Published",
  pending: "Pending",
  funded: "Funded",
  completed: "Completed",
  draft: "Draft",
  declined: "Declined",
  cancelled: "Cancelled",
  trashed: "Trashed",
  visible: "Visible",
  hide: "Hidden",
  resume: "Resumed",
  pause: "Paused",
  end: "Ended",
};

/* -------------------------------------------------------------------------- */
/*                    Campaign Status Resolution & Visuals                    */
/* -------------------------------------------------------------------------- */

function isTruthyFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "1" || normalized === "true" || normalized === "yes";
  }
  return false;
}

function numericValue(value: any): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function raised(row: any): number {
  const directCandidates = [
    row?.fund_raised,
    row?.raised_amount,
    row?.amount_raised,
    row?.total_raised,
    row?.raised,
  ];
  for (const value of directCandidates) {
    const n = numericValue(value);
    if (n !== null) return n;
  }
  const overview = row?.__overview;
  const overviewCandidates = [
    overview?.fund_raised,
    overview?.raised_amount,
    overview?.amount_raised,
    overview?.total_raised,
    overview?.raised,
    overview?.campaign?.fund_raised,
    overview?.campaign?.raised_amount,
    overview?.data?.fund_raised,
    overview?.data?.raised_amount,
  ];
  for (const value of overviewCandidates) {
    const n = numericValue(value);
    if (n !== null) return n;
  }
  return 0;
}

function goal(row: any): number {
  for (const value of [
    row?.goal_amount,
    row?.goal,
    row?.target_amount,
    row?.campaign?.goal_amount,
  ]) {
    const n = numericValue(value);
    if (n !== null) return n;
  }
  return 0;
}

function primaryCampaignStatus(row: any): PrimaryStatusKey {
  const raw = [
    row?.status,
    row?.campaign_status,
    row?.post_status,
    row?.campaign?.status,
  ]
    .map((v) => String(v ?? "").trim().toLowerCase())
    .find(Boolean);

  if (raw === "trash" || raw === "trashed") return "trashed";
  if (
    ["pending", "review", "submitted", "awaiting_review", "inactive"].includes(
      raw || ""
    )
  ) {
    return "pending";
  }
  if (["declined", "denied", "rejected"].includes(raw || "")) return "declined";
  if (["cancelled", "canceled"].includes(raw || "")) return "cancelled";
  if (["completed", "complete"].includes(raw || "")) return "completed";
  if (raw === "funded") return "funded";
  if (raw === "draft") return "draft";
  if (
    ["published", "publish", "active", "approved", "launched"].includes(
      raw || ""
    )
  ) {
    return "published";
  }
  return "draft";
}

function isCampaignEnded(row: any): boolean {
  const sec = String(
    row?.secondary_status ?? row?.campaign?.secondary_status ?? ""
  )
    .trim()
    .toLowerCase();
  return (
    isTruthyFlag(row?.is_ended ?? row?.campaign?.is_ended) ||
    sec === "end" ||
    sec === "ended"
  );
}

function isCampaignPaused(row: any): boolean {
  const sec = String(
    row?.secondary_status ?? row?.campaign?.secondary_status ?? ""
  )
    .trim()
    .toLowerCase();
  return (
    isTruthyFlag(row?.is_paused ?? row?.campaign?.is_paused) ||
    sec === "pause" ||
    sec === "paused"
  );
}

function isCampaignHidden(row: any): boolean {
  const sec = String(
    row?.secondary_status ?? row?.campaign?.secondary_status ?? ""
  )
    .trim()
    .toLowerCase();
  return (
    isTruthyFlag(row?.is_hidden ?? row?.campaign?.is_hidden) ||
    sec === "hide" ||
    sec === "hidden"
  );
}

function activeSecondaryBadges(row: any): Array<{
  key: SecondaryStatusKey;
  label: string;
  icon: string;
  className: string;
}> {
  if (primaryCampaignStatus(row) === "trashed") return [];
  const badges: Array<{
    key: SecondaryStatusKey;
    label: string;
    icon: string;
    className: string;
  }> = [];

  if (isCampaignEnded(row)) {
    badges.push({
      key: "end",
      label: "Ended",
      icon: "solar:flag-bold-duotone",
      className:
        "border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-400",
    });
  }
  if (isCampaignPaused(row)) {
    badges.push({
      key: "pause",
      label: "Paused",
      icon: "solar:pause-circle-bold-duotone",
      className:
        "border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400",
    });
  }
  if (isCampaignHidden(row)) {
    badges.push({
      key: "hide",
      label: "Hidden",
      icon: "solar:eye-closed-bold-duotone",
      className:
        "border-purple-500/25 bg-purple-500/10 text-purple-600 dark:text-purple-400",
    });
  }

  return badges;
}

function getPrimaryStatusVisual(status: PrimaryStatusKey): {
  label: string;
  icon: string;
  iconClassName: string;
  pillClassName: string;
} {
  switch (status) {
    case "published":
      return {
        label: "Published",
        icon: "solar:check-circle-outline",
        iconClassName: "text-emerald-600 dark:text-emerald-400",
        pillClassName:
          "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
      };
    case "funded":
      return {
        label: "Funded",
        icon: "solar:confetti-outline",
        iconClassName: "text-sky-600 dark:text-sky-400",
        pillClassName: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
      };
    case "completed":
      return {
        label: "Completed",
        icon: "solar:flag-2-outline",
        iconClassName: "text-emerald-600 dark:text-emerald-400",
        pillClassName:
          "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
      };
    case "pending":
      return {
        label: "Pending",
        icon: "solar:clock-circle-outline",
        iconClassName: "text-amber-600 dark:text-amber-400",
        pillClassName: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
      };
    case "draft":
      return {
        label: "Draft",
        icon: "solar:document-text-outline",
        iconClassName: "text-slate-600 dark:text-slate-300",
        pillClassName: "bg-slate-500/10 text-slate-700 dark:text-slate-300",
      };
    case "declined":
      return {
        label: "Declined",
        icon: "solar:forbidden-circle-outline",
        iconClassName: "text-error",
        pillClassName: "bg-error/10 text-error",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        icon: "solar:close-square-outline",
        iconClassName: "text-amber-600 dark:text-amber-400",
        pillClassName: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
      };
    case "trashed":
      return {
        label: "Trashed",
        icon: "solar:trash-bin-trash-outline",
        iconClassName: "text-rose-600 dark:text-rose-400",
        pillClassName: "bg-rose-500/10 text-rose-700 dark:text-rose-400",
      };
  }
}

function statusMatches(row: any, wanted: CampaignFilterStatus): boolean {
  const primary = primaryCampaignStatus(row);

  if (wanted === "trashed") {
    return primary === "trashed";
  }

  if (primary === "trashed") {
    return false;
  }

  if (wanted === "all") {
    return true;
  }

  switch (wanted) {
    case "end":
      return isCampaignEnded(row);
    case "hide":
      return isCampaignHidden(row);
    case "visible":
      return !isCampaignHidden(row);
    case "pause":
      return isCampaignPaused(row);
    case "resume":
      return !isCampaignPaused(row);
  }

  return primary === wanted;
}

/* -------------------------------------------------------------------------- */
/*                          Row & Search Helpers                              */
/* -------------------------------------------------------------------------- */

function featured(row: any) {
  return isTruthyFlag(row?.is_featured ?? row?.featured);
}

function creator(row: any) {
  return (
    row?.author?.display_name ||
    row?.fundraiser?.display_name ||
    row?.creator?.display_name ||
    row?.author?.name ||
    row?.fundraiser?.name ||
    row?.creator?.name ||
    row?.author_name ||
    row?.fundraiser_name ||
    row?.creator_name ||
    "—"
  );
}

function createdDate(row: any) {
  return (
    row?.date_created ??
    row?.created_at ??
    row?.created_date ??
    row?.post_date ??
    row?.date ??
    row?.created ??
    row?.campaign_date ??
    row?.campaign?.date_created ??
    row?.campaign?.created_at ??
    row?.start_date ??
    row?.campaign?.start_date ??
    ""
  );
}

function parseTimestamp(raw: unknown): number {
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

function createdTimestamp(row: any): number {
  const ts = parseTimestamp(createdDate(row));
  return Number.isNaN(ts) ? 0 : ts;
}

function matchesCampaignSearch(row: any, rawQuery: string): boolean {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return true;

  const normalizedQuery = trimmed.replace(/\s+/g, " ");
  const cleanIdQuery = normalizedQuery.startsWith("#")
    ? normalizedQuery.slice(1).trim()
    : normalizedQuery;

  const idStr = String(idOf(row) || "").trim();
  const title = String(row?.title ?? row?.campaign_name ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

  if (normalizedQuery.startsWith("#") && /^\d+$/.test(cleanIdQuery)) {
    return idStr.includes(cleanIdQuery);
  }

  return (
    (Boolean(cleanIdQuery) && idStr.includes(cleanIdQuery)) ||
    title.includes(normalizedQuery)
  );
}

function stripTrailingHyphens(input: string): string {
  let start = 0;
  let end = input.length;
  while (start < end && input[start] === "-") start += 1;
  while (end > start && input[end - 1] === "-") end -= 1;
  return input.slice(start, end);
}

function totalFromResponse(data: any, fallback: number) {
  const candidates = [
    data?.data?.total,
    data?.total,
    data?.paginated?.total,
    data?.pagination?.total,
    data?.data?.pagination?.total,
    data?.meta?.total,
  ];
  for (const value of candidates) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return fallback;
}

function getSafeImage(row: any): string {
  try {
    let imgs = row?.images || row?.image || row?.campaign?.images;

    if (typeof imgs === "string" && imgs.trim().startsWith("[")) {
      imgs = JSON.parse(imgs);
    }

    if (Array.isArray(imgs) && imgs.length > 0) {
      const first = imgs[0];
      if (typeof first === "string") return first;
      return (
        first?.sizes?.thumbnail?.url ||
        first?.sizes?.woocommerce_gallery_thumbnail?.url ||
        first?.url ||
        first?.src ||
        ""
      );
    }

    if (imgs && typeof imgs === "object") {
      return imgs?.sizes?.thumbnail?.url || imgs?.url || imgs?.src || "";
    }

    if (typeof imgs === "string" && imgs.startsWith("http")) {
      return imgs;
    }
  } catch {
    // Ignore malformed image JSON
  }

  return "";
}

function hasServerPaidCount(row: any): boolean {
  return (
    typeof row?.paid_donations_count === "number" &&
    Number.isFinite(row.paid_donations_count)
  );
}

function isD1CampaignResponse(response: any, batch: any[]): boolean {
  if (batch.length > 0 && hasServerPaidCount(batch[0])) {
    return true;
  }
  return Boolean(
    response &&
      typeof response === "object" &&
      response.pagination &&
      response.paginated &&
      Array.isArray(response.data)
  );
}

function dedupeCampaignRows(list: any[], prefix = "row"): any[] {
  const byId = new Map<string, any>();
  list.forEach((row, index) => {
    const fallbackKey = prefix + "-" + String(index);
    const key = String(row?.id ?? row?.ID ?? row?.campaign_id ?? fallbackKey);
    if (!byId.has(key)) byId.set(key, row);
  });
  return Array.from(byId.values());
}

async function fetchAllCampaignPages(
  campaignStatusParam: string
): Promise<{ rows: any[]; isD1: boolean }> {
  const allRows: any[] = [];
  let currentPage = 1;
  let expectedTotal: number | null = null;
  let detectedD1 = false;
  const perPage = 100;

  while (true) {
    const qs = new URLSearchParams({
      page: String(currentPage),
      per_page: String(perPage),
      status: campaignStatusParam,
    });

    const response: any = await adminApi("campaigns?" + qs.toString());
    const batch = rowsFrom(response);

    if (currentPage === 1) {
      detectedD1 = isD1CampaignResponse(response, batch);
    }
    if (expectedTotal === null) {
      expectedTotal = totalFromResponse(response, batch.length);
    }

    allRows.push(...batch);

    const explicitHasMore =
      response?.has_more ??
      response?.paginated?.has_more ??
      response?.pagination?.has_more;

    if (
      batch.length === 0 ||
      explicitHasMore === false ||
      (expectedTotal !== null &&
        expectedTotal > 0 &&
        allRows.length >= expectedTotal) ||
      (explicitHasMore !== true && batch.length < perPage)
    ) {
      break;
    }

    currentPage += 1;
    if (currentPage > 200) break;
  }

  return {
    rows: dedupeCampaignRows(allRows, campaignStatusParam),
    isD1: detectedD1,
  };
}

/* -------------------------------------------------------------------------- */
/*                           AdminCampaignManager                             */
/* -------------------------------------------------------------------------- */

export default function AdminCampaignManager() {
  const router = useRouter();

  const [busy, setBusy] = useState<number | null>(null);
  const [approvingId, setApprovingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const [status, setStatus] = useState<CampaignFilterStatus>("all");
  const [showMoreCards, setShowMoreCards] = useState(false);

  const [search, setSearch] = useState("");
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  const [sortField, setSortField] = useState<SortField>(null);
  const [sortDir, setSortDir] = useState<SortDirection>("asc");
  const [selected, setSelected] = useState<number[]>([]);
  const [page, setPage] = useState(1);

  const [updateCampaign, setUpdateCampaign] = useState<any | null>(null);
  const [updateForm, setUpdateForm] = useState({ title: "", description: "" });
  const [updateImages, setUpdateImages] = useState<any[]>([]);
  const [uploadingUpdateImage, setUploadingUpdateImage] = useState(false);
  const [postingUpdate, setPostingUpdate] = useState(false);

  const [updatesCampaign, setUpdatesCampaign] = useState<any | null>(null);
  const [campaignUpdates, setCampaignUpdates] = useState<any[]>([]);
  const [updatesLoading, setUpdatesLoading] = useState(false);
  const [selectedUpdate, setSelectedUpdate] = useState<any | null>(null);
  const [updateComments, setUpdateComments] = useState<any[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);

  const [paidCounts, setPaidCounts] = useState<Record<number, number>>({});
  const fetchedPaidIdsRef = useRef<Set<number>>(new Set());

  const [trashCampaign, setTrashCampaign] = useState<any | null>(null);
  const [trashingCampaign, setTrashingCampaign] = useState(false);

  const [rejectCampaign, setRejectCampaign] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState("");
  const [rejectingCampaign, setRejectingCampaign] = useState(false);

  const [emptyTrashOpen, setEmptyTrashOpen] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const [bulkTrashOpen, setBulkTrashOpen] = useState(false);
  const [bulkTrashing, setBulkTrashing] = useState(false);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(event.target as Node)
      ) {
        setSearchDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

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

  const {
    data: directoryData,
    error: swrError,
    isLoading,
    isValidating,
    mutate: mutateDirectory,
  } = useSWR(
    "admin_campaigns_full_directory",
    async () => {
      const [primaryAll, primaryTrashed] = await Promise.all([
        fetchAllCampaignPages("all"),
        fetchAllCampaignPages("trashed").catch(() => ({
          rows: [] as any[],
          isD1: false,
        })),
      ]);

      let nonTrashRows = primaryAll.rows;
      let trashRows = primaryTrashed.rows;

      if (!primaryAll.isD1) {
        const extraStatuses = [
          "pending",
          "funded",
          "completed",
          "declined",
          "cancelled",
          "draft",
          "trash",
        ];
        const extraResults = await Promise.allSettled(
          extraStatuses.map((st) => fetchAllCampaignPages(st))
        );
        const extraCombined: any[] = [];
        for (const res of extraResults) {
          if (res.status === "fulfilled") {
            extraCombined.push(...res.value.rows);
          }
        }
        const mergedAll = dedupeCampaignRows([
          ...nonTrashRows,
          ...trashRows,
          ...extraCombined,
        ]);
        nonTrashRows = mergedAll.filter(
          (r) => primaryCampaignStatus(r) !== "trashed"
        );
        trashRows = mergedAll.filter(
          (r) => primaryCampaignStatus(r) === "trashed"
        );
      } else {
        nonTrashRows = dedupeCampaignRows(nonTrashRows, "active").filter(
          (r) => primaryCampaignStatus(r) !== "trashed"
        );
        trashRows = dedupeCampaignRows(trashRows, "trashed").filter(
          (r) => primaryCampaignStatus(r) === "trashed"
        );
      }

      return {
        nonTrashRows,
        trashRows,
        isD1: primaryAll.isD1,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const nonTrashRows = directoryData?.nonTrashRows ?? [];
  const trashRows = directoryData?.trashRows ?? [];
  const allDirectoryRows = useMemo(
    () => dedupeCampaignRows([...nonTrashRows, ...trashRows]),
    [nonTrashRows, trashRows]
  );

  const loading = isLoading && !directoryData;
  const displayError =
    actionError ||
    (swrError instanceof Error
      ? swrError.message
      : swrError
        ? "Unable to load campaigns."
        : "");

  const refreshCampaigns = useCallback(async () => {
    fetchedPaidIdsRef.current.clear();
    setPaidCounts({});
    await mutateDirectory();
  }, [mutateDirectory]);

  const applyLocalStatusChange = useCallback(
    async (
      targetId: number,
      nextStatus: PrimaryStatusKey,
      reasonText?: string
    ) => {
      await mutateDirectory(
        (
          current:
            | { nonTrashRows: any[]; trashRows: any[]; isD1: boolean }
            | undefined
        ) => {
          if (!current) return current;
          const combined = dedupeCampaignRows([
            ...current.nonTrashRows,
            ...current.trashRows,
          ]).map((item: any) =>
            idOf(item) === targetId
              ? {
                  ...item,
                  status: nextStatus,
                  campaign_status: nextStatus,
                  post_status: nextStatus,
                  ...(reasonText !== undefined
                    ? {
                        last_decline_reason: reasonText,
                        decline_reason: reasonText,
                      }
                    : {}),
                }
              : item
          );

          return {
            ...current,
            nonTrashRows: combined.filter(
              (r) => primaryCampaignStatus(r) !== "trashed"
            ),
            trashRows: combined.filter(
              (r) => primaryCampaignStatus(r) === "trashed"
            ),
          };
        },
        { revalidate: true }
      );
    },
    [mutateDirectory]
  );

  function toggleSort(field: Exclude<SortField, null>) {
    if (sortField !== field) {
      setSortField(field);
      setSortDir("asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else {
      setSortField(null);
      setSortDir("asc");
    }
    setPage(1);
  }

  function sortIconFor(field: Exclude<SortField, null>): string {
    if (sortField !== field) return "solar:sort-vertical-linear";
    return sortDir === "asc"
      ? "solar:alt-arrow-up-bold"
      : "solar:alt-arrow-down-bold";
  }

  /* -------------------------------------------------------------------------- */
  /*               Date, Search & Summary Card Aggregations                     */
  /* -------------------------------------------------------------------------- */

  const matchesDateBounds = useCallback(
    (row: any): boolean => {
      if (!queryDates.start && !queryDates.end) return true;
      const ts = parseTimestamp(createdDate(row));
      if (Number.isNaN(ts)) return false;
      if (queryDates.start) {
        const startMs = new Date(`${queryDates.start}T00:00:00`).getTime();
        if (ts < startMs) return false;
      }
      if (queryDates.end) {
        const endMs = new Date(`${queryDates.end}T23:59:59.999`).getTime();
        if (ts > endMs) return false;
      }
      return true;
    },
    [queryDates.start, queryDates.end]
  );

  const searchDropdownCandidates = useMemo(() => {
    const sourcePool =
      status === "trashed"
        ? trashRows
        : allDirectoryRows.filter((r) => statusMatches(r, status));

    const dateFiltered = sourcePool.filter(matchesDateBounds);
    const trimmed = search.trim();
    if (!trimmed) {
      return dateFiltered.slice(0, 30);
    }

    const cleanId = trimmed.replace(/^#/, "").trim();
    return dateFiltered
      .filter((r) => matchesCampaignSearch(r, trimmed))
      .sort((a, b) => {
        const aExact = String(idOf(a)) === cleanId ? 1 : 0;
        const bExact = String(idOf(b)) === cleanId ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;
        return idOf(b) - idOf(a);
      })
      .slice(0, 30);
  }, [status, trashRows, allDirectoryRows, matchesDateBounds, search]);

  const filteredNonTrashBase = useMemo(
    () =>
      nonTrashRows.filter(
        (r) => matchesDateBounds(r) && matchesCampaignSearch(r, search)
      ),
    [nonTrashRows, matchesDateBounds, search]
  );

  const filteredTrashBase = useMemo(
    () =>
      trashRows.filter(
        (r) => matchesDateBounds(r) && matchesCampaignSearch(r, search)
      ),
    [trashRows, matchesDateBounds, search]
  );

  const summaryCounts = useMemo(() => {
    const counts: Record<CampaignFilterStatus, number> = {
      all: filteredNonTrashBase.length,
      published: 0,
      pending: 0,
      funded: 0,
      completed: 0,
      draft: 0,
      declined: 0,
      cancelled: 0,
      trashed: filteredTrashBase.length,
      visible: 0,
      hide: 0,
      resume: 0,
      pause: 0,
      end: 0,
    };

    for (const row of filteredNonTrashBase) {
      const pStatus = primaryCampaignStatus(row);
      counts[pStatus] = (counts[pStatus] ?? 0) + 1;

      if (isCampaignEnded(row)) counts.end += 1;
      if (isCampaignHidden(row)) {
        counts.hide += 1;
      } else {
        counts.visible += 1;
      }
      if (isCampaignPaused(row)) {
        counts.pause += 1;
      } else {
        counts.resume += 1;
      }
    }

    return counts;
  }, [filteredNonTrashBase, filteredTrashBase]);

  const visibleRows = useMemo(() => {
    const basePool =
      status === "trashed"
        ? filteredTrashBase
        : filteredNonTrashBase.filter((r) => statusMatches(r, status));

    if (!sortField) return basePool;

    const dirMultiplier = sortDir === "asc" ? 1 : -1;

    return [...basePool].sort((a, b) => {
      if (sortField === "status") {
        const stA = primaryCampaignStatus(a);
        const stB = primaryCampaignStatus(b);
        const rankA = STATUS_SORT_ORDER[stA] ?? 99;
        const rankB = STATUS_SORT_ORDER[stB] ?? 99;
        if (rankA !== rankB) return (rankA - rankB) * dirMultiplier;
        return idOf(b) - idOf(a);
      }

      if (sortField === "id") {
        return (idOf(a) - idOf(b)) * dirMultiplier;
      }

      if (sortField === "title") {
        const titleA = String(a?.title ?? a?.campaign_name ?? "");
        const titleB = String(b?.title ?? b?.campaign_name ?? "");
        return (
          titleA.localeCompare(titleB, undefined, { sensitivity: "base" }) *
          dirMultiplier
        );
      }

      if (sortField === "goal") {
        const diff = raised(a) - raised(b);
        if (diff !== 0) return diff * dirMultiplier;
        return (goal(a) - goal(b)) * dirMultiplier;
      }

      if (sortField === "donations") {
        const countA = hasServerPaidCount(a)
          ? a.paid_donations_count
          : paidCounts[idOf(a)] ?? 0;
        const countB = hasServerPaidCount(b)
          ? b.paid_donations_count
          : paidCounts[idOf(b)] ?? 0;
        return (countA - countB) * dirMultiplier;
      }

      if (sortField === "created") {
        return (createdTimestamp(a) - createdTimestamp(b)) * dirMultiplier;
      }

      return 0;
    });
  }, [
    status,
    filteredTrashBase,
    filteredNonTrashBase,
    sortField,
    sortDir,
    paidCounts,
  ]);

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / 10));
  const pageRows = useMemo(
    () => visibleRows.slice((page - 1) * 10, page * 10),
    [visibleRows, page]
  );

  useEffect(() => {
    setPage(1);
    setSelected([]);
  }, [status, search, queryDates.start, queryDates.end]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    const missingRows = pageRows.filter((r: any) => {
      if (hasServerPaidCount(r)) return false;
      const cid = idOf(r);
      return cid > 0 && !fetchedPaidIdsRef.current.has(cid);
    });

    if (!missingRows.length) return;

    let cancelled = false;
    const idsToFetch = missingRows.map((r: any) => idOf(r));
    idsToFetch.forEach((cid) => fetchedPaidIdsRef.current.add(cid));

    void Promise.all(
      idsToFetch.map(async (cid) => {
        try {
          const result = await adminApi(
            "donations/paginated?page=1&per_page=100&campaign_id=" +
              String(cid) +
              "&orderby=id&order=desc&include_summary=0"
          );
          const donationRows = rowsFrom(result);
          const count = donationRows.filter((d: any) => {
            const dStatus = String(d?.status ?? "").trim().toLowerCase();
            const payment = String(d?.payment_status ?? "").trim().toLowerCase();
            if (dStatus) {
              return [
                "paid",
                "completed",
                "complete",
                "successful",
                "success",
                "approved",
              ].includes(dStatus);
            }
            return payment === "paid";
          }).length;
          return [cid, count] as const;
        } catch {
          fetchedPaidIdsRef.current.delete(cid);
          return [cid, 0] as const;
        }
      })
    ).then((entries) => {
      if (!cancelled) {
        setPaidCounts((current) => ({
          ...current,
          ...Object.fromEntries(entries),
        }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [pageRows]);

  /* -------------------------------------------------------------------------- */
  /*                               Mutations                                    */
  /* -------------------------------------------------------------------------- */

  async function post(id: number, path: string, payload: any, msg: string) {
    setBusy(id);
    setActionError("");
    setNotice("");
    try {
      const data: any = await adminApi(path, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setNotice(data?.message || msg);
      await refreshCampaigns();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  }

  async function approve(r: any) {
    const id = idOf(r);
    if (!id) return;
    setBusy(id);
    setApprovingId(id);
    setActionError("");
    setNotice("");
    try {
      const data: any = await adminApi(
        "campaign/" + String(id) + "/update-status",
        {
          method: "POST",
          body: JSON.stringify({ status: "published" }),
        }
      );
      setNotice(data?.message || "Campaign approved and published.");
      await applyLocalStatusChange(id, "published");
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to approve campaign."
      );
    } finally {
      setApprovingId(null);
      setBusy(null);
    }
  }

  function openRejectDialog(r: any) {
    setRejectCampaign(r);
    setRejectReason("");
    setRejectError("");
  }

  async function submitRejectCampaign(e?: FormEvent) {
    if (e) e.preventDefault();
    if (!rejectCampaign) return;

    const trimmedReason = rejectReason.trim();
    if (!trimmedReason) {
      setRejectError("Please enter a reason for rejecting this campaign.");
      return;
    }

    const id = idOf(rejectCampaign);
    setRejectingCampaign(true);
    setBusy(id);
    setRejectError("");
    setActionError("");
    setNotice("");

    try {
      const data: any = await adminApi(
        "campaign/" + String(id) + "/update-status",
        {
          method: "POST",
          body: JSON.stringify({
            status: "declined",
            decline_reason: trimmedReason,
          }),
        }
      );
      setNotice(data?.message || "Campaign rejected.");
      setRejectCampaign(null);
      setRejectReason("");
      await applyLocalStatusChange(id, "declined", trimmedReason);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Unable to reject campaign.";
      setRejectError(msg);
      setActionError(msg);
    } finally {
      setRejectingCampaign(false);
      setBusy(null);
    }
  }

  async function createDraft() {
    setBusy(-1);
    setActionError("");
    setNotice("");
    try {
      const token = adminToken();
      if (!token) throw new Error("Please sign in to create a campaign.");
      const response = await fetch("/api/campaigns/create-draft", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      });
      const data: any = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.message || "Unable to create campaign draft.");
      }
      const campaignId = Number(
        data?.data?.id ??
          data?.data?.campaign_id ??
          data?.campaign?.id ??
          data?.campaign_id ??
          data?.id ??
          0
      );
      if (!campaignId) {
        throw new Error(
          "Campaign draft was created but no campaign ID was returned."
        );
      }
      router.push("/dashboard/campaigns/" + String(campaignId) + "/edit");
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to create campaign draft."
      );
    } finally {
      setBusy(null);
    }
  }

  async function duplicate(r: any) {
    const id = idOf(r);
    setBusy(id);
    setActionError("");
    try {
      const full: any = dataFrom(await adminApi("campaigns/" + String(id)));
      const source = full?.campaign ?? full;
      const payload: Record<string, any> = {};
      const copyFields = [
        "description",
        "story",
        "images",
        "video",
        "category",
        "sub_category",
        "start_date",
        "end_date",
        "location",
        "tags",
        "fundraiser_id",
        "collaborators",
        "show_collaborator_list",
        "risk",
        "has_goal",
        "goal_type",
        "reaching_action",
        "confirmation_title",
        "confirmation_description",
        "provide_confirmation_pdf_receipt",
        "goal_amount",
        "allow_custom_donation",
        "min_donation_amount",
        "max_donation_amount",
        "suggested_option_type",
        "suggested_options",
        "faqs",
        "author_id",
      ];
      for (const field of copyFields) {
        if (source?.[field] !== undefined) payload[field] = source[field];
      }
      const baseTitle = source?.title || r?.title || "Campaign " + String(id);
      payload.title = "Copy of " + String(baseTitle);
      payload.status = "draft";
      const result: any = await adminApi("campaigns/create", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setNotice(result?.message || "Campaign copied successfully.");
      await refreshCampaigns();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to copy campaign."
      );
    } finally {
      setBusy(null);
    }
  }

  function trash(r: any) {
    setTrashCampaign(r);
  }

  async function confirmTrashCampaign() {
    if (!trashCampaign) return;
    const id = idOf(trashCampaign);
    setTrashingCampaign(true);
    setActionError("");
    setNotice("");
    try {
      const data: any = await adminApi("campaign/" + String(id) + "/delete", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice(data?.message || "Campaign moved to trash.");
      setTrashCampaign(null);
      await refreshCampaigns();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to move campaign to trash."
      );
    } finally {
      setTrashingCampaign(false);
    }
  }

  async function restore(r: any) {
    const id = idOf(r);
    await post(
      id,
      "campaign/" + String(id) + "/restore",
      {},
      "Campaign restored."
    );
  }

  async function feature(r: any, value: boolean) {
    const id = idOf(r);
    await post(
      id,
      "campaign/update-featured-status",
      { ids: [id], is_featured: value },
      value ? "Campaign featured." : "Campaign unfeatured."
    );
  }

  function openPostUpdate(r: any) {
    setUpdateCampaign(r);
    setUpdateForm({ title: "", description: "" });
    setUpdateImages([]);
    setActionError("");
  }

  async function uploadUpdateImages(files: FileList | null) {
    if (!files?.length) return;
    const token = adminToken();
    if (!token) {
      setActionError("Please sign in to upload media.");
      return;
    }
    setUploadingUpdateImage(true);
    setActionError("");
    try {
      const form = new FormData();
      Array.from(files).forEach((file) => form.append("images[]", file));
      const response = await fetch("/api/campaigns/media", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        body: form,
      });
      const data: any = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.message || "Image upload failed.");
      const uploaded = Array.isArray(data?.images)
        ? data.images
        : Array.isArray(data?.data?.images)
          ? data.data.images
          : [];
      setUpdateImages((current) => [...current, ...uploaded]);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Image upload failed.");
    } finally {
      setUploadingUpdateImage(false);
    }
  }

  async function submitPostUpdate() {
    if (!updateCampaign) return;
    const title = updateForm.title.trim();
    const description = updateForm.description.trim();
    if (!title || !description) {
      setActionError(
        "Title and description are required for a campaign update."
      );
      return;
    }
    setPostingUpdate(true);
    setActionError("");
    setNotice("");
    try {
      const slug = stripTrailingHyphens(
        title
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, "-")
      );
      const result: any = await adminApi("campaign/update/create", {
        method: "POST",
        body: JSON.stringify({
          campaign_id: idOf(updateCampaign),
          title,
          slug,
          description,
          image: updateImages,
        }),
      });
      setNotice(result?.message || "Campaign update posted successfully.");
      setUpdateCampaign(null);
      setUpdateImages([]);
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to post campaign update."
      );
    } finally {
      setPostingUpdate(false);
    }
  }

  function campaignUpdateId(row: any) {
    return Number(
      row?.id ?? row?.ID ?? row?.campaign_update_id ?? row?.post_id ?? 0
    );
  }

  async function openUpdates(r: any) {
    const campaignId = idOf(r);
    setUpdatesCampaign(r);
    setCampaignUpdates([]);
    setSelectedUpdate(null);
    setUpdateComments([]);
    setUpdatesLoading(true);
    setActionError("");
    try {
      const qs = new URLSearchParams({
        page: "1",
        per_page: "50",
        campaign_id: String(campaignId),
      });
      setCampaignUpdates(
        rowsFrom(
          await adminApi("campaign/updates/paginated?" + qs.toString())
        )
      );
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to load campaign updates."
      );
    } finally {
      setUpdatesLoading(false);
    }
  }

  async function openUpdateDetail(update: any) {
    const id = campaignUpdateId(update);
    if (!id) return;
    setSelectedUpdate(update);
    setUpdateComments([]);
    setCommentsLoading(true);
    setCommentText("");
    try {
      const [detailResult, commentsResult] = await Promise.allSettled([
        adminApi("campaign/update/" + String(id) + "/detail"),
        adminApi(
          "campaign/update/comments/paginated?page=1&post_id=" + String(id)
        ),
      ]);
      if (detailResult.status === "fulfilled") {
        const detail = dataFrom(detailResult.value);
        setSelectedUpdate(
          detail?.update ?? detail?.campaign_update ?? detail?.post ?? detail
        );
      }
      if (commentsResult.status === "fulfilled") {
        setUpdateComments(rowsFrom(commentsResult.value));
      }
    } finally {
      setCommentsLoading(false);
    }
  }

  async function addUpdateComment() {
    const postId = campaignUpdateId(selectedUpdate);
    const content = commentText.trim();
    if (!postId || !content) return;
    setCommentBusy(true);
    setActionError("");
    try {
      await adminApi("campaign/update/comment/create", {
        method: "POST",
        body: JSON.stringify({ post_id: postId, content }),
      });
      setCommentText("");
      setUpdateComments(
        rowsFrom(
          await adminApi(
            "campaign/update/comments/paginated?page=1&post_id=" +
              String(postId)
          )
        )
      );
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to add comment."
      );
    } finally {
      setCommentBusy(false);
    }
  }

  function emptyTrash() {
    setEmptyTrashOpen(true);
  }

  async function confirmEmptyTrash() {
    setEmptyingTrash(true);
    setActionError("");
    setNotice("");
    try {
      const d: any = await adminApi("campaigns/empty-trash", {
        method: "POST",
        body: "{}",
      });
      setNotice(d?.message || "Campaign trash emptied.");
      setEmptyTrashOpen(false);
      await refreshCampaigns();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to empty trash."
      );
    } finally {
      setEmptyingTrash(false);
    }
  }

  async function bulk(action: string) {
    if (!selected.length) return;
    try {
      const d: any = await adminApi("campaigns/bulk-action", {
        method: "POST",
        body: JSON.stringify({ ids: selected, action }),
      });
      setNotice(d?.message || "Campaigns updated.");
      setSelected([]);
      await refreshCampaigns();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Bulk action failed.");
    }
  }

  async function confirmBulkTrash() {
    if (!selected.length) return;
    setBulkTrashing(true);
    try {
      await bulk("trash");
      setBulkTrashOpen(false);
    } finally {
      setBulkTrashing(false);
    }
  }

  const pageIds = useMemo(
    () => pageRows.map((r) => idOf(r)).filter((id) => id > 0),
    [pageRows]
  );
  const allSelected = useMemo(
    () => pageIds.length > 0 && pageIds.every((id) => selected.includes(id)),
    [pageIds, selected]
  );

  const toggleAll = () => {
    setSelected((current) => {
      if (allSelected) return current.filter((id) => !pageIds.includes(id));
      return Array.from(new Set([...current, ...pageIds]));
    });
  };

  const toggle = (id: number) =>
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id]
    );

  /* -------------------------------------------------------------------------- */
  /*           Top 4 Cards + Collapsible Extra Status Cards                     */
  /* -------------------------------------------------------------------------- */

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);
  const hasNonStatusFilters = Boolean(search.trim() || hasDateFilter);

  const pctShare = (count: number, secondary = false) => {
    const base = summaryCounts.all;
    const pct = base > 0 ? Math.round((count / base) * 100) : 0;
    return secondary ? `Secondary · ${pct}%` : `${pct}% of total`;
  };

  const summaryCards: SummaryCardItem[] = [
    // Always-visible Top 4 Cards
    {
      key: "all",
      label: "All",
      count: summaryCounts.all,
      subtitle: hasNonStatusFilters ? "Matching filters" : "Active directory",
      icon: "solar:layers-bold-duotone",
      iconBoxClass: "bg-primary/10 text-primary dark:bg-primary/20",
      activeCardClass:
        "border-primary bg-primary/[0.05] ring-1 ring-primary/30 dark:bg-primary/10",
    },
    {
      key: "published",
      label: "Published",
      count: summaryCounts.published,
      subtitle: pctShare(summaryCounts.published),
      icon: "solar:check-circle-bold-duotone",
      iconBoxClass:
        "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400",
      activeCardClass:
        "border-emerald-500 bg-emerald-500/[0.05] ring-1 ring-emerald-500/30 dark:bg-emerald-500/10",
    },
    {
      key: "pending",
      label: "Pending",
      count: summaryCounts.pending,
      subtitle: pctShare(summaryCounts.pending),
      icon: "solar:clock-circle-bold-duotone",
      iconBoxClass:
        "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400",
      activeCardClass:
        "border-amber-500 bg-amber-500/[0.05] ring-1 ring-amber-500/30 dark:bg-amber-500/10",
    },
    {
      key: "funded",
      label: "Funded",
      count: summaryCounts.funded,
      subtitle: pctShare(summaryCounts.funded),
      icon: "solar:confetti-bold-duotone",
      iconBoxClass:
        "bg-sky-500/10 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400",
      activeCardClass:
        "border-sky-500 bg-sky-500/[0.05] ring-1 ring-sky-500/30 dark:bg-sky-500/10",
    },

    // Collapsible Remaining 10 Cards (Primary + Secondary)
    {
      key: "completed",
      label: "Completed",
      count: summaryCounts.completed,
      subtitle: pctShare(summaryCounts.completed),
      icon: "solar:flag-2-bold-duotone",
      iconBoxClass:
        "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400",
      activeCardClass:
        "border-emerald-500 bg-emerald-500/[0.05] ring-1 ring-emerald-500/30 dark:bg-emerald-500/10",
    },
    {
      key: "draft",
      label: "Draft",
      count: summaryCounts.draft,
      subtitle: pctShare(summaryCounts.draft),
      icon: "solar:document-text-bold-duotone",
      iconBoxClass:
        "bg-slate-500/10 text-slate-600 dark:bg-slate-500/20 dark:text-slate-300",
      activeCardClass:
        "border-slate-500 bg-slate-500/[0.05] ring-1 ring-slate-500/30 dark:bg-slate-500/10",
    },
    {
      key: "declined",
      label: "Declined",
      count: summaryCounts.declined,
      subtitle: pctShare(summaryCounts.declined),
      icon: "solar:forbidden-circle-bold-duotone",
      iconBoxClass: "bg-error/10 text-error dark:bg-error/20",
      activeCardClass:
        "border-error bg-error/[0.05] ring-1 ring-error/30 dark:bg-error/10",
    },
    {
      key: "cancelled",
      label: "Cancelled",
      count: summaryCounts.cancelled,
      subtitle: pctShare(summaryCounts.cancelled),
      icon: "solar:close-square-bold-duotone",
      iconBoxClass:
        "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400",
      activeCardClass:
        "border-amber-500 bg-amber-500/[0.05] ring-1 ring-amber-500/30 dark:bg-amber-500/10",
    },
    {
      key: "trashed",
      label: "Trashed",
      count: summaryCounts.trashed,
      subtitle: "In trash",
      icon: "solar:trash-bin-trash-bold-duotone",
      iconBoxClass:
        "bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400",
      activeCardClass:
        "border-rose-500 bg-rose-500/[0.05] ring-1 ring-rose-500/30 dark:bg-rose-500/10",
    },
    {
      key: "visible",
      label: "Visible",
      count: summaryCounts.visible,
      subtitle: pctShare(summaryCounts.visible, true),
      icon: "solar:eye-bold-duotone",
      iconBoxClass:
        "bg-sky-500/10 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400",
      activeCardClass:
        "border-sky-500 bg-sky-500/[0.05] ring-1 ring-sky-500/30 dark:bg-sky-500/10",
    },
    {
      key: "hide",
      label: "Hidden",
      count: summaryCounts.hide,
      subtitle: pctShare(summaryCounts.hide, true),
      icon: "solar:eye-closed-bold-duotone",
      iconBoxClass:
        "bg-purple-500/10 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400",
      activeCardClass:
        "border-purple-500 bg-purple-500/[0.05] ring-1 ring-purple-500/30 dark:bg-purple-500/10",
    },
    {
      key: "resume",
      label: "Resumed",
      count: summaryCounts.resume,
      subtitle: pctShare(summaryCounts.resume, true),
      icon: "solar:play-circle-bold-duotone",
      iconBoxClass: "bg-primary/10 text-primary dark:bg-primary/20",
      activeCardClass:
        "border-primary bg-primary/[0.05] ring-1 ring-primary/30 dark:bg-primary/10",
    },
    {
      key: "pause",
      label: "Paused",
      count: summaryCounts.pause,
      subtitle: pctShare(summaryCounts.pause, true),
      icon: "solar:pause-circle-bold-duotone",
      iconBoxClass:
        "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400",
      activeCardClass:
        "border-amber-500 bg-amber-500/[0.05] ring-1 ring-amber-500/30 dark:bg-amber-500/10",
    },
    {
      key: "end",
      label: "Ended",
      count: summaryCounts.end,
      subtitle: pctShare(summaryCounts.end, true),
      icon: "solar:flag-bold-duotone",
      iconBoxClass:
        "bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400",
      activeCardClass:
        "border-rose-500 bg-rose-500/[0.05] ring-1 ring-rose-500/30 dark:bg-rose-500/10",
    },
  ];

  const topSummaryCards = summaryCards.slice(0, 4);
  const extraSummaryCards = summaryCards.slice(4);
  const isCollapsedFilterActive = extraSummaryCards.some(
    (card) => card.key === status
  );

  const renderSummaryCard = (card: SummaryCardItem) => {
    const isActive = status === card.key;
    return (
      <button
        key={card.key}
        type="button"
        aria-pressed={isActive}
        onClick={() => {
          setStatus((current) =>
            current === card.key && card.key !== "all" ? "all" : card.key
          );
          setPage(1);
        }}
        className={`group flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all ${
          isActive
            ? card.activeCardClass
            : "border-ld bg-white/60 hover:border-primary/40 hover:bg-lightgray/40 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
        }`}
      >
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold uppercase tracking-wider text-darklink">
            {card.label}
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-dark dark:text-white">
            {loading ? "…" : card.count.toLocaleString()}
          </p>
          <p className="mt-1 truncate text-xs text-darklink">
            {loading ? "Calculating…" : card.subtitle}
          </p>
        </div>

        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105 ${card.iconBoxClass}`}
        >
          <Icon icon={card.icon} className="text-xl" />
        </span>
      </button>
    );
  };

  return (
    <CardBox className="w-full !max-w-none">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Campaigns</h5>
            {isValidating && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-darklink">
            Review and manage campaigns across primary lifecycle and secondary
            visibility states.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {selected.length > 0 && (
            <>
              <Button variant="outline" onClick={() => bulk("publish")}>
                Approve selected
              </Button>
              <Button variant="outline" onClick={() => bulk("restore")}>
                <Icon icon="solar:restart-line-duotone" /> Restore selected
              </Button>
              <Button
                variant="outline"
                onClick={() => setBulkTrashOpen(true)}
              >
                Trash selected
              </Button>
            </>
          )}
          <Button variant="outline" onClick={emptyTrash}>
            <Icon icon="solar:trash-bin-trash-line-duotone" /> Empty trash
          </Button>
          <Button
            type="button"
            disabled={busy === -1}
            onClick={() => void createDraft()}
          >
            <Icon icon="solar:add-circle-line-duotone" />
            {busy === -1 ? "Creating…" : "New Campaign"}
          </Button>
        </div>
      </div>

      {/* First Row: Top 4 Summary Cards */}
      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        {topSummaryCards.map(renderSummaryCard)}
      </div>

      {/* Icon Button Divider to Expand / Collapse Remaining Status Cards */}
      <div className="mt-3 flex items-center">
        <div className="h-px flex-1 bg-gray-200/80 dark:bg-gray-800" />
        <button
          type="button"
          onClick={() => setShowMoreCards((prev) => !prev)}
          aria-expanded={showMoreCards}
          aria-label={
            showMoreCards
              ? "Hide additional status cards"
              : "Show additional status cards"
          }
          title={
            showMoreCards
              ? "Hide additional status cards"
              : `Show ${extraSummaryCards.length} more status cards`
          }
          className={`relative mx-3 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition-all ${
            showMoreCards || isCollapsedFilterActive
              ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
              : "border-ld bg-white text-darklink shadow-xs hover:border-primary/40 hover:bg-lightgray/60 hover:text-primary dark:bg-darkgray dark:hover:bg-white/10"
          }`}
        >
          <Icon
            icon="solar:alt-arrow-down-linear"
            className={`text-base transition-transform duration-200 ${
              showMoreCards ? "rotate-180" : ""
            }`}
          />
          {!showMoreCards && isCollapsedFilterActive && (
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-white dark:ring-darkgray" />
          )}
        </button>
        <div className="h-px flex-1 bg-gray-200/80 dark:bg-gray-800" />
      </div>

      {/* Collapsible Remaining 10 Status Cards */}
      {showMoreCards && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
          {extraSummaryCards.map(renderSummaryCard)}
        </div>
      )}

      {/* Filter Bar: Click-to-Open Campaign Search Dropdown + Grouped Status Filter + Date Range */}
      <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_220px_240px]">
        {/* Search Input with Click-to-Open Image + Title + ID Dropdown */}
        <div ref={searchBoxRef} className="relative">
          <Icon
            icon="solar:magnifer-line-duotone"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-darklink"
          />
          <input
            type="text"
            value={search}
            onFocus={() => setSearchDropdownOpen(true)}
            onClick={() => setSearchDropdownOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSearchDropdownOpen(false);
              }
            }}
            onChange={(e) => {
              setSearch(e.target.value);
              setSearchDropdownOpen(true);
              setPage(1);
            }}
            placeholder="Search campaign name or #ID..."
            className="w-full rounded-md border border-ld bg-transparent py-2.5 pl-10 pr-9 outline-none focus:border-primary"
          />

          {search ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearch("");
                setPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-darklink hover:text-dark dark:hover:text-white"
            >
              <Icon
                icon="solar:close-circle-line-duotone"
                className="text-base"
              />
            </button>
          ) : (
            <button
              type="button"
              aria-label="Toggle campaign list"
              onClick={() => setSearchDropdownOpen((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-darklink hover:text-dark dark:hover:text-white"
            >
              <Icon
                icon={
                  searchDropdownOpen
                    ? "solar:alt-arrow-up-linear"
                    : "solar:alt-arrow-down-linear"
                }
                className="text-sm"
              />
            </button>
          )}

          {searchDropdownOpen && !loading && (
            <div className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-ld bg-white shadow-xl dark:bg-darkgray">
              <div className="flex items-center justify-between border-b border-ld px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-darklink">
                <span>
                  {search.trim()
                    ? `Matching Campaigns (${searchDropdownCandidates.length})`
                    : `Select Campaign (${STATUS_FILTER_LABELS[status]})`}
                </span>
                {search.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="font-medium normal-case text-primary hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="max-h-72 overflow-y-auto p-1.5">
                {searchDropdownCandidates.length === 0 ? (
                  <div className="px-3 py-6 text-center text-sm text-darklink">
                    No campaigns match &ldquo;{search.trim()}&rdquo;.
                  </div>
                ) : (
                  searchDropdownCandidates.map((r: any) => {
                    const rid = idOf(r);
                    const image = getSafeImage(r);
                    const pSt = primaryCampaignStatus(r);
                    const pVisual = getPrimaryStatusVisual(pSt);

                    return (
                      <div
                        key={rid}
                        className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 transition-colors hover:bg-lightgray/70 dark:hover:bg-white/[0.06]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSearch(`#${rid}`);
                            setSearchDropdownOpen(false);
                            setPage(1);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          {image ? (
                            <img
                              src={image}
                              alt=""
                              className="h-10 w-10 shrink-0 rounded-lg object-cover shadow-xs"
                            />
                          ) : (
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-lightgray text-darklink dark:bg-dark">
                              <Icon
                                icon="solar:gallery-bold-duotone"
                                className="text-lg"
                              />
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-dark dark:text-white">
                              {r?.title || `Campaign #${rid}`}
                            </span>
                            <span className="mt-0.5 flex items-center gap-2 text-xs text-darklink">
                              <span className="tabular-nums font-medium">
                                #{rid}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${pVisual.pillClassName}`}
                              >
                                {pVisual.label}
                              </span>
                            </span>
                          </span>
                        </button>

                        <Link
                          href={`/dashboard/campaigns/${rid}/overview`}
                          onClick={() => setSearchDropdownOpen(false)}
                          title="Open campaign overview"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ld text-darklink transition-colors hover:border-primary/40 hover:text-primary"
                        >
                          <Icon
                            icon="solar:chart-2-line-duotone"
                            className="text-base"
                          />
                        </Link>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Status Dropdown (Primary & Secondary Groups) */}
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as CampaignFilterStatus);
            setPage(1);
          }}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5 outline-none focus:border-primary"
        >
          <option value="all">All statuses</option>
          <optgroup label="Primary Status">
            <option value="published">Published</option>
            <option value="pending">Pending</option>
            <option value="funded">Funded</option>
            <option value="completed">Completed</option>
            <option value="draft">Draft</option>
            <option value="declined">Declined</option>
            <option value="cancelled">Cancelled</option>
            <option value="trashed">Trashed</option>
          </optgroup>
          <optgroup label="Secondary Status">
            <option value="visible">Visible</option>
            <option value="hide">Hidden</option>
            <option value="resume">Resumed</option>
            <option value="pause">Paused</option>
            <option value="end">Ended</option>
          </optgroup>
        </select>

        {/* Date Preset Selector */}
        <DatePresetSelect
          value={dateRange}
          onChange={(nextValue) => {
            setDateRange(nextValue);
            if (nextValue !== "custom") setPage(1);
          }}
          startDate={startDate}
          endDate={endDate}
          onStartDateChange={setStartDate}
          onEndDateChange={(nextEnd) => {
            setEndDate(nextEnd);
            if (nextEnd) setPage(1);
          }}
          className="w-full"
        />
      </div>

      {/* Active Filter Chips */}
      {(status !== "all" ||
        search.trim() ||
        hasDateFilter ||
        sortField !== null) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Active filters:</span>
          {status !== "all" && (
            <button
              type="button"
              onClick={() => setStatus("all")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray dark:hover:bg-darkgray"
            >
              Status: {STATUS_FILTER_LABELS[status] || status} ×
            </button>
          )}
          {search.trim() && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray dark:hover:bg-darkgray"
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
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray dark:hover:bg-darkgray"
            >
              {dateRange === "custom"
                ? `Date: ${startDate || "…"} – ${endDate || "Select end"}`
                : `Date: ${dateRange.replaceAll("_", " ")}`}{" "}
              ×
            </button>
          )}
          {sortField !== null && (
            <button
              type="button"
              onClick={() => {
                setSortField(null);
                setSortDir("asc");
              }}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray dark:hover:bg-darkgray"
            >
              Sort: {sortField} ({sortDir}) ×
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setStatus("all");
              setSearch("");
              setDateRange("all");
              setStartDate("");
              setEndDate("");
              setSortField(null);
              setSortDir("asc");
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

      <div className="mt-4 flex justify-end">
        <ColumnVisibilityControl
          tableClass="admin-campaigns-table"
          columns={[
            "Select",
            "ID",
            "Featured",
            "Campaign Name",
            "Creator",
            "Goal",
            "Donations",
            "Date Created",
            "Status",
            "Actions",
          ]}
        />
      </div>

      {/* Table */}
      <div className="mt-4 overflow-x-auto">
        <Table className="admin-campaigns-table">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox checked={allSelected} onCheckedChange={toggleAll} />
              </TableHead>
              <TableHead>
                <button
                  type="button"
                  onClick={() => toggleSort("id")}
                  className="inline-flex items-center gap-1 font-semibold hover:text-primary"
                >
                  ID
                  <Icon icon={sortIconFor("id")} className="text-sm opacity-70" />
                </button>
              </TableHead>
              <TableHead>Featured</TableHead>
              <TableHead>
                <button
                  type="button"
                  onClick={() => toggleSort("title")}
                  className="inline-flex items-center gap-1 font-semibold hover:text-primary"
                >
                  Campaign Name
                  <Icon
                    icon={sortIconFor("title")}
                    className="text-sm opacity-70"
                  />
                </button>
              </TableHead>
              <TableHead>Creator</TableHead>
              <TableHead>
                <button
                  type="button"
                  onClick={() => toggleSort("goal")}
                  className="inline-flex items-center gap-1 font-semibold hover:text-primary"
                >
                  Goal
                  <Icon
                    icon={sortIconFor("goal")}
                    className="text-sm opacity-70"
                  />
                </button>
              </TableHead>
              <TableHead>
                <button
                  type="button"
                  onClick={() => toggleSort("donations")}
                  className="inline-flex items-center gap-1 font-semibold hover:text-primary"
                >
                  Donations
                  <Icon
                    icon={sortIconFor("donations")}
                    className="text-sm opacity-70"
                  />
                </button>
              </TableHead>
              <TableHead>
                <button
                  type="button"
                  onClick={() => toggleSort("created")}
                  className="inline-flex items-center gap-1 font-semibold hover:text-primary"
                >
                  Date Created
                  <Icon
                    icon={sortIconFor("created")}
                    className="text-sm opacity-70"
                  />
                </button>
              </TableHead>
              <TableHead>
                <button
                  type="button"
                  onClick={() => toggleSort("status")}
                  className="inline-flex items-center gap-1 font-semibold hover:text-primary"
                >
                  Status
                  <Icon
                    icon={sortIconFor("status")}
                    className="text-sm opacity-70"
                  />
                </button>
              </TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={10} className="py-10 text-center">
                  Loading campaigns…
                </TableCell>
              </TableRow>
            ) : visibleRows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={10}
                  className="py-10 text-center text-darklink"
                >
                  No campaigns found.
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((r) => {
                const id = idOf(r);
                const pSt = primaryCampaignStatus(r);
                const statusVisual = getPrimaryStatusVisual(pSt);
                const secBadges = activeSecondaryBadges(r);
                const isFeatured = featured(r);
                const isBusy = busy === id;
                const isApprovingThis = approvingId === id;
                const g = goal(r);
                const a = raised(r);
                const pct =
                  g > 0 ? Math.min(100, Math.round((a / g) * 100)) : 0;
                const pctWidth = String(pct) + "%";
                const imgUrl = getSafeImage(r);
                const donationCount = hasServerPaidCount(r)
                  ? r.paid_donations_count
                  : paidCounts[id];
                const rowCurrency = r.currency || USD_PREFIX;

                const canReviewStatus =
                  pSt === "pending" ||
                  pSt === "draft" ||
                  pSt === "declined" ||
                  pSt === "cancelled";

                return (
                  <TableRow key={id}>
                    <TableCell>
                      <Checkbox
                        checked={selected.includes(id)}
                        onCheckedChange={() => toggle(id)}
                      />
                    </TableCell>
                    <TableCell className="tabular-nums">#{id}</TableCell>
                    <TableCell>
                      <button
                        disabled={isBusy}
                        onClick={() => feature(r, !isFeatured)}
                        className="text-xl"
                        title={isFeatured ? "Unfeature" : "Feature"}
                      >
                        <Icon
                          icon={
                            isFeatured
                              ? "solar:star-bold"
                              : "solar:star-line-duotone"
                          }
                          className={`size-5 transition-colors ${
                            isFeatured
                              ? "text-amber-500 dark:text-amber-400"
                              : "text-slate-400 dark:text-slate-500"
                          }`}
                        />
                      </button>
                    </TableCell>
                    <TableCell>
                      <Link
                        className="flex items-center gap-3 font-medium hover:text-primary"
                        href={"/dashboard/campaigns/" + String(id) + "/edit"}
                      >
                        {imgUrl ? (
                          <img
                            src={imgUrl}
                            alt=""
                            className="h-11 w-11 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-lightgray text-darklink dark:bg-dark">
                            <Icon
                              icon="solar:gallery-bold-duotone"
                              className="text-lg"
                            />
                          </span>
                        )}
                        <span>
                          {r.title ||
                            r.campaign_name ||
                            "Campaign #" + String(id)}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>{creator(r)}</TableCell>
                    <TableCell>
                      {g > 0 ? (
                        <div className="min-w-48">
                          <div className="text-xs">{pct}% funded</div>
                          <div className="my-1 h-1.5 rounded-full bg-lightgray">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: pctWidth }}
                            />
                          </div>
                          <div className="text-xs text-darklink">
                            {money(a, rowCurrency)} of {money(g, rowCurrency)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-darklink">-No Goal Set-</span>
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {donationCount ?? "…"}
                    </TableCell>
                    <TableCell>{fmtDate(createdDate(r))}</TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1.5">
                        {pSt === "pending" ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void approve(r)}
                              title="Approve and publish campaign"
                              aria-label="Approve and publish campaign"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#bbf7d0] bg-[#dcfce7] text-[#166534] transition-colors hover:bg-[#bbf7d0] disabled:opacity-50 [.dark_&]:border-[#22c55e]/30 [.dark_&]:bg-[#22c55e]/15 [.dark_&]:text-[#4ade80] [.dark_&]:hover:bg-[#22c55e]/25"
                            >
                              <Icon
                                icon={
                                  isApprovingThis
                                    ? "solar:refresh-line-duotone"
                                    : "solar:check-circle-outline"
                                }
                                className={
                                  isApprovingThis
                                    ? "animate-spin text-lg"
                                    : "text-lg"
                                }
                              />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openRejectDialog(r)}
                              title="Reject campaign"
                              aria-label="Reject campaign"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#fecaca] bg-[#fee2e2] text-[#dc2626] transition-colors hover:bg-[#fecaca] disabled:opacity-50 [.dark_&]:border-[#ef4444]/30 [.dark_&]:bg-[#ef4444]/15 [.dark_&]:text-[#f87171] [.dark_&]:hover:bg-[#ef4444]/25"
                            >
                              <Icon
                                icon="solar:close-circle-outline"
                                className="text-lg"
                              />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-2 whitespace-nowrap">
                            <Icon
                              icon={statusVisual.icon}
                              className={`shrink-0 text-lg ${statusVisual.iconClassName}`}
                            />
                            <span className="text-sm text-dark dark:text-white">
                              {statusVisual.label}
                            </span>
                          </div>
                        )}

                        {secBadges.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {secBadges.map((b) => (
                              <span
                                key={b.key}
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${b.className}`}
                              >
                                <Icon icon={b.icon} className="text-xs" />
                                {b.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                          >
                            <Icon icon="solar:menu-dots-bold" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuItem onClick={() => openPostUpdate(r)}>
                            <Icon icon="solar:document-add-line-duotone" /> Post
                            an update
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => void openUpdates(r)}
                          >
                            <Icon icon="solar:notes-line-duotone" /> View
                            updates
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <Link
                              href={
                                "/dashboard/campaigns/" +
                                String(id) +
                                "/overview"
                              }
                            >
                              <Icon icon="solar:chart-2-line-duotone" />{" "}
                              Overview
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <Link href={"/campaign/" + String(id)}>
                              <Icon icon="solar:eye-line-duotone" /> Preview
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => void duplicate(r)}>
                            <Icon icon="solar:copy-line-duotone" /> Make a copy
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {canReviewStatus && (
                            <>
                              <DropdownMenuItem
                                onSelect={() => void approve(r)}
                                className="text-success focus:text-success"
                              >
                                <Icon icon="solar:check-circle-outline" />
                                Approve & Publish
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => openRejectDialog(r)}
                                className="text-error focus:text-error"
                              >
                                <Icon icon="solar:close-circle-outline" />
                                Reject
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                            </>
                          )}
                          {pSt === "trashed" ? (
                            <DropdownMenuItem onClick={() => restore(r)}>
                              <Icon icon="solar:restart-line-duotone" />
                              Restore
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              className="text-error focus:text-error"
                              onClick={() => trash(r)}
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
        totalRecords={visibleRows.length}
        pageSize={10}
        recordLabel="campaigns"
        onPageChange={setPage}
      />

      {/* Reject Dialog */}
      <Dialog
        open={Boolean(rejectCampaign)}
        onOpenChange={(open) => {
          if (!open && !rejectingCampaign) {
            setRejectCampaign(null);
            setRejectReason("");
            setRejectError("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject campaign</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitRejectCampaign} className="space-y-4">
            <p className="text-sm text-darklink">
              Enter a reject reason for{" "}
              <span className="font-medium text-dark dark:text-white">
                {rejectCampaign?.title ||
                  rejectCampaign?.campaign_name ||
                  "Campaign #" +
                    (rejectCampaign ? String(idOf(rejectCampaign)) : "")}
              </span>
              .
            </p>
            <div>
              <input
                type="text"
                autoFocus
                value={rejectReason}
                onChange={(e) => {
                  setRejectReason(e.target.value);
                  if (rejectError) setRejectError("");
                }}
                placeholder="Reason for rejecting this campaign..."
                className="w-full rounded-md border border-ld bg-transparent px-3 py-2.5 text-sm text-dark dark:text-white"
              />
              {rejectError && (
                <p className="mt-1.5 text-xs text-error">{rejectError}</p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={rejectingCampaign}
                onClick={() => {
                  setRejectCampaign(null);
                  setRejectReason("");
                  setRejectError("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={rejectingCampaign || !rejectReason.trim()}
              >
                <Icon icon="solar:close-circle-outline" />
                {rejectingCampaign ? "Rejecting…" : "Reject Campaign"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Empty Trash Dialog */}
      <Dialog
        open={emptyTrashOpen}
        onOpenChange={(open) => {
          if (!emptyingTrash) setEmptyTrashOpen(open);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Empty campaign trash?</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-darklink">
              Permanently delete all trashed campaigns? This action cannot be
              undone.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={emptyingTrash}
                onClick={() => setEmptyTrashOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={emptyingTrash}
                onClick={() => void confirmEmptyTrash()}
              >
                <Icon icon="solar:trash-bin-trash-line-duotone" />
                {emptyingTrash ? "Deleting…" : "Empty Trash"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Bulk Trash Dialog */}
      <Dialog
        open={bulkTrashOpen}
        onOpenChange={(open) => {
          if (!bulkTrashing) setBulkTrashOpen(open);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Move selected campaigns to trash?</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-darklink">
              Are you sure you want to move{" "}
              <span className="font-medium text-dark dark:text-white">
                {selected.length} selected campaign
                {selected.length === 1 ? "" : "s"}
              </span>{" "}
              to trash?
            </p>
            <p className="text-sm text-darklink">
              You can restore them later from the Trashed filter.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={bulkTrashing}
                onClick={() => setBulkTrashOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={bulkTrashing}
                onClick={() => void confirmBulkTrash()}
              >
                <Icon icon="solar:trash-bin-trash-line-duotone" />
                {bulkTrashing ? "Moving…" : "Move to Trash"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Single Campaign Trash Dialog */}
      <Dialog
        open={Boolean(trashCampaign)}
        onOpenChange={(open) => {
          if (!open && !trashingCampaign) setTrashCampaign(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Move campaign to trash?</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-darklink">
              Are you sure you want to move{" "}
              <span className="font-medium text-dark dark:text-white">
                {trashCampaign?.title ||
                  trashCampaign?.campaign_name ||
                  "Campaign #" +
                    (trashCampaign ? String(idOf(trashCampaign)) : "")}
              </span>{" "}
              to trash?
            </p>
            <p className="text-sm text-darklink">
              You can restore this campaign later from the Trashed filter.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={trashingCampaign}
                onClick={() => setTrashCampaign(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={trashingCampaign}
                onClick={() => void confirmTrashCampaign()}
              >
                <Icon icon="solar:trash-bin-trash-line-duotone" />
                {trashingCampaign ? "Moving…" : "Move to trash"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Post Update Dialog */}
      <Dialog
        open={Boolean(updateCampaign)}
        onOpenChange={(v) => !v && setUpdateCampaign(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Post an update</DialogTitle>
          </DialogHeader>
          {updateCampaign && (
            <div className="rounded-md border border-ld p-4">
              <div className="font-medium">
                {updateCampaign.title ||
                  "Campaign #" + String(idOf(updateCampaign))}
              </div>
              <div className="text-sm text-darklink">
                by {creator(updateCampaign)}
              </div>
            </div>
          )}
          <label className="text-sm">
            Title
            <input
              value={updateForm.title}
              onChange={(e) =>
                setUpdateForm({ ...updateForm, title: e.target.value })
              }
              placeholder="e.g. We already reached 50% of the revenue!"
              className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2.5"
            />
          </label>
          <div>
            <div className="mb-1 text-sm">Image</div>
            <label className="flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed border-ld bg-lightgray/30 px-4 text-center">
              <Icon
                icon="solar:gallery-add-line-duotone"
                className="text-3xl"
              />
              <span className="text-sm text-darklink">
                {uploadingUpdateImage
                  ? "Uploading…"
                  : "Click to upload an update image"}
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                disabled={uploadingUpdateImage}
                onChange={(e) => uploadUpdateImages(e.target.files)}
              />
            </label>
            {updateImages.length > 0 && (
              <div className="mt-2 text-xs text-darklink">
                {updateImages.length} image
                {updateImages.length === 1 ? "" : "s"} uploaded.
              </div>
            )}
          </div>
          <label className="text-sm">
            Description
            <textarea
              value={updateForm.description}
              onChange={(e) =>
                setUpdateForm({ ...updateForm, description: e.target.value })
              }
              rows={5}
              className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2.5"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setUpdateCampaign(null)}
              disabled={postingUpdate}
            >
              Cancel
            </Button>
            <Button
              onClick={submitPostUpdate}
              disabled={postingUpdate || uploadingUpdateImage}
            >
              {postingUpdate ? "Posting…" : "Post"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* View Updates & Comments Dialog */}
      <Dialog
        open={Boolean(updatesCampaign)}
        onOpenChange={(v) => {
          if (!v) {
            setUpdatesCampaign(null);
            setSelectedUpdate(null);
          }
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Campaign updates</DialogTitle>
          </DialogHeader>
          {updatesCampaign && (
            <div className="flex items-center justify-between rounded-md border border-ld p-4">
              <div>
                <div className="font-medium">
                  {updatesCampaign.title ||
                    "Campaign #" + String(idOf(updatesCampaign))}
                </div>
                <div className="text-sm text-darklink">
                  Published updates for this campaign
                </div>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  const r = updatesCampaign;
                  setUpdatesCampaign(null);
                  openPostUpdate(r);
                }}
              >
                <Icon icon="solar:add-circle-line-duotone" /> New update
              </Button>
            </div>
          )}
          <div className="max-h-[60vh] overflow-y-auto">
            {updatesLoading ? (
              <div className="py-10 text-center text-darklink">
                Loading updates…
              </div>
            ) : campaignUpdates.length === 0 ? (
              <div className="py-10 text-center text-darklink">
                No updates have been posted for this campaign.
              </div>
            ) : !selectedUpdate ? (
              <div className="divide-y divide-border">
                {campaignUpdates.map((u) => {
                  const uid = campaignUpdateId(u);
                  return (
                    <button
                      key={uid || JSON.stringify(u)}
                      type="button"
                      onClick={() => openUpdateDetail(u)}
                      className="w-full px-2 py-4 text-left hover:bg-lightgray/30"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="font-medium">
                            {u?.title ||
                              u?.post_title ||
                              "Update #" + String(uid)}
                          </div>
                          <div className="mt-1 line-clamp-2 text-sm text-darklink">
                            {u?.description ||
                              u?.content ||
                              u?.post_content ||
                              ""}
                          </div>
                        </div>
                        <div className="whitespace-nowrap text-xs text-darklink">
                          {fmtDate(
                            u?.date_created ||
                              u?.created_at ||
                              u?.date ||
                              u?.post_date
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-4 p-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelectedUpdate(null);
                    setUpdateComments([]);
                  }}
                >
                  <Icon icon="solar:arrow-left-line-duotone" /> Back to updates
                </Button>
                <div>
                  <h6 className="text-lg font-semibold">
                    {selectedUpdate?.title ||
                      selectedUpdate?.post_title ||
                      "Campaign update"}
                  </h6>
                  <div className="mt-1 text-xs text-darklink">
                    {fmtDate(
                      selectedUpdate?.date_created ||
                        selectedUpdate?.created_at ||
                        selectedUpdate?.date ||
                        selectedUpdate?.post_date
                    )}
                  </div>
                  <div className="mt-3 whitespace-pre-wrap text-sm">
                    {selectedUpdate?.description ||
                      selectedUpdate?.content ||
                      selectedUpdate?.post_content ||
                      ""}
                  </div>
                </div>
                <div className="border-t border-border pt-4">
                  <div className="mb-3 font-medium">Comments</div>
                  {commentsLoading ? (
                    <div className="text-sm text-darklink">
                      Loading comments…
                    </div>
                  ) : updateComments.length === 0 ? (
                    <div className="text-sm text-darklink">No comments yet.</div>
                  ) : (
                    <div className="space-y-3">
                      {updateComments.map((c, i) => {
                        const rawCommentDate =
                          c?.date_created || c?.created_at || c?.date;
                        return (
                          <div
                            key={c?.id || c?.comment_id || i}
                            className="rounded-md border border-ld p-3"
                          >
                            <div className="text-sm">
                              {c?.content ||
                                c?.comment_content ||
                                c?.message ||
                                ""}
                            </div>
                            <div className="mt-1 text-xs text-darklink">
                              {c?.author_name || c?.user?.name || c?.name || ""}
                              {rawCommentDate
                                ? " • " + fmtDate(rawCommentDate)
                                : ""}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="mt-4 flex gap-2">
                    <input
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add a comment…"
                      className="flex-1 rounded-md border border-ld bg-transparent px-3 py-2.5"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void addUpdateComment();
                        }
                      }}
                    />
                    <Button
                      onClick={addUpdateComment}
                      disabled={commentBusy || !commentText.trim()}
                    >
                      {commentBusy ? "Posting…" : "Comment"}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </CardBox>
  );
}