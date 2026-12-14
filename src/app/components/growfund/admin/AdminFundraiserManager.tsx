"use client";

import Link from "next/link";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import CardBox from "@/app/components/shared/CardBox";
import ColumnVisibilityControl from "@/app/components/growfund/shared/ColumnVisibilityControl";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import {
  adminApi,
  dataFrom,
  fmtDate,
  idOf,
  nameOf,
  rowsFrom,
} from "./adminApi";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";

const blank = {
  first_name: "",
  last_name: "",
  email: "",
  username: "",
  password: "",
  phone: "",
  image: "",
};

const WP_STATUS_GROUPS: Record<string, string[]> = {
  pending: ["pending", "review", "submitted", "inactive"],
  approved: ["approved", "active"],
  declined: ["inactive", "declined", "rejected", "denied"],
  trash: ["trash", "trashed"],
};

const STATUS_FILTER_LABELS: Record<string, string> = {
  all: "All",
  approved: "Approved",
  declined: "Rejected",
  pending: "Pending",
  trash: "Trash",
};

function isTrashedStatus(status: string) {
  return status === "trash" || status === "trashed";
}

function statusVariant(
  status: string
): "lightSuccess" | "lightError" | "lightWarning" | "lightPrimary" {
  if (status === "approved" || status === "active") {
    return "lightSuccess";
  }

  if (
    ["declined", "rejected", "denied", "trash", "trashed"].includes(status)
  ) {
    return "lightError";
  }

  if (["pending", "review", "submitted", "inactive"].includes(status)) {
    return "lightWarning";
  }

  return "lightPrimary";
}

function declineReasonOf(r: any) {
  const sources = [
    r,
    r?.fundraiser,
    r?.profile,
    r?.data,
    r?.__overview?.fundraiser,
    r?.__overview?.profile,
    r?.__overview,
  ];

  for (const source of sources) {
    if (!source || typeof source !== "object") continue;

    let reason = source?.decline_reason ?? source?.declineReason;
    if (!reason) continue;

    if (typeof reason === "string") {
      const trimmed = reason.trim();
      if (!trimmed || trimmed === "null" || trimmed === "{}") continue;
      if (trimmed.startsWith("{")) {
        try {
          reason = JSON.parse(trimmed);
        } catch {
          return { message: trimmed, created_at: "", user_id: null };
        }
      } else {
        return { message: trimmed, created_at: "", user_id: null };
      }
    }

    if (typeof reason === "object" && String(reason?.message ?? "").trim()) {
      return reason;
    }
  }

  return null;
}

function statusOf(r: any) {
  const rawStatus = String(
    r?.status ??
      r?.fundraiser_status ??
      r?.approval_status ??
      r?.fundraiser?.status ??
      r?.profile?.status ??
      r?.data?.status ??
      ""
  )
    .trim()
    .toLowerCase();

  if (rawStatus === "inactive" && declineReasonOf(r)) {
    return "declined";
  }

  return rawStatus || "pending";
}

function statusMatches(r: any, wanted: string) {
  const actual = statusOf(r);

  if (wanted === "all") {
    return !isTrashedStatus(actual);
  }

  const groups: Record<string, string[]> = {
    pending: ["pending", "review", "submitted", "inactive"],
    approved: ["approved", "active"],
    declined: ["declined", "rejected", "denied"],
    trash: ["trash", "trashed"],
  };

  return (groups[wanted] ?? [wanted]).includes(actual);
}

