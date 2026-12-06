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
  money,
  nameOf,
  rowsFrom,
} from "./adminApi";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";
import { useRouter } from "next/navigation";

const USD_PREFIX = String.fromCharCode(36) + " ";

const COMPLETED_STATUS_SET = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_STATUS_SET = new Set([
  "trash",
  "trashed",
  "pending",
  "unpaid",
  "failed",
  "cancelled",
  "canceled",
  "declined",
  "rejected",
  "refunded",
]);

const blank = {
  first_name: "",
  last_name: "",
  email: "",
  username: "",
  password: "",
  phone: "",
};

interface ParsedCompletedDonation {
  dedupeKey: string;
  id: number;
  amountCents: number;
  amountDollars: number;
  currency: string;
  dateRaw: string;
  ts: number;
}

function isDigitsOnly(value: string): boolean {
  if (!value) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

function isIsoYmd(value: string): boolean {
  if (value.length !== 10) return false;
  for (let i = 0; i < 10; i += 1) {
    if (i === 4 || i === 7) {
      if (value[i] !== "-") return false;
    } else {
      const code = value.charCodeAt(i);
      if (code < 48 || code > 57) return false;
    }
  }
  return true;
}

function parseJsonObject(raw: unknown): Record<string, any> | null {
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
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, any>;
  }
  return null;
}

function isTrashedStatus(status: string) {
  return status === "trash" || status === "trashed";
}

function isCompletedDonationRow(d: any): boolean {
  const st = String(d?.status ?? d?.donation_status ?? "")
    .trim()
    .toLowerCase();
  const pay = String(d?.payment_status ?? d?.order_status ?? "")
    .trim()
    .toLowerCase();

  if (NON_COMPLETED_STATUS_SET.has(st)) return false;
  if (pay && NON_COMPLETED_STATUS_SET.has(pay)) return false;

  if (st && COMPLETED_STATUS_SET.has(st)) return true;
  if (pay && COMPLETED_STATUS_SET.has(pay)) return true;
  return false;
}

function donationCount(r: any): number {
  if (r?.completed_combined_stats === true) {
    return Number(r?.donations_count ?? r?.number_of_contributions ?? 0);
  }
  return Number(
    r?.donations_count ??
      r?.number_of_contributions ??
      r?.calc_count ??
      r?.donation_count ??
      r?.total_donations ??
      r?.donations?.length ??
      0
  );
}

function totalGiven(r: any): number {
  if (r?.completed_combined_stats === true) {
    return Number(r?.total_given ?? r?.total_contributions ?? 0);
  }
  return Number(
    r?.total_given ??
      r?.total_contributions ??
      r?.calc_total ??
      r?.total_donated ??
      r?.donation_total ??
      r?.total_amount ??
      0
  );
}

function latestDonation(r: any) {
  if (r?.completed_combined_stats === true) {
    return r?.latest_donation ?? null;
  }
  if (r?.latest_donation) return r.latest_donation;
  if (r?.last_donation) return r.last_donation;
  const dateCandidate = r?.latest_donation_date || r?.calc_latest_date;
  if (dateCandidate) return { date: dateCandidate };
  return r?.latest_donation_amount ?? r?.last_donation_amount ?? null;
}

function createdDate(r: any) {
  return (
    r?.joined_at ??
    r?.date_created ??
    r?.created_at ??
    r?.registered_at ??
    r?.user_registered
  );
}

function parseLocalTimestamp(raw: unknown): number {
  if (!raw) return Number.NaN;
  const str = String(raw).trim();
  if (!str) return Number.NaN;
  if (isIsoYmd(str)) {
    return new Date(str + "T00:00:00").getTime();
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  return new Date(normalized).getTime();
}

function normalizeIdSearch(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("#") && isDigitsOnly(trimmed.slice(1))) {
    return trimmed.slice(1);
  }
  return trimmed;
}

