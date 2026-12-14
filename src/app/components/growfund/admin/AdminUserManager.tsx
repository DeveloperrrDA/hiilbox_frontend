"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import CardBox from "@/app/components/shared/CardBox";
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
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";

import { adminApi } from "./adminApi";

/* -------------------------------------------------------------------------- */
/*                                    Types                                   */
/* -------------------------------------------------------------------------- */

const NO_ROLE_KEY = "__none__";

const CORE_ROLE_KEYS = [
  "growfund_donor",
  "growfund_fundraiser",
  "administrator",
  "subscriber",
] as const;

type UserRole =
  | "administrator"
  | "growfund_donor"
  | "growfund_fundraiser"
  | "subscriber"
  | string;

interface GrowfundUser {
  id: number;
  username: string;
  name: string;
  email: string;
  role: UserRole;
  registered_date?: string;

  // Fallbacks in case the API changes later
  user_registered?: string;
  registered?: string;
  registration_date?: string;

  [key: string]: unknown;
}

interface PaginationMeta {
  total?: number;
  per_page?: number;
  total_pages?: number;
  last_page?: number;
  [key: string]: unknown;
}

interface UsersResponse {
  data: GrowfundUser[];
  count?: number;
  total?: number;
  overall?: number;
  current_page?: number;
  per_page?: number;
  has_more?: boolean;
  pagination?: PaginationMeta;
  paginated?: PaginationMeta;
}

type SortOrder = "ASC" | "DESC";

type SortField =
  | "ID"
  | "user_login"
  | "display_name"
  | "user_email"
  | "role"
  | "user_registered";

interface RoleCardConfig {
  label: string;
  pluralLabel: string;
  icon: string;
  iconBoxClass: string;
  activeCardClass: string;
}

/* -------------------------------------------------------------------------- */
/*                                   Helpers                                  */
/* -------------------------------------------------------------------------- */

const ROLE_CARD_STYLES: Record<string, RoleCardConfig> = {
  growfund_donor: {
    label: "Donor",
    pluralLabel: "Donors",
    icon: "solar:user-hand-up-bold-duotone",
    iconBoxClass:
      "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400",
    activeCardClass:
      "border-emerald-500 bg-emerald-500/[0.04] ring-1 ring-emerald-500/30 dark:bg-emerald-500/10",
  },
  growfund_fundraiser: {
    label: "Fundraiser",
    pluralLabel: "Fundraisers",
    icon: "solar:hand-money-bold",
    iconBoxClass:
      "bg-sky-500/10 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400",
    activeCardClass:
      "border-sky-500 bg-sky-500/[0.04] ring-1 ring-sky-500/30 dark:bg-sky-500/10",
  },
  administrator: {
    label: "Administrator",
    pluralLabel: "Administrators",
    icon: "solar:shield-check-bold-duotone",
    iconBoxClass:
      "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400",
    activeCardClass:
      "border-amber-500 bg-amber-500/[0.04] ring-1 ring-amber-500/30 dark:bg-amber-500/10",
  },
  subscriber: {
    label: "Subscriber",
    pluralLabel: "Subscribers",
    icon: "solar:user-check-rounded-bold-duotone",
    iconBoxClass:
      "bg-purple-500/10 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400",
    activeCardClass:
      "border-purple-500 bg-purple-500/[0.04] ring-1 ring-purple-500/30 dark:bg-purple-500/10",
  },
  [NO_ROLE_KEY]: {
    label: "No Role",
    pluralLabel: "No Role",
    icon: "solar:shield-warning-bold-duotone",
    iconBoxClass:
      "bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400",
    activeCardClass:
      "border-rose-500 bg-rose-500/[0.04] ring-1 ring-rose-500/30 dark:bg-rose-500/10",
  },
};

function normalizeRoleKey(rawRole?: unknown): string {
  const cleaned = String(rawRole ?? "")
    .trim()
    .toLowerCase();
  return cleaned || NO_ROLE_KEY;
}