function deepValue(input: any, keys: string[]): any {
  if (!input || typeof input !== "object") return undefined;
  for (const key of keys) {
    if (input[key] !== undefined && input[key] !== null && input[key] !== "") {
      return input[key];
    }
  }
  for (const value of Object.values(input)) {
    if (value && typeof value === "object") {
      const found = deepValue(value, keys);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function decisionDate(row: any, status: string, declineReason?: any) {
  if (status === "approved" || status === "active") {
    return deepValue(row, [
      "approved_at",
      "approval_date",
      "reviewed_at",
      "status_updated_at",
      "updated_at",
    ]);
  }

  if (["declined", "rejected", "denied"].includes(status)) {
    return (
      declineReason?.created_at ||
      deepValue(row, [
        "declined_at",
        "rejected_at",
        "decline_date",
        "reviewed_at",
        "status_updated_at",
        "updated_at",
      ])
    );
  }

  return undefined;
}

function createdCampaigns(r: any) {
  const value =
    r?.total_campaign_created ??
    r?.live_campaign_count ??
    r?.__campaign_count ??
    deepValue(r?.__overview, [
      "created_campaigns",
      "campaign_count",
      "campaigns_count",
      "total_campaigns",
      "campaigns",
    ]) ??
    deepValue(r, [
      "created_campaigns",
      "campaign_count",
      "campaigns_count",
      "total_campaigns",
      "campaigns",
    ]);

  return Number(Array.isArray(value) ? value.length : value ?? 0);
}

function joinedDate(r: any) {
  const sources = [
    r,
    r?.user,
    r?.fundraiser,
    r?.data,
    r?.__overview?.fundraiser,
    r?.__overview?.user,
    r?.__overview,
  ];
  const keys = [
    "joined_at",
    "user_registered",
    "registered_at",
    "registration_date",
    "registered_date",
    "joined_date",
    "date_created",
    "created_at",
  ];
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    for (const key of keys) {
      const value = source[key];
      if (value !== undefined && value !== null && String(value).trim()) {
        return value;
      }
    }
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

function extractAvatarMediaId(source: any, fallback?: any): string {
  const candidates = [
    source?.image?.id,
    source?.image?.ID,
    source?.image_id,
    typeof source?.image === "number" ||
    (typeof source?.image === "string" && /^\d+$/.test(source.image.trim()))
      ? source.image
      : undefined,
    fallback?.image?.id,
    fallback?.image?.ID,
    fallback?.image_id,
  ];

  for (const c of candidates) {
    if (c !== undefined && c !== null && String(c).trim() !== "") {
      return String(c).trim();
    }
  }
  return "";
}

function isD1FundraiserResponse(res: any): boolean {
  return Boolean(
    res &&
      typeof res === "object" &&
      res.pagination &&
      res.paginated &&
      Array.isArray(res.data)
  );
}

function dedupeById(list: any[]): any[] {
  const byId = new Map<number, any>();
  const withoutId: any[] = [];
  for (const row of list) {
    const id = idOf(row);
    if (id > 0) {
      if (!byId.has(id)) byId.set(id, row);
    } else {
      withoutId.push(row);
    }
  }
  return [...Array.from(byId.values()), ...withoutId];
}

async function fetchAllFundraiserPages(
  statusParam: string | undefined,
  searchQuery: string,
  startDate: string,
  endDate: string
): Promise<{ rows: any[]; isD1: boolean }> {
  const allRows: any[] = [];
  let currentPage = 1;
  let expectedTotal: number | null = null;
  let detectedD1 = false;
  const perPage = 200;

  while (true) {
    const q = new URLSearchParams({
      page: String(currentPage),
      per_page: String(perPage),
    });

    if (statusParam && statusParam !== "all") {
      q.set("status", statusParam);
    }
    if (searchQuery) {
      q.set("search", searchQuery);
    }
    if (startDate) {
      q.set("start_date", startDate);
    }
    if (endDate) {
      q.set("end_date", endDate);
    }

    const res: any = await adminApi(`fundraisers/paginated?${q.toString()}`);
    const batch = rowsFrom(res);

    if (currentPage === 1) {
      detectedD1 = isD1FundraiserResponse(res);
    }

    if (expectedTotal === null) {
      const totalCandidates = [
        res?.total,
        res?.paginated?.total,
        res?.pagination?.total,
        res?.data?.total,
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
    if (currentPage > 100) break;
  }

  return { rows: dedupeById(allRows), isD1: detectedD1 };
}

export default function AdminFundraiserManager() {
  const [busy, setBusy] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("all");

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(0);

  const [approveFundraiser, setApproveFundraiser] = useState<any | null>(null);
  const [approving, setApproving] = useState(false);

  const [rejectFundraiser, setRejectFundraiser] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);

  const [declineDetailsFundraiser, setDeclineDetailsFundraiser] =
    useState<any | null>(null);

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

  // Non-trash dataset cached by search + date filters so summary cards recalculate live
  const nonTrashSwrKey = useMemo(
    () =>
      [
        "admin_fundraisers_base",
        "all",
        debouncedSearch,
        queryDates.start,
        queryDates.end,
      ] as const,
    [debouncedSearch, queryDates.start, queryDates.end]
  );

  const {
    data: nonTrashDataset,
    error: nonTrashSwrError,
    isLoading: nonTrashLoading,
    isValidating: nonTrashValidating,
    mutate: mutateNonTrash,
  } = useSWR(
    nonTrashSwrKey,
    async ([, , currentSearch, currentStart, currentEnd]) => {
      const primaryAll = await fetchAllFundraiserPages(
        undefined,
        currentSearch,
        currentStart,
        currentEnd
      );

      return {
        rows: primaryAll.rows,
        isD1: primaryAll.isD1,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  // Separate trash dataset loaded only when `status === "trash"`
  const trashSwrKey = useMemo(
    () =>
      status === "trash"
        ? ([
            "admin_fundraisers_base",
            "trash",
            debouncedSearch,
            queryDates.start,
            queryDates.end,
          ] as const)
        : null,
    [status, debouncedSearch, queryDates.start, queryDates.end]
  );

  const {
    data: trashDataset,
    error: trashSwrError,
    isLoading: trashLoading,
    isValidating: trashValidating,
    mutate: mutateTrash,
  } = useSWR(
    trashSwrKey,
    async ([, , currentSearch, currentStart, currentEnd]) => {
      const primaryTrash = await fetchAllFundraiserPages(
        "trash",
        currentSearch,
        currentStart,
        currentEnd
      );
      if (primaryTrash.isD1) {
        return {
          rows: primaryTrash.rows.filter((r: any) =>
            statusMatches(r, "trash")
          ),
          isD1: true,
        };
      }

      const secondaryTrash = await fetchAllFundraiserPages(
        "trashed",
        currentSearch,
        currentStart,
        currentEnd
      ).catch(() => ({ rows: [] as any[], isD1: false }));

      return {
        rows: dedupeById([
          ...primaryTrash.rows,
          ...secondaryTrash.rows,
        ]).filter((r: any) => statusMatches(r, "trash")),
        isD1: false,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  // WordPress-only multi-status fallback
  const needsWpStatusFanout = Boolean(
    nonTrashDataset &&
      !nonTrashDataset.isD1 &&
      status !== "all" &&
      status !== "trash"
  );

  const wpStatusSwrKey = useMemo(
    () =>
      needsWpStatusFanout
        ? ([
            "admin_fundraisers_wp_status",
            status,
            debouncedSearch,
            queryDates.start,
            queryDates.end,
          ] as const)
        : null,
    [
      needsWpStatusFanout,
      status,
      debouncedSearch,
      queryDates.start,
      queryDates.end,
    ]
  );

  const {
    data: wpStatusRows,
    error: wpSwrError,
    isLoading: wpStatusLoading,
    isValidating: wpStatusValidating,
    mutate: mutateWpStatus,
  } = useSWR(
    wpStatusSwrKey,
    async ([, wantedStatus, currentSearch, currentStart, currentEnd]) => {
      const statuses = WP_STATUS_GROUPS[wantedStatus] ?? [wantedStatus];
      const results = await Promise.all(
        statuses.map(async (backendStatus) => {
          try {
            const res = await fetchAllFundraiserPages(
              backendStatus,
              currentSearch,
              currentStart,
              currentEnd
            );
            return res.rows;
          } catch {
            return [] as any[];
          }
        })
      );

      return dedupeById(results.flat()).filter((row: any) =>
        statusMatches(row, wantedStatus)
      );
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const refreshFundraisers = useCallback(async () => {
    await Promise.all([
      mutateNonTrash(),
      status === "trash" ? mutateTrash() : Promise.resolve(),
      needsWpStatusFanout ? mutateWpStatus() : Promise.resolve(),
    ]);
  }, [
    mutateNonTrash,
    mutateTrash,
    mutateWpStatus,
    status,
    needsWpStatusFanout,
  ]);

  const isD1Source = Boolean(
    status === "trash" ? trashDataset?.isD1 : nonTrashDataset?.isD1
  );

  const applyDateSafetyNet = useCallback(
    (list: any[], isD1: boolean) => {
      const startMs =
        !isD1 && queryDates.start
          ? new Date(`${queryDates.start}T00:00:00`).getTime()
          : null;
      const endMs =
        !isD1 && queryDates.end
          ? new Date(`${queryDates.end}T23:59:59.999`).getTime()
          : null;

      if (startMs === null && endMs === null) return list;

      return list.filter((r: any) => {
        const ts = parseLocalTimestamp(joinedDate(r));
        if (Number.isNaN(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
        return true;
      });
    },
    [queryDates.start, queryDates.end]
  );

  // Filtered non-trash dataset powering the 4 KPI summary cards
  const statsSourceRows = useMemo(() => {
    const baseRows = nonTrashDataset?.rows || [];
    const nonTrashIsD1 = Boolean(nonTrashDataset?.isD1);
    const combined =
      !nonTrashIsD1 && wpStatusRows
        ? dedupeById([...baseRows, ...wpStatusRows])
        : baseRows;
    return applyDateSafetyNet(combined, nonTrashIsD1);
  }, [nonTrashDataset, wpStatusRows, applyDateSafetyNet]);

  const summaryCounts = useMemo(() => {
    let all = 0;
    let approved = 0;
    let rejected = 0;
    let pending = 0;

    for (const row of statsSourceRows) {
      if (!statusMatches(row, "all")) continue;
      all += 1;
      if (statusMatches(row, "approved")) {
        approved += 1;
      } else if (statusMatches(row, "declined")) {
        rejected += 1;
      } else if (statusMatches(row, "pending")) {
        pending += 1;
      }
    }

    return { all, approved, rejected, pending };
  }, [statsSourceRows]);

  const rows: any[] = useMemo(() => {
    if (status === "trash") {
      return trashDataset?.rows || [];
    }
    if (needsWpStatusFanout && wpStatusRows) {
      return wpStatusRows;
    }
    return nonTrashDataset?.rows || [];
  }, [status, trashDataset, needsWpStatusFanout, wpStatusRows, nonTrashDataset]);

  const cardsInitialLoading = nonTrashLoading && !nonTrashDataset;
  const loading =
    status === "trash"
      ? trashLoading
      : nonTrashLoading || (needsWpStatusFanout && wpStatusLoading);
  const isValidating =
    nonTrashValidating || trashValidating || wpStatusValidating;
  const swrError =
    (status === "trash" ? trashSwrError : nonTrashSwrError) || wpSwrError;

  const displayError =
    actionError ||
    (swrError instanceof Error
      ? swrError.message
      : swrError
        ? "Unable to load fundraisers."
        : "");

  const visibleRows: any[] = useMemo(() => {
    return applyDateSafetyNet(rows, isD1Source).filter((r: any) =>
      statusMatches(r, status)
    );
  }, [rows, isD1Source, status, applyDateSafetyNet]);

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / 10));
  const totalFundraisers = visibleRows.length;
  const pageRows = useMemo(
    () => visibleRows.slice((page - 1) * 10, page * 10),
    [visibleRows, page]
  );

  useEffect(() => {
    setPage(1);
    setSelected([]);
  }, [status, debouncedSearch, queryDates.start, queryDates.end]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  async function action(r: any, actionName: string, reason?: string) {
    const id = idOf(r);
    setBusy(id);
    setActionError("");

    try {
      const d: any = await adminApi(`fundraiser/${id}/update-status`, {
        method: "POST",
        body: JSON.stringify({
          action: actionName,
          ...(reason ? { reason } : {}),
        }),
      });

      setNotice(d?.message || `Fundraiser ${actionName} action completed.`);
      await refreshFundraisers();
      return true;
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Fundraiser action failed."
      );
      return false;
    } finally {
      setBusy(null);
    }
  }

  function approve(r: any) {
    setActionError("");
    setApproveFundraiser(r);
  }

  async function submitApprove() {
    if (!approveFundraiser || approving) return;

    setApproving(true);
    setActionError("");

    try {
      const success = await action(approveFundraiser, "approve");
      if (success) {
        setApproveFundraiser(null);
      }
    } finally {
      setApproving(false);
    }
  }

  function decline(r: any) {
    setRejectFundraiser(r);
    setRejectReason("");
    setActionError("");
  }

  async function submitReject() {
    if (!rejectFundraiser || rejecting) return;

    const reason = rejectReason.trim();
    if (!reason) {
      setActionError("Please enter a reason for rejecting this fundraiser.");
      return;
    }

    setRejecting(true);
    setActionError("");

    try {
      const success = await action(rejectFundraiser, "decline", reason);
      if (success) {
        setRejectFundraiser(null);
        setRejectReason("");
      }
    } finally {
      setRejecting(false);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setActionError("");
    try {
      const payload: any = { ...form };
      if (payload.image && /^\d+$/.test(String(payload.image).trim())) {
        payload.image = Number(String(payload.image).trim());
      } else {
        delete payload.image;
      }

      const d: any = await adminApi("fundraiser/create", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setNotice(d?.message || "Fundraiser created successfully.");
      setOpen(false);
      setForm(blank);
      await refreshFundraisers();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to create fundraiser."
      );
    }
  }

  async function beginEdit(r: any) {
    const id = idOf(r);
    setActionError("");

    const hasCompleteRow = Boolean(
      (r?.email || r?.user_email) && (r?.username || r?.user_login)
    );

    let source: any = r;
    if (!hasCompleteRow) {
      setBusy(id);
      try {
        const overview = dataFrom(await adminApi(`fundraiser/${id}/overview`));
        source = overview?.fundraiser ?? overview ?? r;
      } catch {
        source = r;
      } finally {
        setBusy(null);
      }
    }

    setEditingId(id);
    setForm({
      first_name: String(source?.first_name ?? r?.first_name ?? ""),
      last_name: String(source?.last_name ?? r?.last_name ?? ""),
      email: String(
        source?.email ?? source?.user_email ?? r?.email ?? r?.user_email ?? ""
      ),
      username: String(
        source?.username ??
          source?.user_login ??
          r?.username ??
          r?.user_login ??
          ""
      ),
      password: "",
      phone: String(source?.phone ?? r?.phone ?? ""),
      image: extractAvatarMediaId(source, r),
    });
    setEditOpen(true);
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    setActionError("");
    try {
      const payload: any = { ...form };
      if (!payload.password) delete payload.password;
      if (payload.image && /^\d+$/.test(String(payload.image).trim())) {
        payload.image = Number(String(payload.image).trim());
      } else {
        delete payload.image;
      }

      const d: any = await adminApi(`fundraiser/${editingId}/update`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setNotice(d?.message || "Fundraiser updated successfully.");
      setEditOpen(false);
      setForm(blank);
      await refreshFundraisers();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to update fundraiser."
      );
    }
  }

  async function remove(r: any, permanent = false) {
    const id = idOf(r);
    if (
      !confirm(
        permanent
          ? "Permanently delete this fundraiser?"
          : "Move this fundraiser to trash?"
      )
    ) {
      return;
    }
    setBusy(id);
    try {
      const d: any = await adminApi(`fundraiser/${id}/delete`, {
        method: "DELETE",
        body: JSON.stringify({
          delete_type: permanent ? "permanent" : "trash",
        }),
      });
      setNotice(
        d?.message ||
          (permanent
            ? "Fundraiser permanently deleted."
            : "Fundraiser moved to trash.")
      );
      await refreshFundraisers();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusy(null);
    }
  }

  async function restore(r: any) {
    const id = idOf(r);
    setBusy(id);
    try {
      const d: any = await adminApi("fundraisers/bulk-action", {
        method: "POST",
        body: JSON.stringify({
          ids: [id],
          action: "restore",
          is_permanent_delete: false,
        }),
      });
      setNotice(d?.message || "Fundraiser restored.");
      await refreshFundraisers();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Restore failed.");
    } finally {
      setBusy(null);
    }
  }

  async function bulkAction(actionType: "trash" | "restore") {
    if (!selected.length) return;
    if (
      actionType === "trash" &&
      !confirm(
        `Move ${selected.length} selected fundraiser${
          selected.length === 1 ? "" : "s"
        } to trash?`
      )
    ) {
      return;
    }

    setActionError("");
    try {
      const d: any = await adminApi("fundraisers/bulk-action", {
        method: "POST",
        body: JSON.stringify({
          ids: selected,
          action: actionType,
          is_permanent_delete: false,
        }),
      });
      setNotice(
        d?.message ||
          (actionType === "restore"
            ? "Selected fundraisers restored."
            : "Selected fundraisers moved to trash.")
      );
      setSelected([]);
      await refreshFundraisers();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Bulk action failed.");
    }
  }

  async function emptyTrash() {
    if (!confirm("Permanently delete all trashed fundraisers?")) return;
    try {
      const d: any = await adminApi("fundraisers/empty-trash", {
        method: "POST",
        body: JSON.stringify({ is_permanent_delete: true }),
      });
      setNotice(d?.message || "Fundraiser trash emptied.");
      await refreshFundraisers();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Unable to empty trash.");
    }
  }

  const formFields = [
    ["first_name", "First name", true],
    ["last_name", "Last name", false],
    ["email", "Email", true],
    ["username", "Username", true],
    ["password", "Password", false],
    ["phone", "Phone", false],
    ["image", "Image / Avatar Media ID", false],
  ] as const;

  const formMarkup = (submitLabel: string, submit: (e: FormEvent) => void) => (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {formFields.map(([k, l, req]) => (
        <label key={k} className="text-sm">
          {l}
          <input
            required={req}
            type={
              k === "password" ? "password" : k === "email" ? "email" : "text"
            }
            value={form[k as keyof typeof form]}
            onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
          />
        </label>
      ))}
      <div className="sm:col-span-2 flex justify-end">
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );

  const pageIds = useMemo(
    () =>
      pageRows
        .map((r: any) => idOf(r))
        .filter((id: number) => id > 0),
    [pageRows]
  );

  const allSelected =
    pageIds.length > 0 && pageIds.every((id: number) => selected.includes(id));

  function toggleSelected(id: number) {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id]
    );
  }

  function toggleAllSelected() {
    setSelected((current) => {
      if (allSelected) {
        return current.filter((id) => !pageIds.includes(id));
      }
      return Array.from(new Set([...current, ...pageIds]));
    });
  }

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);
  const hasNonStatusFilters = Boolean(search.trim() || hasDateFilter);

  const formatShare = (count: number) => {
    if (summaryCounts.all <= 0) return "0% of total";
    return `${Math.round((count / summaryCounts.all) * 100)}% of total`;
  };

  const summaryCards = [
    {
      key: "all",
      label: "All",
      count: summaryCounts.all,
      subtitle: hasNonStatusFilters ? "Matching filters" : "Total fundraisers",
      icon: "solar:users-group-rounded-bold-duotone",
      iconBoxClass: "bg-primary/10 text-primary dark:bg-primary/20",
      activeCardClass:
        "border-primary bg-primary/[0.04] ring-1 ring-primary/30 dark:bg-primary/10",
    },
    {
      key: "approved",
      label: "Approved",
      count: summaryCounts.approved,
      subtitle: formatShare(summaryCounts.approved),
      icon: "solar:check-circle-bold-duotone",
      iconBoxClass:
        "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400",
      activeCardClass:
        "border-emerald-500 bg-emerald-500/[0.04] ring-1 ring-emerald-500/30 dark:bg-emerald-500/10",
    },
    {
      key: "declined",
      label: "Rejected",
      count: summaryCounts.rejected,
      subtitle: formatShare(summaryCounts.rejected),
      icon: "solar:close-circle-bold-duotone",
      iconBoxClass: "bg-error/10 text-error dark:bg-error/20",
      activeCardClass:
        "border-error bg-error/[0.04] ring-1 ring-error/30 dark:bg-error/10",
    },
    {
      key: "pending",
      label: "Pending",
      count: summaryCounts.pending,
      subtitle: formatShare(summaryCounts.pending),
      icon: "solar:clock-circle-bold-duotone",
      iconBoxClass:
        "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400",
      activeCardClass:
        "border-amber-500 bg-amber-500/[0.04] ring-1 ring-amber-500/30 dark:bg-amber-500/10",
    },
  ] as const;

  return (
    <CardBox className="w-full !max-w-none">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Fundraisers</h5>
            {isValidating && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-darklink">
            Fundraiser details, created campaigns, approval status and joined
            date.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {selected.length > 0 && (
            <>
              <Button
                variant="outline"
                onClick={() => void bulkAction("restore")}
              >
                <Icon icon="solar:restart-line-duotone" /> Restore selected
              </Button>
              <Button
                variant="outline"
                onClick={() => void bulkAction("trash")}
              >
                Trash selected
              </Button>
            </>
          )}
          <Button variant="outline" onClick={() => void emptyTrash()}>
            <Icon icon="solar:trash-bin-trash-line-duotone" /> Empty trash
          </Button>
          <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
              setOpen(nextOpen);
              if (nextOpen) setForm(blank);
            }}
          >
            <DialogTrigger asChild>
              <Button>
                <Icon icon="solar:user-plus-rounded-line-duotone" /> Create
                Fundraiser
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create Fundraiser</DialogTitle>
              </DialogHeader>
              {formMarkup("Create fundraiser", create)}
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Summary Status Cards (Recalculated with Search & Date Filters) */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {summaryCards.map((card) => {
          const isActive = status === card.key;
          return (
            <button
              key={card.key}
              type="button"
              aria-pressed={isActive}
              onClick={() =>
                setStatus((current) =>
                  current === card.key && card.key !== "all" ? "all" : card.key
                )
              }
              className={`group flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all ${
                isActive
                  ? card.activeCardClass
                  : "border-ld bg-white/60 hover:border-primary/40 hover:bg-lightgray/40 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
              }`}
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-darklink">
                  {card.label}
                </p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-dark dark:text-white">
                  {cardsInitialLoading ? "…" : card.count.toLocaleString()}
                </p>
                <p className="mt-1 truncate text-xs text-darklink">
                  {cardsInitialLoading ? "Calculating…" : card.subtitle}
                </p>
              </div>

              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105 ${card.iconBoxClass}`}
              >
                <Icon icon={card.icon} className="text-xl" />
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_180px_240px]">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search fundraisers"
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="all">All statuses</option>
          <option value="approved">Approved</option>
          <option value="declined">Rejected</option>
          <option value="pending">Pending</option>
          <option value="trash">Trash</option>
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

      {(status !== "all" || search.trim() || hasDateFilter) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Active filters:</span>

          {status !== "all" && (
            <button
              type="button"
              onClick={() => setStatus("all")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Status: {STATUS_FILTER_LABELS[status] || status} ×
            </button>
          )}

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

      <div className="mt-4 flex justify-end">
        <ColumnVisibilityControl
          tableClass="admin-fundraisers-table"
          columns={[
            "Select",
            "Fundraiser Details",
            "Created Campaigns",
            "Status",
            "Joined Date",
            "Actions",
          ]}
        />
      </div>

      <div className="mt-4 overflow-x-auto">
        <Table className="admin-fundraisers-table">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={toggleAllSelected}
                  aria-label="Select all fundraisers on this page"
                />
              </TableHead>

              <TableHead>Fundraiser Details</TableHead>
              <TableHead>Created Campaigns</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Joined Date</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center">
                  Loading fundraisers…
                </TableCell>
              </TableRow>
            ) : visibleRows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-darklink"
                >
                  No fundraisers found.
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((r: any) => {
                const id = idOf(r);
                const st = statusOf(r);

                const pending = [
                  "pending",
                  "review",
                  "submitted",
                  "inactive",
                ].includes(st);
                const isApprovedStatus = st === "approved" || st === "active";
                const isDeclinedStatus = [
                  "declined",
                  "rejected",
                  "denied",
                ].includes(st);

                const declineReason = declineReasonOf(r);
                const statusDate = decisionDate(r, st, declineReason);
                const showDecisionInfo =
                  (isApprovedStatus && Boolean(statusDate)) ||
                  (isDeclinedStatus &&
                    Boolean(statusDate || declineReason));

                return (
                  <TableRow key={id}>
                    <TableCell>
                      <Checkbox
                        checked={selected.includes(id)}
                        onCheckedChange={() => toggleSelected(id)}
                        aria-label={`Select fundraiser ${id}`}
                      />
                    </TableCell>

                    <TableCell>
                      <Link
                        href={`/dashboard/fundraisers/${id}`}
                        className="font-medium hover:text-primary"
                      >
                        {nameOf(r) || `Fundraiser #${id}`}
                      </Link>
                      <div className="text-xs text-darklink">
                        {r.email || r.user_email || "—"}
                        {r.phone ? ` · ${r.phone}` : ""}
                      </div>
                    </TableCell>

                    <TableCell>{createdCampaigns(r)}</TableCell>

                    <TableCell>
                      {pending ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={statusVariant(st)}>{st}</Badge>

                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="text-success"
                            disabled={busy === id}
                            onClick={() => approve(r)}
                            title="Approve fundraiser"
                          >
                            <Icon icon="solar:check-circle-bold" />
                            Approve
                          </Button>

                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="text-error"
                            disabled={busy === id}
                            onClick={() => decline(r)}
                            title="Reject fundraiser"
                          >
                            <Icon icon="solar:close-circle-bold" />
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Badge variant={statusVariant(st)}>
                            {st === "declined" ? "Declined" : st}
                          </Badge>

                          {showDecisionInfo && (
                            <button
                              type="button"
                              onClick={
                                declineReason
                                  ? () => setDeclineDetailsFundraiser(r)
                                  : undefined
                              }
                              title={
                                statusDate
                                  ? `${
                                      isApprovedStatus ? "Approved" : "Declined"
                                    }: ${fmtDateTime(statusDate)}${
                                      declineReason
                                        ? " — Click to view reason"
                                        : ""
                                    }`
                                  : "View decline reason"
                              }
                              aria-label={
                                statusDate
                                  ? `${
                                      isApprovedStatus ? "Approved" : "Declined"
                                    } on ${fmtDateTime(statusDate)}`
                                  : "View decline reason"
                              }
                              className={`flex h-5 w-5 items-center justify-center rounded-full border border-ld text-xs font-semibold text-darklink hover:bg-lightgray ${
                                declineReason
                                  ? "cursor-pointer"
                                  : "cursor-default"
                              }`}
                            >
                              i
                            </button>
                          )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell>{fmtDate(joinedDate(r))}</TableCell>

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
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem onClick={() => void beginEdit(r)}>
                            <Icon icon="solar:pen-2-line-duotone" /> Edit /
                            Update
                          </DropdownMenuItem>

                          {pending && (
                            <>
                              <DropdownMenuItem onClick={() => approve(r)}>
                                <Icon icon="solar:check-circle-line-duotone" />
                                Approve
                              </DropdownMenuItem>

                              <DropdownMenuItem onClick={() => decline(r)}>
                                <Icon icon="solar:close-circle-line-duotone" />
                                Reject
                              </DropdownMenuItem>
                            </>
                          )}

                          <DropdownMenuSeparator />
                          {isTrashedStatus(st) ? (
                            <>
                              <DropdownMenuItem
                                onClick={() => void restore(r)}
                              >
                                <Icon icon="solar:restart-line-duotone" />{" "}
                                Restore
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-error"
                                onClick={() => void remove(r, true)}
                              >
                                Delete permanently
                              </DropdownMenuItem>
                            </>
                          ) : (
                            <DropdownMenuItem
                              className="text-error"
                              onClick={() => void remove(r, false)}
                            >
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
        totalRecords={totalFundraisers}
        pageSize={10}
        recordLabel="fundraisers"
        onPageChange={setPage}
      />

      {/* Edit Fundraiser Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Fundraiser</DialogTitle>
          </DialogHeader>
          {formMarkup("Save changes", saveEdit)}
        </DialogContent>
      </Dialog>

      {/* Approval confirmation dialog */}
      <Dialog
        open={Boolean(approveFundraiser)}
        onOpenChange={(isOpen) => {
          if (!isOpen && !approving) {
            setApproveFundraiser(null);
            setActionError("");
          }
        }}
      >
        <DialogContent
          className="
            w-[calc(100%-2rem)] max-w-[460px]
            max-h-[90dvh] overflow-y-auto
            rounded-[28px]
            border border-white/50 dark:border-white/15
            bg-white/[0.65] dark:bg-neutral-900/[0.65]
            backdrop-blur-2xl
            shadow-[0_20px_80px_rgba(0,0,0,0.15)]
            p-0 gap-0
          "
        >
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[28px]">
            <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-primary/15 blur-[80px]" />
            <div className="absolute -bottom-24 -left-20 h-48 w-48 rounded-full bg-primary/5 blur-[70px]" />
          </div>

          <div className="relative p-6 sm:p-7">
            <div
              className="
                mb-6 flex h-16 w-16 items-center justify-center
                rounded-2xl border border-primary/25
                bg-primary/10 text-primary
                shadow-[0_0_25px_rgba(1,161,75,0.15)]
                backdrop-blur-md
              "
            >
              <Icon
                icon="solar:check-circle-bold-duotone"
                className="text-[36px]"
              />
            </div>

            <div className="mb-2 flex items-center gap-2">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
                Fundraiser Management
              </span>
            </div>

            <DialogHeader className="text-left">
              <DialogTitle className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-white">
                Approve fundraiser?
              </DialogTitle>
            </DialogHeader>

            <p className="mt-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
              You are about to approve{" "}
              <span className="font-semibold text-neutral-900 dark:text-white">
                {approveFundraiser
                  ? nameOf(approveFundraiser) || "this fundraiser"
                  : "this fundraiser"}
              </span>
              . Please confirm to continue.
            </p>

            <div
              className="
                mt-6 flex items-start gap-3 rounded-2xl
                border border-primary/20
                bg-primary/[0.06] p-4
                backdrop-blur-md
              "
            >
              <Icon
                icon="solar:shield-check-bold-duotone"
                className="mt-0.5 shrink-0 text-xl text-primary"
              />
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                This action will update the fundraiser&apos;s approval status.
              </p>
            </div>

            {actionError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-error/20 bg-error/10 p-3 text-sm text-error"
              >
                {actionError}
              </div>
            )}

            <div className="mt-7 flex flex-wrap gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={approving}
                onClick={() => {
                  setApproveFundraiser(null);
                  setActionError("");
                }}
                className="
                  h-12 flex-1 rounded-xl
                  border-neutral-300/50 dark:border-white/15
                  bg-white/30 dark:bg-white/5
                  text-neutral-700 dark:text-neutral-200
                  backdrop-blur-md
                  transition-all duration-300
                  hover:bg-white/70 dark:hover:bg-white/10
                "
              >
                Cancel
              </Button>

              <Button
                type="button"
                disabled={approving}
                onClick={() => void submitApprove()}
                className="
                  h-12 flex-[2] rounded-xl border-0
                  bg-primary font-semibold text-white
                  shadow-[0_4px_20px_rgba(1,161,75,0.25)]
                  transition-all duration-300
                  hover:bg-primary/90
                  hover:-translate-y-0.5
                  hover:shadow-[0_6px_30px_rgba(1,161,75,0.4)]
                  active:scale-[0.98]
                "
              >
                <Icon
                  icon={
                    approving
                      ? "svg-spinners:ring-resize"
                      : "solar:check-circle-bold"
                  }
                  className="mr-2 text-lg"
                />
                {approving ? "Approving..." : "Approve Fundraiser"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reject / Decline confirmation dialog */}
      <Dialog
        open={Boolean(rejectFundraiser)}
        onOpenChange={(isOpen) => {
          if (!isOpen && !rejecting) {
            setRejectFundraiser(null);
            setRejectReason("");
            setActionError("");
          }
        }}
      >
        <DialogContent
          className="
            w-[calc(100%-2rem)] max-w-[460px]
            max-h-[90dvh] overflow-y-auto
            rounded-[28px]
            border border-white/50 dark:border-white/15
            bg-white/[0.65] dark:bg-neutral-900/[0.65]
            backdrop-blur-2xl
            shadow-[0_20px_80px_rgba(0,0,0,0.15)]
            p-0 gap-0
          "
        >
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[28px]">
            <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-error/15 blur-[80px]" />
            <div className="absolute -bottom-24 -left-20 h-48 w-48 rounded-full bg-error/5 blur-[70px]" />
          </div>

          <div className="relative p-6 sm:p-7">
            <div
              className="
                mb-6 flex h-16 w-16 items-center justify-center
                rounded-2xl border border-error/25
                bg-error/10 text-error
                shadow-[0_0_25px_rgba(255,102,146,0.15)]
                backdrop-blur-md
              "
            >
              <Icon
                icon="solar:close-circle-bold-duotone"
                className="text-[36px]"
              />
            </div>

            <div className="mb-2 flex items-center gap-2">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-error" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-error">
                Fundraiser Management
              </span>
            </div>

            <DialogHeader className="text-left">
              <DialogTitle className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-white">
                Reject fundraiser?
              </DialogTitle>
            </DialogHeader>

            <p className="mt-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
              You are about to reject{" "}
              <span className="font-semibold text-neutral-900 dark:text-white">
                {rejectFundraiser
                  ? nameOf(rejectFundraiser) || "this fundraiser"
                  : "this fundraiser"}
              </span>
              . Please provide a reason below.
            </p>

            <div className="mt-6">
              <label className="block">
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                  Reason for rejecting <span className="text-error">*</span>
                </span>

                <textarea
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  disabled={rejecting}
                  required
                  rows={3}
                  placeholder="Enter your reason here..."
                  className="
                    mt-3 w-full resize-y rounded-2xl
                    border border-neutral-300/50
                    dark:border-white/15
                    bg-white/30 dark:bg-white/5
                    px-4 py-3 text-sm
                    text-neutral-900 dark:text-white
                    placeholder:text-neutral-400
                    outline-none backdrop-blur-md
                    transition-all duration-300
                    focus:border-error/50
                    focus:ring-4 focus:ring-error/10
                  "
                />
              </label>
            </div>

            <div
              className="
                mt-4 flex items-start gap-3 rounded-2xl
                border border-error/20
                bg-error/[0.06] p-4
                backdrop-blur-md
              "
            >
              <Icon
                icon="solar:danger-triangle-bold-duotone"
                className="mt-0.5 shrink-0 text-xl text-error"
              />
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                Once rejected, this fundraiser will not be live and will not be
                able to participate in fundraising campaigns.
              </p>
            </div>

            {actionError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-error/20 bg-error/10 p-3 text-sm text-error"
              >
                {actionError}
              </div>
            )}

            <div className="mt-7 flex flex-wrap gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={rejecting}
                onClick={() => {
                  setRejectFundraiser(null);
                  setRejectReason("");
                  setActionError("");
                }}
                className="
                  h-12 flex-1 rounded-xl
                  border-neutral-300/50 dark:border-white/15
                  bg-white/30 dark:bg-white/5
                  text-neutral-700 dark:text-neutral-200
                  backdrop-blur-md
                  transition-all duration-300
                  hover:bg-white/70 dark:hover:bg-white/10
                "
              >
                Cancel
              </Button>

              <Button
                type="button"
                disabled={rejecting || !rejectReason.trim()}
                onClick={() => void submitReject()}
                className="
                  h-12 flex-[2] rounded-xl border-0
                  bg-error font-semibold text-white
                  shadow-[0_4px_20px_rgba(255,102,146,0.25)]
                  transition-all duration-300
                  hover:bg-error/90
                  hover:-translate-y-0.5
                  hover:shadow-[0_6px_30px_rgba(255,102,146,0.4)]
                  active:scale-[0.98]
                "
              >
                <Icon
                  icon={
                    rejecting
                      ? "svg-spinners:ring-resize"
                      : "solar:close-circle-bold"
                  }
                  className="mr-2 text-lg"
                />
                {rejecting ? "Rejecting..." : "Reject Fundraiser"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* View Decline Reason Dialog */}
      <Dialog
        open={Boolean(declineDetailsFundraiser)}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setDeclineDetailsFundraiser(null);
          }
        }}
      >
        <DialogContent className="max-w-[820px] gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b border-ld px-6 py-5">
            <DialogTitle className="text-xl font-medium">
              Rejected fundraiser
            </DialogTitle>
          </DialogHeader>

          <div className="bg-lightgray px-6 py-6 dark:bg-darkgray">
            <p className="text-lg font-medium">Reason</p>

            <div className="mt-3 min-h-[90px] rounded-md border border-ld bg-white px-4 py-3 text-base leading-7 dark:bg-dark">
              {declineDetailsFundraiser
                ? declineReasonOf(declineDetailsFundraiser)?.message ||
                  "No reason provided."
                : "No reason provided."}
            </div>

            {declineDetailsFundraiser &&
              declineReasonOf(declineDetailsFundraiser)?.created_at && (
                <p className="mt-3 text-sm text-darklink">
                  Rejected on{" "}
                  {String(declineReasonOf(declineDetailsFundraiser)?.created_at)}
                </p>
              )}
          </div>

          <div className="flex justify-end border-t border-ld bg-white px-6 py-5 dark:bg-dark">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeclineDetailsFundraiser(null)}
            >
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </CardBox>
  );
}