function isD1DonorResponse(res: any): boolean {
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

async function fetchAllDonorPages(
  statusParam: string | undefined,
  searchQuery: string,
  startDate: string,
  endDate: string
): Promise<{ rows: any[]; isD1: boolean; hasCombinedStats: boolean }> {
  const allRows: any[] = [];
  let currentPage = 1;
  let expectedTotal: number | null = null;
  let detectedD1 = false;
  let detectedCombinedStats = false;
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

    const res: any = await adminApi("donors/paginated?" + q.toString());
    const batch = rowsFrom(res);

    if (currentPage === 1) {
      detectedD1 = isD1DonorResponse(res);
      detectedCombinedStats = Boolean(
        res?.completed_combined_stats === true ||
          (batch.length > 0 && batch[0]?.completed_combined_stats === true)
      );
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

  return {
    rows: dedupeById(allRows),
    isD1: detectedD1,
    hasCombinedStats: detectedCombinedStats,
  };
}

/**
 * Fallback completed-donation fetcher & combiner (used when WordPress API fallback
 * serves `donors/paginated` or before D1 INTERCEPT 7 is updated).
 * Combines completed donations by BOTH donor ID and donor email without double-counting.
 */
async function fetchAllCompletedDonationsForFallback(): Promise<any[]> {
  const collected: any[] = [];
  let currentPage = 1;
  const perPage = 500;

  while (true) {
    const q = new URLSearchParams({
      page: String(currentPage),
      per_page: String(perPage),
      status: "completed",
      orderby: "id",
      order: "desc",
      include_summary: "0",
    });

    const res: any = await adminApi("donations/paginated?" + q.toString());
    const batch = rowsFrom(res);
    collected.push(...batch);

    const totalCandidates = [
      res?.total,
      res?.paginated?.total,
      res?.pagination?.total,
      res?.data?.total,
    ];
    const expectedTotal =
      totalCandidates.map(Number).find((n) => Number.isFinite(n) && n >= 0) ??
      collected.length;

    const hasMore =
      res?.data?.has_more === true ||
      res?.has_more === true ||
      (expectedTotal > 0 && collected.length < expectedTotal);

    if (batch.length === 0) break;
    if (!hasMore && batch.length < perPage) break;

    currentPage += 1;
    if (currentPage > 200) break;
  }

  return collected.filter(isCompletedDonationRow);
}

function combineDonorCompletedStats(
  donorRows: any[],
  completedDonations: any[]
): any[] {
  const byDonorId = new Map<number, ParsedCompletedDonation[]>();
  const byDonorEmail = new Map<string, ParsedCompletedDonation[]>();

  const pushId = (idNum: number, item: ParsedCompletedDonation) => {
    if (!Number.isSafeInteger(idNum) || idNum <= 0) return;
    const list = byDonorId.get(idNum);
    if (list) list.push(item);
    else byDonorId.set(idNum, [item]);
  };

  const pushEmail = (emailStr: string, item: ParsedCompletedDonation) => {
    if (!emailStr) return;
    const list = byDonorEmail.get(emailStr);
    if (list) list.push(item);
    else byDonorEmail.set(emailStr, [item]);
  };

  for (let i = 0; i < completedDonations.length; i += 1) {
    const d = completedDonations[i];
    if (!isCompletedDonationRow(d)) continue;

    const dId = Number(d?.id ?? d?.donation_id ?? 0);
    const rawAmount = Number(
      d?.amount ?? d?.donation_amount ?? d?.total ?? d?.gross_amount ?? 0
    );
    const amountCents =
      Number.isFinite(rawAmount) && rawAmount > 0
        ? Math.round(rawAmount * 100)
        : 0;
    const amountDollars = Number((amountCents / 100).toFixed(2));
    const dateRaw = String(
      d?.created_at ?? d?.date_created ?? d?.date ?? d?.paid_at ?? ""
    ).trim();
    const tsRaw = parseLocalTimestamp(dateRaw);

    const parsedDonor =
      parseJsonObject(d?.donor) ?? parseJsonObject(d?.user) ?? {};

    const item: ParsedCompletedDonation = {
      dedupeKey:
        dId > 0
          ? "id:" + String(dId)
          : "uid:" + String(d?.uid ?? d?.transaction_id ?? i),
      id: dId,
      amountCents,
      amountDollars,
      currency: String(d?.currency_code ?? d?.currency ?? USD_PREFIX),
      dateRaw,
      ts: Number.isNaN(tsRaw) ? 0 : tsRaw,
    };

    const colId = Number(d?.donor_id ?? d?.user_id ?? 0);
    const jsonId = Number(
      parsedDonor.id ?? parsedDonor.ID ?? parsedDonor.user_id ?? 0
    );
    pushId(colId, item);
    if (jsonId > 0 && jsonId !== colId) {
      pushId(jsonId, item);
    }

    const emailCandidate = String(
      parsedDonor.email ??
        parsedDonor.user_email ??
        d?.donor_email ??
        d?.email ??
        d?.user_email ??
        ""
    )
      .trim()
      .toLowerCase();
    if (emailCandidate) {
      pushEmail(emailCandidate, item);
    }
  }

  return donorRows.map((donor: any) => {
    const dId = idOf(donor);
    const dEmail = String(donor?.email ?? donor?.user_email ?? "")
      .trim()
      .toLowerCase();

    const candidateLists: (ParsedCompletedDonation[] | undefined)[] = [];
    if (dId > 0) {
      candidateLists.push(byDonorId.get(dId));
    }
    if (dEmail) {
      candidateLists.push(byDonorEmail.get(dEmail));
    }

    const seenKeys = new Set<string>();
    let count = 0;
    let totalCents = 0;
    let latest: ParsedCompletedDonation | null = null;

    for (let cIdx = 0; cIdx < candidateLists.length; cIdx += 1) {
      const items = candidateLists[cIdx];
      if (!items) continue;

      for (let j = 0; j < items.length; j += 1) {
        const entry = items[j];
        if (seenKeys.has(entry.dedupeKey)) continue;
        seenKeys.add(entry.dedupeKey);
        count += 1;
        totalCents += entry.amountCents;

        if (
          latest === null ||
          entry.ts > latest.ts ||
          (entry.ts === latest.ts && entry.id > latest.id)
        ) {
          latest = entry;
        }
      }
    }

    const combinedTotal = Number((totalCents / 100).toFixed(2));

    return {
      ...donor,
      completed_combined_stats: true,
      number_of_contributions: count,
      donations_count: count,
      total_contributions: combinedTotal,
      total_given: combinedTotal,
      latest_donation_date: latest ? latest.dateRaw : null,
      latest_donation: latest
        ? {
            amount: latest.amountDollars,
            currency: latest.currency,
            date: latest.dateRaw,
          }
        : null,
    };
  });
}

export default function AdminDonorManager() {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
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
  const [editingId, setEditingId] = useState(0);
  const [form, setForm] = useState(blank);
  const [sendingReset, setSendingReset] = useState(false);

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

  // Group non-trash statuses into one D1 cache scope so switching All / Active is 0ms
  const statusScope = status === "trash" ? "trash" : "all";
  const swrKey = useMemo(
    () =>
      [
        "admin_donors",
        statusScope,
        debouncedSearch,
        queryDates.start,
        queryDates.end,
      ] as const,
    [statusScope, debouncedSearch, queryDates.start, queryDates.end]
  );

  const {
    data: dataset,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR(
    swrKey,
    async ([, scope, currentSearch, currentStart, currentEnd]) => {
      let baseRows: any[] = [];
      let isD1 = false;
      let hasCombinedStats = false;

      if (scope === "trash") {
        const primaryTrash = await fetchAllDonorPages(
          "trash",
          currentSearch,
          currentStart,
          currentEnd
        );

        if (primaryTrash.isD1) {
          baseRows = primaryTrash.rows.filter((r: any) =>
            isTrashedStatus(
              String(r?.status || r?.user_status || "").toLowerCase()
            )
          );
          isD1 = true;
          hasCombinedStats = primaryTrash.hasCombinedStats;
        } else {
          // WordPress fallback: check both "trash" and "trashed"
          const secondaryTrash = await fetchAllDonorPages(
            "trashed",
            currentSearch,
            currentStart,
            currentEnd
          ).catch(() => ({
            rows: [] as any[],
            isD1: false,
            hasCombinedStats: false,
          }));

          baseRows = dedupeById([
            ...primaryTrash.rows,
            ...secondaryTrash.rows,
          ]).filter((r: any) =>
            isTrashedStatus(
              String(r?.status || r?.user_status || "").toLowerCase()
            )
          );
          isD1 = false;
          hasCombinedStats = false;
        }
      } else {
        const primaryAll = await fetchAllDonorPages(
          undefined,
          currentSearch,
          currentStart,
          currentEnd
        );
        baseRows = primaryAll.rows;
        isD1 = primaryAll.isD1;
        hasCombinedStats = primaryAll.hasCombinedStats;
      }

      // If D1 INTERCEPT 7 did not already return combined (ID + email) completed stats,
      // compute them from completed donations so WP fallback & un-redeployed servers match 100%
      if (baseRows.length > 0 && !hasCombinedStats) {
        try {
          const completedDonations =
            await fetchAllCompletedDonationsForFallback();
          baseRows = combineDonorCompletedStats(baseRows, completedDonations);
        } catch {
          // Keep base donor rows if donations endpoint is unreachable
        }
      }

      return {
        rows: baseRows,
        isD1,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const rows: any[] = dataset?.rows || [];
  const isD1Source = Boolean(dataset?.isD1);
  const loading = isLoading;
  const displayError =
    actionError ||
    (swrError instanceof Error
      ? swrError.message
      : swrError
        ? "Unable to load donors."
        : "");

  const visibleRows: any[] = useMemo(() => {
    const startMs =
      !isD1Source && queryDates.start
        ? new Date(queryDates.start + "T00:00:00").getTime()
        : null;
    const endMs =
      !isD1Source && queryDates.end
        ? new Date(queryDates.end + "T23:59:59.999").getTime()
        : null;

    return rows.filter((r: any) => {
      const st = String(r?.status || r?.user_status || "active")
        .trim()
        .toLowerCase();

      if (status === "trash") {
        if (!isTrashedStatus(st)) return false;
      } else if (status !== "all") {
        if (st !== status) return false;
      } else if (isTrashedStatus(st)) {
        return false;
      }

      // Client-side date safety net when WordPress fallback handled the request
      if (startMs !== null || endMs !== null) {
        const ts = parseLocalTimestamp(createdDate(r));
        if (Number.isNaN(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
      }

      return true;
    });
  }, [rows, status, isD1Source, queryDates.start, queryDates.end]);

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / 10));
  const pageRows = useMemo(
    () => visibleRows.slice((page - 1) * 10, page * 10),
    [visibleRows, page]
  );

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
  }, [status, debouncedSearch, queryDates.start, queryDates.end]);

  const refreshDonors = useCallback(async () => {
    await mutate();
  }, [mutate]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setActionError("");
    try {
      const d: any = await adminApi("donor/create", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setNotice(d?.message || "Donor created successfully.");
      setOpen(false);
      setForm(blank);
      await refreshDonors();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to create donor."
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
        const overview = dataFrom(
          await adminApi("donor/" + String(id) + "/overview")
        );
        source = overview?.donor ?? overview ?? r;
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
    });
    setEditOpen(true);
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    setActionError("");
    try {
      const payload: any = { ...form };
      if (!payload.password) delete payload.password;
      const d: any = await adminApi(
        "donor/" + String(editingId) + "/update",
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      setNotice(d?.message || "Donor updated successfully.");
      setEditOpen(false);
      setForm(blank);
      await refreshDonors();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to update donor."
      );
    }
  }

  async function sendPasswordReset() {
    const email = form.email.trim();
    if (!email) {
      setActionError("This donor does not have an email address.");
      return;
    }
    setSendingReset(true);
    setActionError("");
    setNotice("");
    try {
      const d: any = await adminApi("auth/password-reset-mail", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setNotice(
        d?.message || "Password reset email sent successfully to " + email + "."
      );
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to send password reset email."
      );
    } finally {
      setSendingReset(false);
    }
  }

  async function remove(r: any, permanent = false) {
    const id = idOf(r);
    if (
      !confirm(
        permanent
          ? "Permanently delete this donor?"
          : "Move this donor to trash?"
      )
    ) {
      return;
    }
    setBusy(id);
    try {
      const d: any = await adminApi("donor/" + String(id) + "/delete", {
        method: "DELETE",
        body: JSON.stringify({
          delete_type: permanent ? "permanent" : "trash",
        }),
      });
      setNotice(
        d?.message ||
          (permanent ? "Donor permanently deleted." : "Donor moved to trash.")
      );
      await refreshDonors();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Donor action failed.");
    } finally {
      setBusy(null);
    }
  }

  async function restore(r: any) {
    const id = idOf(r);
    setBusy(id);
    try {
      const d: any = await adminApi("donors/bulk-action", {
        method: "POST",
        body: JSON.stringify({
          ids: [id],
          action: "restore",
          is_permanent_delete: false,
        }),
      });
      setNotice(d?.message || "Donor restored.");
      await refreshDonors();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to restore donor."
      );
    } finally {
      setBusy(null);
    }
  }

  async function bulkAction(actionType: "trash" | "restore") {
    if (!selectedIds.length) return;
    const confirmMsg =
      "Move " +
      String(selectedIds.length) +
      " selected donor" +
      (selectedIds.length === 1 ? "" : "s") +
      " to trash?";
    if (actionType === "trash" && !confirm(confirmMsg)) {
      return;
    }

    setActionError("");
    try {
      const d: any = await adminApi("donors/bulk-action", {
        method: "POST",
        body: JSON.stringify({
          ids: selectedIds,
          action: actionType,
          is_permanent_delete: false,
        }),
      });
      setNotice(
        d?.message ||
          (actionType === "restore"
            ? "Selected donors restored."
            : "Selected donors moved to trash.")
      );
      setSelectedIds([]);
      await refreshDonors();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Bulk action failed.");
    }
  }

  async function emptyTrash() {
    if (!confirm("Permanently delete all trashed donors?")) return;
    try {
      const d: any = await adminApi("donors/empty-trash", {
        method: "POST",
        body: "{}",
      });
      setNotice(d?.message || "Donor trash emptied.");
      await refreshDonors();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Unable to empty trash.");
    }
  }

  const fields = [
    ["first_name", "First name", true],
    ["last_name", "Last name", false],
    ["email", "Email", true],
    ["username", "Username", true],
    ["password", "Password", false],
    ["phone", "Phone", false],
  ] as const;

  const formMarkup = (label: string, submit: (e: FormEvent) => void) => (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {fields.map(([k, l, req]) => (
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
        <Button type="submit">{label}</Button>
      </div>
    </form>
  );

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);

  return (
    <CardBox className="w-full !max-w-none">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Donors</h5>
            {isValidating && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-darklink">
            Donor details, completed donations, total given, latest donation and
            account creation date.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {selectedIds.length > 0 && (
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
                <Icon icon="solar:user-plus-rounded-line-duotone" /> Create New
                Donor
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create New Donor</DialogTitle>
              </DialogHeader>
              {formMarkup("Create donor", create)}
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_180px_240px]">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search donors"
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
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
              Status: {status} ×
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
          tableClass="admin-donors-table"
          columns={[
            "Donor Details",
            "Donations",
            "Total Given",
            "Latest Donation",
            "Date Created",
            "Actions",
          ]}
        />
      </div>

      <div className="mt-4 overflow-x-auto">
        <Table className="admin-donors-table">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[60px]">
                <input
                  type="checkbox"
                  aria-label="Select all donors"
                  checked={
                    pageRows.length > 0 &&
                    pageRows.every((r: any) => selectedIds.includes(idOf(r)))
                  }
                  onChange={(e) => {
                    const pageIds = pageRows
                      .map((r: any) => idOf(r))
                      .filter(Boolean);

                    setSelectedIds((current) =>
                      e.target.checked
                        ? Array.from(new Set([...current, ...pageIds]))
                        : current.filter((id) => !pageIds.includes(id))
                    );
                  }}
                />
              </TableHead>
              <TableHead>Donor Details</TableHead>
              <TableHead>Donations</TableHead>
              <TableHead>Total Given</TableHead>
              <TableHead>Latest Donation</TableHead>
              <TableHead>Date Created</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center">
                  Loading donors…
                </TableCell>
              </TableRow>
            ) : visibleRows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-darklink"
                >
                  No donors found.
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((r: any) => {
                const id = idOf(r);
                const st = String(
                  r.status || r.user_status || "active"
                ).toLowerCase();
                const latest = latestDonation(r);
                const rowCurrency = r.currency || USD_PREFIX;
                const donorLinkPath = "/dashboard/donors/" + String(id);
                const shortDisplay = String(
                  r?.first_name || nameOf(r) || "Donor #" + String(id)
                )
                  .trim()
                  .split(/\s+/)[0];

                let latestDisplay = "—";
                if (latest && typeof latest === "object") {
                  const amtPrefix =
                    latest.amount != null
                      ? money(latest.amount, latest.currency || rowCurrency) +
                        " · "
                      : "";
                  latestDisplay =
                    amtPrefix + fmtDate(latest.date || latest.created_at);
                } else if (latest != null) {
                  latestDisplay = money(latest, rowCurrency);
                }

                return (
                  <TableRow key={id}>
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={"Select donor " + String(id)}
                        checked={selectedIds.includes(id)}
                        onChange={(e) =>
                          setSelectedIds((current) =>
                            e.target.checked
                              ? Array.from(new Set([...current, id]))
                              : current.filter(
                                  (selectedId) => selectedId !== id
                                )
                          )
                        }
                      />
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
                          <Link
                            href={donorLinkPath}
                            className="font-medium hover:text-primary"
                          >
                            {shortDisplay}
                          </Link>
                          <div className="text-xs text-darklink">
                            {r.email || r.user_email || "—"}
                            {r.phone ? " · " + String(r.phone) : ""}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {donationCount(r)}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {money(totalGiven(r), rowCurrency)}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {latestDisplay}
                    </TableCell>
                    <TableCell>{fmtDate(createdDate(r))}</TableCell>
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
                          <DropdownMenuItem
                            onClick={() => router.push(donorLinkPath)}
                          >
                            <Icon icon="solar:eye-line-duotone" /> View donor
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {isTrashedStatus(st) ? (
                            <>
                              <DropdownMenuItem onClick={() => void restore(r)}>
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
        totalRecords={visibleRows.length}
        pageSize={10}
        recordLabel="donors"
        onPageChange={setPage}
      />

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Donor</DialogTitle>
          </DialogHeader>

          {formMarkup("Save changes", saveEdit)}

          <div className="border-t border-ld pt-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium">Password reset</p>
                <p className="mt-1 text-xs text-darklink">
                  Send a password reset link to {form.email || "this donor"}.
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={() => void sendPasswordReset()}
                disabled={sendingReset || !form.email.trim()}
              >
                <Icon icon="solar:letter-line-duotone" />
                {sendingReset ? "Sending..." : "Send reset password email"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </CardBox>
  );
}