function formatRole(rawRole?: string, plural = false): string {
  const key = normalizeRoleKey(rawRole);
  const preset = ROLE_CARD_STYLES[key];
  if (preset) {
    return plural ? preset.pluralLabel : preset.label;
  }

  const base = key
    .replace(/^growfund_/, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

  if (!plural) return base;
  return base.endsWith("s") ? base : `${base}s`;
}

function getRoleCardConfig(roleKey: string): RoleCardConfig {
  if (ROLE_CARD_STYLES[roleKey]) {
    return ROLE_CARD_STYLES[roleKey];
  }
  return {
    label: formatRole(roleKey, false),
    pluralLabel: formatRole(roleKey, true),
    icon: "solar:user-plus-rounded-line-duotone",
    iconBoxClass:
      "bg-teal-500/10 text-teal-600 dark:bg-teal-500/20 dark:text-teal-400",
    activeCardClass:
      "border-teal-500 bg-teal-500/[0.04] ring-1 ring-teal-500/30 dark:bg-teal-500/10",
  };
}

function roleVariant(rawRole?: string) {
  const key = normalizeRoleKey(rawRole);
  switch (key) {
    case "growfund_donor":
      return "lightSuccess";
    case "growfund_fundraiser":
      return "lightPrimary";
    case "administrator":
      return "lightWarning";
    case "subscriber":
      return "lightSecondary";
    case NO_ROLE_KEY:
      return "lightError";
    default:
      return "lightSecondary";
  }
}

function getRegistrationDate(user: GrowfundUser): string | undefined {
  return (
    user.registered_date ||
    user.user_registered ||
    user.registered ||
    user.registration_date ||
    undefined
  );
}

function parseLocalTimestamp(raw?: string): number {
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

function formatUserDate(value?: string) {
  if (!value) return "—";
  const ts = parseLocalTimestamp(value);
  if (Number.isNaN(ts)) {
    return value;
  }

  return new Date(ts).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function getInitials(name?: string, username?: string) {
  const value = name?.trim() || username?.trim() || "?";
  const words = value.split(/\s+/).filter(Boolean);

  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }

  return value.substring(0, 2).toUpperCase();
}

function normalizeSearchInput(raw: string): string {
  return raw.trim();
}

/**
 * Strictly searches `id`, `username`, `name`, and `email` (never `role`).
 */
function matchesUserSearch(user: GrowfundUser, rawQuery: string): boolean {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return true;

  const normalizedQuery = trimmed.replace(/\s+/g, " ");
  const idQuery = /^#\d+$/.test(normalizedQuery)
    ? normalizedQuery.slice(1)
    : normalizedQuery;

  const idStr = String(user.id ?? "").trim();
  const username = String(user.username ?? "")
    .trim()
    .toLowerCase();
  const name = String(user.name ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const email = String(user.email ?? "")
    .trim()
    .toLowerCase();

  return (
    (Boolean(idQuery) && idStr.includes(idQuery)) ||
    `#${idStr}` === normalizedQuery ||
    username.includes(normalizedQuery) ||
    name.includes(normalizedQuery) ||
    email.includes(normalizedQuery)
  );
}

function isD1UsersResponse(res: unknown): boolean {
  if (!res || typeof res !== "object") return false;
  const record = res as Record<string, unknown>;
  return Boolean(
    record.pagination && record.paginated && Array.isArray(record.data)
  );
}

function dedupeUsersById(list: GrowfundUser[]): GrowfundUser[] {
  const byId = new Map<number, GrowfundUser>();
  const withoutId: GrowfundUser[] = [];

  for (const row of list) {
    const numId = Number(row?.id ?? 0);
    if (Number.isFinite(numId) && numId > 0) {
      if (!byId.has(numId)) {
        byId.set(numId, {
          ...row,
          id: numId,
          username: String(row?.username ?? ""),
          name: String(row?.name ?? ""),
          email: String(row?.email ?? ""),
          role: String(row?.role ?? ""),
        });
      }
    } else {
      withoutId.push(row);
    }
  }

  return [...Array.from(byId.values()), ...withoutId];
}

async function fetchAllUsersDirectory(): Promise<{
  users: GrowfundUser[];
  isD1: boolean;
}> {
  const requestedPerPage = 100;
  const firstParams = new URLSearchParams({
    page: "1",
    per_page: String(requestedPerPage),
    orderby: "user_registered",
    order: "DESC",
  });

  const firstResult: UsersResponse = await adminApi(
    `users/paginated?${firstParams.toString()}`
  );

  const firstBatch: GrowfundUser[] = Array.isArray(firstResult?.data)
    ? firstResult.data
    : [];
  const detectedD1 = isD1UsersResponse(firstResult);

  const expectedTotal = Number(
    firstResult?.overall ??
      firstResult?.total ??
      firstResult?.pagination?.total ??
      firstBatch.length
  );

  const hasMoreFirst =
    firstResult?.has_more === true ||
    (Number.isFinite(expectedTotal) &&
      expectedTotal > 0 &&
      firstBatch.length < expectedTotal);

  if (!hasMoreFirst || firstBatch.length === 0) {
    return {
      users: dedupeUsersById(firstBatch),
      isD1: detectedD1,
    };
  }

  const effectivePerPage = Math.max(
    1,
    Number(
      firstResult?.per_page ??
        firstResult?.pagination?.per_page ??
        firstBatch.length
    )
  );

  const collected: GrowfundUser[] = [...firstBatch];

  if (Number.isFinite(expectedTotal) && expectedTotal > firstBatch.length) {
    const totalPages = Math.min(
      200,
      Math.ceil(expectedTotal / effectivePerPage)
    );
    const remainingPages: number[] = [];
    for (let p = 2; p <= totalPages; p += 1) {
      remainingPages.push(p);
    }

    const chunkSize = 5;
    for (let i = 0; i < remainingPages.length; i += chunkSize) {
      const chunk = remainingPages.slice(i, i + chunkSize);
      const responses = await Promise.all(
        chunk.map((pageNum) => {
          const q = new URLSearchParams({
            page: String(pageNum),
            per_page: String(effectivePerPage),
            orderby: "user_registered",
            order: "DESC",
          });
          return adminApi(
            `users/paginated?${q.toString()}`
          ) as Promise<UsersResponse>;
        })
      );

      let reachedEnd = false;
      for (const res of responses) {
        const batch = Array.isArray(res?.data) ? res.data : [];
        if (batch.length === 0) {
          reachedEnd = true;
        } else {
          collected.push(...batch);
        }
      }

      if (reachedEnd || collected.length >= expectedTotal) {
        break;
      }
    }
  } else {
    let currentPage = 2;
    while (currentPage <= 200) {
      const q = new URLSearchParams({
        page: String(currentPage),
        per_page: String(effectivePerPage),
        orderby: "user_registered",
        order: "DESC",
      });
      const res: UsersResponse = await adminApi(
        `users/paginated?${q.toString()}`
      );
      const batch = Array.isArray(res?.data) ? res.data : [];
      if (batch.length === 0) break;
      collected.push(...batch);
      if (res?.has_more === false || batch.length < effectivePerPage) break;
      currentPage += 1;
    }
  }

  return {
    users: dedupeUsersById(collected),
    isD1: detectedD1,
  };
}

/* -------------------------------------------------------------------------- */
/*                              Admin User Manager                            */
/* -------------------------------------------------------------------------- */

export default function AdminUserManager() {
  /* -------------------------------- Pagination ------------------------------- */

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  /* --------------------------------- Sorting -------------------------------- */

  const [orderby, setOrderby] = useState<SortField>("user_registered");
  const [order, setOrder] = useState<SortOrder>("DESC");

  /* --------------------------------- Filters -------------------------------- */

  const [role, setRole] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  // Debounce search input by 200ms (instant clear)
  useEffect(() => {
    const cleaned = normalizeSearchInput(search);
    if (!cleaned) {
      setDebouncedSearch("");
      return;
    }
    const timer = setTimeout(() => setDebouncedSearch(cleaned), 200);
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

  /* -------------------------------------------------------------------------- */
  /*                          SWR Full Users Directory                          */
  /* -------------------------------------------------------------------------- */

  const {
    data: directoryResult,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR("admin_users_full_directory", fetchAllUsersDirectory, {
    revalidateOnFocus: false,
    dedupingInterval: 30000,
    keepPreviousData: true,
  });

  const allUsers: GrowfundUser[] = directoryResult?.users ?? [];
  const loading = isLoading && !directoryResult;
  const refreshing = isValidating && !loading;

  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load users."
    : "";

  /* -------------------------------------------------------------------------- */
  /*           Discover All Roles (Core Roles + Unassigned / Custom)            */
  /* -------------------------------------------------------------------------- */

  const availableRoleKeys = useMemo(() => {
    const ordered: string[] = [...CORE_ROLE_KEYS];
    const seen = new Set<string>(ordered);
    let sawNoRole = false;

    for (const user of allUsers) {
      const rKey = normalizeRoleKey(user.role);
      if (rKey === NO_ROLE_KEY) {
        sawNoRole = true;
      } else if (!seen.has(rKey)) {
        seen.add(rKey);
        ordered.push(rKey);
      }
    }

    if (sawNoRole || role === NO_ROLE_KEY) {
      ordered.push(NO_ROLE_KEY);
    } else if (role && !seen.has(role)) {
      ordered.push(role);
    }

    return ordered;
  }, [allUsers, role]);

  /* -------------------------------------------------------------------------- */
  /*      Base Filtered Pool (Search + Registration Date -> Powers Cards)       */
  /* -------------------------------------------------------------------------- */

  const baseFilteredUsers: GrowfundUser[] = useMemo(() => {
    const startMs = queryDates.start
      ? new Date(`${queryDates.start}T00:00:00`).getTime()
      : null;
    const endMs = queryDates.end
      ? new Date(`${queryDates.end}T23:59:59.999`).getTime()
      : null;

    return allUsers.filter((user) => {
      if (debouncedSearch && !matchesUserSearch(user, debouncedSearch)) {
        return false;
      }

      if (startMs !== null || endMs !== null) {
        const ts = parseLocalTimestamp(getRegistrationDate(user));
        if (Number.isNaN(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
      }

      return true;
    });
  }, [allUsers, debouncedSearch, queryDates.start, queryDates.end]);

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const key of availableRoleKeys) {
      counts[key] = 0;
    }

    for (const user of baseFilteredUsers) {
      const key = normalizeRoleKey(user.role);
      counts[key] = (counts[key] ?? 0) + 1;
    }

    return counts;
  }, [baseFilteredUsers, availableRoleKeys]);

  /* -------------------------------------------------------------------------- */
  /*                 Role Filter + Sorting + Page Slice                         */
  /* -------------------------------------------------------------------------- */

  const sortedUsers: GrowfundUser[] = useMemo(() => {
    const filtered = role
      ? baseFilteredUsers.filter((u) => normalizeRoleKey(u.role) === role)
      : baseFilteredUsers;

    const dir = order === "ASC" ? 1 : -1;

    return [...filtered].sort((a, b) => {
      let cmp = 0;

      switch (orderby) {
        case "ID":
          cmp = Number(a.id || 0) - Number(b.id || 0);
          break;
        case "display_name":
          cmp = String(a.name || a.username || "").localeCompare(
            String(b.name || b.username || ""),
            undefined,
            { sensitivity: "base" }
          );
          break;
        case "user_login":
          cmp = String(a.username || "").localeCompare(
            String(b.username || ""),
            undefined,
            { sensitivity: "base" }
          );
          break;
        case "user_email":
          cmp = String(a.email || "").localeCompare(
            String(b.email || ""),
            undefined,
            { sensitivity: "base" }
          );
          break;
        case "role":
          cmp = formatRole(a.role).localeCompare(
            formatRole(b.role),
            undefined,
            { sensitivity: "base" }
          );
          break;
        case "user_registered":
        default: {
          const aTs = parseLocalTimestamp(getRegistrationDate(a));
          const bTs = parseLocalTimestamp(getRegistrationDate(b));
          const safeA = Number.isNaN(aTs) ? 0 : aTs;
          const safeB = Number.isNaN(bTs) ? 0 : bTs;
          cmp = safeA - safeB;
          break;
        }
      }

      if (cmp !== 0) return cmp * dir;
      return (Number(a.id || 0) - Number(b.id || 0)) * dir;
    });
  }, [baseFilteredUsers, role, orderby, order]);

  const totalRecords = sortedUsers.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / perPage));

  useEffect(() => {
    setPage(1);
  }, [role, debouncedSearch, queryDates.start, queryDates.end, perPage]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const pageUsers = useMemo(
    () => sortedUsers.slice((page - 1) * perPage, page * perPage),
    [sortedUsers, page, perPage]
  );

  const changePage = useCallback(
    (nextPage: number) => {
      if (nextPage < 1 || nextPage > totalPages) {
        return;
      }
      setPage(nextPage);
    },
    [totalPages]
  );

  /* -------------------------------------------------------------------------- */
  /*                                   Sorting                                  */
  /* -------------------------------------------------------------------------- */

  function handleSort(field: SortField) {
    if (orderby === field) {
      setOrder((current) => (current === "ASC" ? "DESC" : "ASC"));
    } else {
      setOrderby(field);
      setOrder(field === "user_registered" || field === "ID" ? "DESC" : "ASC");
    }
    setPage(1);
  }

  function SortIcon({ field }: { field: SortField }) {
    if (orderby !== field) {
      return (
        <Icon
          icon="solar:sort-vertical-line-duotone"
          className="text-base text-darklink"
        />
      );
    }

    return (
      <Icon
        icon={
          order === "ASC"
            ? "solar:alt-arrow-up-linear"
            : "solar:alt-arrow-down-linear"
        }
        className="text-base text-primary"
      />
    );
  }

  /* -------------------------------------------------------------------------- */
  /*                             Filters & Role Cards                           */
  /* -------------------------------------------------------------------------- */

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);
  const hasNonRoleFilters = Boolean(search.trim() !== "" || hasDateFilter);
  const hasActiveFilters = Boolean(role !== "" || hasNonRoleFilters);

  function clearDateFilter() {
    setDateRange("all");
    setStartDate("");
    setEndDate("");
    setPage(1);
  }

  function clearAllFilters() {
    setRole("");
    setSearch("");
    setDebouncedSearch("");
    setDateRange("all");
    setStartDate("");
    setEndDate("");
    setPage(1);
  }

  const totalBaseCount = baseFilteredUsers.length;
  const formatShare = (count: number) => {
    if (totalBaseCount <= 0) return "0% of total";
    return `${Math.round((count / totalBaseCount) * 100)}% of total`;
  };

  const summaryCards = useMemo(() => {
    const cards: Array<{
      key: string;
      label: string;
      count: number;
      subtitle: string;
      icon: string;
      iconBoxClass: string;
      activeCardClass: string;
    }> = [
      {
        key: "",
        label: "All Users",
        count: totalBaseCount,
        subtitle: hasNonRoleFilters ? "Matching filters" : "Total users",
        icon: "solar:users-group-rounded-bold-duotone",
        iconBoxClass: "bg-primary/10 text-primary dark:bg-primary/20",
        activeCardClass:
          "border-primary bg-primary/[0.04] ring-1 ring-primary/30 dark:bg-primary/10",
      },
    ];

    for (const roleKey of availableRoleKeys) {
      const cfg = getRoleCardConfig(roleKey);
      const count = roleCounts[roleKey] ?? 0;
      cards.push({
        key: roleKey,
        label: cfg.pluralLabel,
        count,
        subtitle: formatShare(count),
        icon: cfg.icon,
        iconBoxClass: cfg.iconBoxClass,
        activeCardClass: cfg.activeCardClass,
      });
    }

    return cards;
  }, [totalBaseCount, hasNonRoleFilters, availableRoleKeys, roleCounts]);

  const cardsGridColsClass =
    summaryCards.length === 5
      ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-5"
      : summaryCards.length === 6
        ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6"
        : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6";

  /* -------------------------------------------------------------------------- */
  /*                                   Render                                   */
  /* -------------------------------------------------------------------------- */

  return (
    <CardBox className="w-full !max-w-none">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h5 className="card-title">Users</h5>
            {refreshing && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>

          <p className="mt-1 text-sm text-darklink">
            View registered users, account roles and registration dates.
          </p>
        </div>

        <Button
          variant="outline"
          disabled={refreshing}
          onClick={() => void mutate()}
        >
          <Icon
            icon="solar:refresh-line-duotone"
            className={refreshing ? "animate-spin" : ""}
          />
          Refresh
        </Button>
      </div>

      {/* Role Summary Cards (Recalculated Live with Search & Date Filters) */}
      <div className={`mt-5 grid gap-3 sm:gap-4 ${cardsGridColsClass}`}>
        {summaryCards.map((card, index) => {
          const isActive = role === card.key;
          const mobileSpanClass =
            summaryCards.length % 2 === 1 && index === 0
              ? "col-span-2 sm:col-span-1"
              : "";

          return (
            <button
              key={card.key || "all"}
              type="button"
              aria-pressed={isActive}
              onClick={() => {
                setRole((current) =>
                  current === card.key && card.key !== "" ? "" : card.key
                );
                setPage(1);
              }}
              className={`group flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all ${mobileSpanClass} ${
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
        })}
      </div>

      {/* Filters */}
      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_200px_240px_150px]">
        {/* Search by ID, username, name, email */}
        <div className="relative">
          <Icon
            icon="solar:magnifer-line-duotone"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-darklink"
          />

          <input
            type="text"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search by ID, username, name or email..."
            className="w-full rounded-md border border-ld bg-transparent py-2.5 pl-10 pr-8 outline-none focus:border-primary"
          />

          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearch("");
                setDebouncedSearch("");
                setPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-darklink hover:text-dark dark:hover:text-white"
            >
              <Icon icon="solar:close-circle-line-duotone" className="text-base" />
            </button>
          )}
        </div>

        {/* Role */}
        <select
          value={role}
          onChange={(event) => {
            setRole(event.target.value);
            setPage(1);
          }}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5 outline-none focus:border-primary"
        >
          <option value="">All roles</option>
          {availableRoleKeys.map((roleKey) => (
            <option key={roleKey} value={roleKey}>
              {formatRole(roleKey, true)}
            </option>
          ))}
        </select>

        {/* Date selector */}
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

        {/* Page size */}
        <select
          value={perPage}
          onChange={(event) => {
            setPerPage(Number(event.target.value));
            setPage(1);
          }}
          className="rounded-md border border-ld bg-transparent px-3 py-2.5 outline-none focus:border-primary"
        >
          <option value={10}>10 per page</option>
          <option value={25}>25 per page</option>
          <option value={50}>50 per page</option>
          <option value={100}>100 per page</option>
        </select>
      </div>

      {/* Active filters */}
      {hasActiveFilters && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Active filters:</span>

          {role && (
            <button
              type="button"
              onClick={() => {
                setRole("");
                setPage(1);
              }}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray dark:hover:bg-darkgray"
            >
              Role: {formatRole(role)} ×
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
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray dark:hover:bg-darkgray"
            >
              Search: {search.trim()} ×
            </button>
          )}

          {hasDateFilter && (
            <button
              type="button"
              onClick={clearDateFilter}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray dark:hover:bg-darkgray"
            >
              {dateRange === "custom"
                ? `Date: ${startDate || "…"} – ${endDate || "Select end"}`
                : `Date: ${dateRange.replaceAll("_", " ")}`}{" "}
              ×
            </button>
          )}

          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs font-medium text-primary hover:underline"
          >
            Clear all
          </button>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="mt-4 rounded-md bg-lighterror px-4 py-3 text-sm text-error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>

            <button
              type="button"
              onClick={() => void mutate()}
              className="font-medium hover:underline"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="mt-5 overflow-x-auto">
        <Table className="admin-users-table">
          <TableHeader>
            <TableRow>
              <TableHead>
                <button
                  type="button"
                  onClick={() => handleSort("ID")}
                  className="flex items-center gap-1.5 hover:text-primary"
                >
                  ID
                  <SortIcon field="ID" />
                </button>
              </TableHead>

              <TableHead>
                <button
                  type="button"
                  onClick={() => handleSort("display_name")}
                  className="flex items-center gap-1.5 hover:text-primary"
                >
                  Name
                  <SortIcon field="display_name" />
                </button>
              </TableHead>

              <TableHead>
                <button
                  type="button"
                  onClick={() => handleSort("user_login")}
                  className="flex items-center gap-1.5 hover:text-primary"
                >
                  Username
                  <SortIcon field="user_login" />
                </button>
              </TableHead>

              <TableHead>
                <button
                  type="button"
                  onClick={() => handleSort("user_email")}
                  className="flex items-center gap-1.5 hover:text-primary"
                >
                  Email
                  <SortIcon field="user_email" />
                </button>
              </TableHead>

              <TableHead>
                <button
                  type="button"
                  onClick={() => handleSort("role")}
                  className="flex items-center gap-1.5 hover:text-primary"
                >
                  Role
                  <SortIcon field="role" />
                </button>
              </TableHead>

              <TableHead>
                <button
                  type="button"
                  onClick={() => handleSort("user_registered")}
                  className="flex items-center gap-1.5 hover:text-primary"
                >
                  Registered
                  <SortIcon field="user_registered" />
                </button>
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {loading && (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center">
                  <div className="flex items-center justify-center gap-2 text-darklink">
                    <Icon
                      icon="solar:refresh-line-duotone"
                      className="animate-spin text-xl"
                    />
                    Loading users…
                  </div>
                </TableCell>
              </TableRow>
            )}

            {!loading && !error && pageUsers.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-darklink"
                >
                  {hasActiveFilters
                    ? "No users match the selected filters."
                    : "No users found."}
                </TableCell>
              </TableRow>
            )}

            {!loading &&
              !error &&
              pageUsers.map((user: GrowfundUser) => (
                <TableRow key={user.id}>
                  <TableCell className="tabular-nums text-darklink">
                    #{user.id}
                  </TableCell>

                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-lightprimary text-xs font-semibold text-primary">
                        {getInitials(user.name, user.username)}
                      </div>

                      <div className="min-w-0">
                        <div className="font-medium">
                          {user.name?.trim() || "Unnamed user"}
                        </div>
                        <div className="text-xs text-darklink">
                          User #{user.id}
                        </div>
                      </div>
                    </div>
                  </TableCell>

                  <TableCell>{user.username || "—"}</TableCell>

                  <TableCell>
                    {user.email ? (
                      <a
                        href={`mailto:${user.email}`}
                        className="hover:text-primary hover:underline"
                      >
                        {user.email}
                      </a>
                    ) : (
                      "—"
                    )}
                  </TableCell>

                  <TableCell>
                    <Badge variant={roleVariant(user.role) as any}>
                      {formatRole(user.role)}
                    </Badge>
                  </TableCell>

                  <TableCell className="whitespace-nowrap tabular-nums">
                    {formatUserDate(getRegistrationDate(user))}
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      {!loading && !error && totalRecords > 0 && (
        <ListPagination
          page={page}
          totalPages={totalPages}
          totalRecords={totalRecords}
          pageSize={perPage}
          recordLabel="users"
          onPageChange={changePage}
        />
      )}
    </CardBox>
  );
}