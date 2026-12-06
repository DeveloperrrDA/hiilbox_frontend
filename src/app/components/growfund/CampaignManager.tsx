"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ListPagination from "@/app/components/growfund/shared/ListPagination";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { authFetch } from "@/lib/client-auth-fetch";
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
} from "@/components/ui/dialog";
import { Icon } from "@iconify/react";
import { campaignImage } from "@/lib/dashboard/campaignMedia";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import {
  getDateRange,
  formatDateParam,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";

const USD_SIGN = String.fromCharCode(36);

type Campaign = {
  [key: string]: any;
  id: number;
  title: string;
  status?: string;
  raised_amount?: number;
  fund_raised?: number;
  net_raised?: number;
  net_raised_exact?: string;
  paid_donations_count?: number;
  number_of_contributions?: number;
  goal_amount?: number;
  goal?: number;
  number_of_contributors?: number;
  is_paused?: boolean;
  is_hidden?: boolean;
  is_ended?: boolean;
  end_date?: string | null;
};

interface CampaignsBundle {
  rows: Campaign[];
  totalDonations: number | null;
  uniqueContributors: number | null;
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

function micro5ToNumber(micro5: number): number {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return Number(String(whole) + "." + frac);
}

function formatMicro5Money(micro5: number): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return USD_SIGN + whole.toLocaleString("en-US") + "." + frac;
}

function formatGoalMoney(goalValue: number): string {
  const safe = Number.isFinite(goalValue) ? goalValue : 0;
  return (
    USD_SIGN +
    safe.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function campaignNetMicro5(c: Campaign): number {
  if (
    typeof c?.net_raised_exact === "string" &&
    c.net_raised_exact.trim() !== ""
  ) {
    return dollarsToMicro5(c.net_raised_exact);
  }
  if (c?.net_raised !== undefined && c?.net_raised !== null) {
    return dollarsToMicro5(c.net_raised);
  }
  return 0;
}

function campaignCompletedDonations(c: Campaign): number {
  const count = Number(
    c?.paid_donations_count ?? c?.number_of_contributions ?? 0
  );
  return Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0;
}

/* -------------------------------------------------------------------------- */
/*                Campaign Status Pills, Creator & Date Helpers               */
/* -------------------------------------------------------------------------- */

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
  return typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, any>)
    : null;
}

function isTrueFlag(value: any): boolean {
  return (
    value === true ||
    value === 1 ||
    String(value ?? "").trim().toLowerCase() === "true" ||
    String(value ?? "").trim() === "1"
  );
}

function campaignStatus(row: any): string {
  const normalize = (value: any) => String(value ?? "").trim().toLowerCase();

  const primaryStatus =
    [row?.status, row?.campaign_status, row?.post_status]
      .map(normalize)
      .find(Boolean) || "unknown";

  if (["trash", "trashed"].includes(primaryStatus)) {
    return "trashed";
  }

  if (
    ["pending", "review", "submitted", "awaiting_review", "inactive"].includes(
      primaryStatus
    )
  ) {
    return "pending";
  }

  if (["declined", "denied", "rejected"].includes(primaryStatus)) {
    return "declined";
  }

  if (["cancelled", "canceled"].includes(primaryStatus)) {
    return "cancelled";
  }

  if (primaryStatus === "draft") {
    return "draft";
  }

  const secondaryStatus = [
    row?.secondary_status,
    row?.campaign_secondary_status,
  ]
    .map(normalize)
    .find(Boolean);

  if (
    isTrueFlag(row?.is_ended) ||
    primaryStatus === "ended" ||
    secondaryStatus === "ended"
  ) {
    return "ended";
  }

  if (
    isTrueFlag(row?.is_paused) ||
    primaryStatus === "paused" ||
    secondaryStatus === "paused"
  ) {
    return "paused";
  }

  if (
    isTrueFlag(row?.is_hidden) ||
    primaryStatus === "hidden" ||
    secondaryStatus === "hidden"
  ) {
    return "hidden";
  }

  if (
    secondaryStatus &&
    !["", "none", "null", "default"].includes(secondaryStatus)
  ) {
    return secondaryStatus;
  }

  if (primaryStatus === "completed" || primaryStatus === "complete") {
    return "completed";
  }

  if (primaryStatus === "funded") {
    return "funded";
  }

  const netDollars = micro5ToNumber(campaignNetMicro5(row));
  const grossAmount = Number(
    row?.raised_amount ?? row?.fund_raised ?? row?.raised ?? 0
  );
  const goalAmount = Number(row?.goal_amount ?? row?.goal ?? 0);

  if (goalAmount > 0 && (netDollars >= goalAmount || grossAmount >= goalAmount)) {
    return "funded";
  }

  return primaryStatus;
}

function getCampaignStatusBadge(status: string): {
  label: string;
  icon: string;
  className: string;
} {
  if (["published", "active", "approved"].includes(status)) {
    return {
      label: status.charAt(0).toUpperCase() + status.slice(1),
      icon: "solar:check-circle-outline",
      className:
        "border-[#bbf7d0] bg-[#dcfce7] text-[#166534] [.dark_&]:border-[#22c55e]/30 [.dark_&]:bg-[#22c55e]/15 [.dark_&]:text-[#4ade80]",
    };
  }
  if (status === "funded") {
    return {
      label: "Funded",
      icon: "solar:confetti-outline",
      className:
        "border-[#bbf7d0] bg-[#dcfce7] text-[#166534] [.dark_&]:border-[#22c55e]/30 [.dark_&]:bg-[#22c55e]/15 [.dark_&]:text-[#4ade80]",
    };
  }
  if (status === "launched") {
    return {
      label: "Launched",
      icon: "solar:rocket-outline",
      className:
        "border-[#bfdbfe] bg-[#dbeafe] text-[#1d4ed8] [.dark_&]:border-[#3b82f6]/30 [.dark_&]:bg-[#3b82f6]/15 [.dark_&]:text-[#60a5fa]",
    };
  }
  if (status === "completed") {
    return {
      label: "Completed",
      icon: "solar:flag-2-outline",
      className:
        "border-[#99f6e4] bg-[#ccfbf1] text-[#0f766e] [.dark_&]:border-[#14b8a6]/30 [.dark_&]:bg-[#14b8a6]/15 [.dark_&]:text-[#2dd4bf]",
    };
  }
  if (status === "paused") {
    return {
      label: "Paused",
      icon: "solar:pause-circle-outline",
      className:
        "border-[#fde68a] bg-[#fef3c7] text-[#b45309] [.dark_&]:border-[#f59e0b]/30 [.dark_&]:bg-[#f59e0b]/15 [.dark_&]:text-[#fbbf24]",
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
  if (status === "hidden") {
    return {
      label: "Hidden",
      icon: "solar:eye-closed-outline",
      className:
        "border-[#fde68a] bg-[#fef3c7] text-[#b45309] [.dark_&]:border-[#f59e0b]/30 [.dark_&]:bg-[#f59e0b]/15 [.dark_&]:text-[#fbbf24]",
    };
  }
  if (status === "ended") {
    return {
      label: "Ended",
      icon: "solar:close-circle-outline",
      className:
        "border-[#fecaca] bg-[#fee2e2] text-[#dc2626] [.dark_&]:border-[#ef4444]/30 [.dark_&]:bg-[#ef4444]/15 [.dark_&]:text-[#f87171]",
    };
  }
  if (status === "declined" || status === "cancelled") {
    return {
      label: status === "declined" ? "Declined" : "Cancelled",
      icon: "solar:forbidden-circle-outline",
      className:
        "border-[#fecaca] bg-[#fee2e2] text-[#dc2626] [.dark_&]:border-[#ef4444]/30 [.dark_&]:bg-[#ef4444]/15 [.dark_&]:text-[#f87171]",
    };
  }
  if (status === "trashed" || status === "trash") {
    return {
      label: "Trashed",
      icon: "solar:trash-bin-trash-outline",
      className:
        "border-[#fecaca] bg-[#fee2e2] text-[#dc2626] [.dark_&]:border-[#ef4444]/30 [.dark_&]:bg-[#ef4444]/15 [.dark_&]:text-[#f87171]",
    };
  }

  const pretty = status
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return {
    label: pretty || "Draft",
    icon: "solar:document-text-outline",
    className:
      "border-gray-200 bg-gray-100 text-gray-700 [.dark_&]:border-gray-700 [.dark_&]:bg-gray-800 [.dark_&]:text-gray-300",
  };
}

function statusMatches(row: any, wanted: string): boolean {
  const actual = campaignStatus(row);

  if (wanted === "all") return actual !== "trashed";

  const groups: Record<string, string[]> = {
    pending: ["pending", "review", "submitted", "awaiting_review", "inactive"],
    published: ["published"],
    active: ["active", "published", "launched", "approved"],
    paused: ["paused"],
    ended: ["ended"],
    hidden: ["hidden"],
    funded: ["funded"],
    completed: ["completed", "complete"],
    draft: ["draft"],
    declined: ["declined", "denied", "rejected"],
    cancelled: ["cancelled", "canceled"],
    trash: ["trash", "trashed"],
  };

  return (groups[wanted] ?? [wanted]).includes(actual);
}

function createdDate(row: any): string {
  const candidates = [
    row?.created_at,
    row?.date_created,
    row?.created_date,
    row?.post_date,
    row?.start_date,
    row?.date,
    row?.created,
    row?.campaign?.created_at,
    row?.campaign?.date_created,
    row?.campaign?.start_date,
  ];
  for (let i = 0; i < candidates.length; i += 1) {
    const v = candidates[i];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return String(v).trim();
    }
  }
  return "";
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

function resolveCreatorName(c: Campaign): string {
  const f = parseJsonObject(c?.fundraiser) ?? c?.fundraiser;
  const a = parseJsonObject(c?.author) ?? c?.author;
  const cr = parseJsonObject(c?.creator) ?? c?.creator;

  const fullFrom = (obj: any) =>
    obj && typeof obj === "object"
      ? [obj.first_name, obj.last_name].filter(Boolean).join(" ").trim()
      : "";

  return String(
    f?.display_name ||
      fullFrom(f) ||
      f?.name ||
      a?.display_name ||
      fullFrom(a) ||
      a?.name ||
      cr?.display_name ||
      fullFrom(cr) ||
      cr?.name ||
      c?.fundraiser_name ||
      c?.author_name ||
      f?.email ||
      "—"
  );
}

function resolveThumb(c: Campaign): string {
  const viaHelper = campaignImage(c);
  if (viaHelper) return String(viaHelper);
  try {
    let imgs = c?.images;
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

async function fetchCampaignScope(
  scope: "all" | "trash"
): Promise<CampaignsBundle> {
  const accessToken =
    typeof window !== "undefined"
      ? localStorage.getItem("access_token") || ""
      : "";

  if (!accessToken) {
    throw new Error("Please sign in to manage your campaigns.");
  }

  const params = new URLSearchParams({ status: scope });
  const response = await fetch(
    `/api/dashboard/campaigns?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    }
  );

  const data: any = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.message || "Unable to load campaigns.");
  }

  return {
    rows: Array.isArray(data?.data) ? (data.data as Campaign[]) : [],
    totalDonations:
      typeof data?.total_donations === "number" ? data.total_donations : null,
    uniqueContributors:
      typeof data?.unique_contributors === "number"
        ? data.unique_contributors
        : null,
  };
}

export default function CampaignManager() {
  const router = useRouter();

  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const [workingId, setWorkingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  const [page, setPage] = useState(1);

  const [updateCampaign, setUpdateCampaign] = useState<Campaign | null>(null);
  const [updateTitle, setUpdateTitle] = useState("");
  const [updateDescription, setUpdateDescription] = useState("");
  const [updateImages, setUpdateImages] = useState<any[]>([]);
  const [postingUpdate, setPostingUpdate] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [trashCampaign, setTrashCampaign] = useState<Campaign | null>(null);
  const [trashingCampaign, setTrashingCampaign] = useState(false);

  const [updatesCampaign, setUpdatesCampaign] = useState<Campaign | null>(null);
  const [campaignUpdates, setCampaignUpdates] = useState<any[]>([]);
  const [updatesLoading, setUpdatesLoading] = useState(false);

  const token = () =>
    typeof window !== "undefined"
      ? localStorage.getItem("access_token") || ""
      : "";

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

  // Close search quick-jump dropdown when clicking outside
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Primary SWR cache for all non-trashed campaigns (kept warm so KPIs & tabs are 0ms)
  const {
    data: allBundle,
    error: allSwrError,
    isLoading: allLoading,
    isValidating: allValidating,
    mutate: mutateAll,
  } = useSWR<CampaignsBundle>(
    ["fundraiser_campaigns_scope", "all"],
    () => fetchCampaignScope("all"),
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  // Lazy SWR cache for Trash scope (only fetched when `filter === "trash"`)
  const {
    data: trashBundle,
    error: trashSwrError,
    isLoading: trashLoading,
    isValidating: trashValidating,
    mutate: mutateTrash,
  } = useSWR<CampaignsBundle>(
    filter === "trash" ? ["fundraiser_campaigns_scope", "trash"] : null,
    () => fetchCampaignScope("trash"),
    {
      revalidateOnFocus: false,
      dedupingInterval: 15000,
      keepPreviousData: true,
    }
  );

  const refreshAll = useCallback(async () => {
    await Promise.all([
      mutateAll(),
      filter === "trash" ? mutateTrash() : Promise.resolve(),
    ]);
  }, [mutateAll, mutateTrash, filter]);

  const nonTrashedCampaigns = allBundle?.rows ?? [];
  const activeScopeRows =
    filter === "trash" ? (trashBundle?.rows ?? []) : nonTrashedCampaigns;

  const loading = filter === "trash" ? trashLoading : allLoading;
  const isValidating = filter === "trash" ? trashValidating : allValidating;
  const activeSwrError = filter === "trash" ? trashSwrError : allSwrError;
  const error =
    actionError ||
    (activeSwrError instanceof Error
      ? activeSwrError.message
      : activeSwrError
        ? "Unable to load campaigns."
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

  /* ------------------------------------------------------------------------ */
  /*               Untouched WordPress Mutation Handlers                      */
  /* ------------------------------------------------------------------------ */

  async function createCampaignDraft() {
    if (creatingCampaign) return;

    setCreatingCampaign(true);
    setActionError("");
    setNotice("");

    try {
      const response = await authFetch("/api/campaigns/create-draft", {
        method: "POST",
      });

      const data: any = await response.json().catch(() => null);

      if (!response.ok || data?.success === false) {
        throw new Error(data?.message || "Unable to create campaign draft.");
      }

      const campaignId = Number(data?.data?.id ?? data?.id);

      if (!Number.isFinite(campaignId) || campaignId <= 0) {
        throw new Error(
          "Campaign creation did not return a valid campaign ID."
        );
      }

      router.push(`/dashboard/campaigns/${campaignId}/edit`);
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to create campaign draft."
      );
      setCreatingCampaign(false);
    }
  }

  async function confirmTrashCampaign() {
    if (!trashCampaign) return;

    const accessToken = token();
    if (!accessToken) return;

    const id = trashCampaign.id;

    setTrashingCampaign(true);
    setWorkingId(id);
    setActionError("");
    setNotice("");

    try {
      const response = await fetch(`/api/dashboard/campaigns/${id}/delete`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      });

      const data: any = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.message || "Unable to move campaign to trash.");
      }

      setNotice(data?.message || "Campaign moved to trash.");
      setTrashCampaign(null);
      await Promise.all([mutateAll(), mutateTrash()]);
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to move campaign to trash."
      );
    } finally {
      setTrashingCampaign(false);
      setWorkingId(null);
    }
  }

  function openPostUpdate(c: Campaign) {
    setUpdateCampaign(c);
    setUpdateTitle("");
    setUpdateDescription("");
    setUpdateImages([]);
    setActionError("");
  }

  async function uploadUpdateImage(files: FileList | null) {
    if (!files?.length) return;
    const accessToken = token();
    if (!accessToken) return;

    setUploadingImage(true);
    setActionError("");
    try {
      const form = new FormData();
      Array.from(files).forEach((file) => form.append("images[]", file));
      const res = await fetch("/api/campaigns/media", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      });
      const json: any = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.message || "Image upload failed.");
      const uploaded = Array.isArray(json?.images)
        ? json.images
        : Array.isArray(json?.data?.images)
          ? json.data.images
          : [];
      setUpdateImages((current) => [...current, ...uploaded]);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Image upload failed.");
    } finally {
      setUploadingImage(false);
    }
  }

  async function submitPostUpdate() {
    if (!updateCampaign) return;
    const title = updateTitle.trim();
    const description = updateDescription.trim();
    if (!title || !description) {
      setActionError("Title and description are required.");
      return;
    }
    const accessToken = token();
    if (!accessToken) return;

    setPostingUpdate(true);
    setActionError("");
    setNotice("");
    try {
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const res = await fetch("/api/admin/growfund/campaign/update/create", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          campaign_id: updateCampaign.id,
          title,
          slug,
          description,
          image: updateImages,
        }),
      });
      const json: any = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.message || "Unable to post campaign update.");
      }
      setNotice(json?.message || "Campaign update posted successfully.");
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

  async function openUpdates(c: Campaign) {
    setUpdatesCampaign(c);
    setCampaignUpdates([]);
    setUpdatesLoading(true);
    setActionError("");
    try {
      const qs = new URLSearchParams({
        page: "1",
        per_page: "100",
        campaign_id: String(c.id),
      });
      const res = await fetch(`/api/campaigns/updates?${qs.toString()}`, {
        cache: "no-store",
      });
      const json: any = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.message || "Unable to load campaign updates.");
      }
      const list = Array.isArray(json?.data?.results)
        ? json.data.results
        : Array.isArray(json?.paginated?.results)
          ? json.paginated.results
          : Array.isArray(json?.data)
            ? json.data
            : Array.isArray(json?.results)
              ? json.results
              : [];
      setCampaignUpdates(list);
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to load campaign updates."
      );
    } finally {
      setUpdatesLoading(false);
    }
  }

  async function bulkCampaign(
    ids: number[],
    actionName: string,
    confirmText?: string
  ) {
    if (!ids.length) return;
    if (confirmText && !window.confirm(confirmText)) return;
    const accessToken = token();
    if (!accessToken) return;

    setActionError("");
    setNotice("");
    try {
      const res = await fetch("/api/dashboard/campaigns/bulk-action", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ids, action: actionName }),
      });
      const json: any = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.message || "Campaign action failed.");
      }
      setNotice(json?.message || "Campaigns updated successfully.");
      await Promise.all([mutateAll(), mutateTrash()]);
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Campaign action failed."
      );
    }
  }

  async function emptyTrash() {
    const accessToken = token();
    if (!accessToken) return;
    if (
      !window.confirm(
        "Permanently delete all of your trashed campaigns? This cannot be undone."
      )
    ) {
      return;
    }

    setActionError("");
    setNotice("");
    try {
      const res = await fetch("/api/dashboard/campaigns?status=trash", {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      const json: any = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.message || "Unable to load trash.");
      const trashed = (Array.isArray(json?.data) ? json.data : []).filter(
        (c: any) => statusMatches(c, "trash")
      );
      const ids = trashed.map((c: any) => Number(c?.id)).filter(Boolean);
      if (!ids.length) {
        setNotice("Trash is already empty.");
        return;
      }
      await bulkCampaign(ids, "delete");
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to empty trash."
      );
    }
  }

  async function duplicateCampaign(c: Campaign) {
    const accessToken = token();
    if (!accessToken) return;
    setWorkingId(c.id);
    setActionError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/admin/growfund/campaign/${c.id}/duplicate`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: "{}",
        }
      );
      const data: any = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.message || "Unable to duplicate campaign.");
      }
      setNotice(data?.message || "Campaign duplicated successfully.");
      await mutateAll();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to duplicate campaign."
      );
    } finally {
      setWorkingId(null);
    }
  }

  /* ------------------------------------------------------------------------ */
  /*               0ms Client Filtering, Pagination & Summary KPIs            */
  /* ------------------------------------------------------------------------ */

  const filteredCampaigns = useMemo(() => {
    const startBound = queryDates.start
      ? new Date(queryDates.start + "T00:00:00")
      : null;
    const endBound = queryDates.end
      ? new Date(queryDates.end + "T23:59:59.999")
      : null;
    const q = debouncedSearch.toLowerCase();

    return activeScopeRows.filter((c) => {
      if (!statusMatches(c, filter)) return false;

      if (q) {
        const hay = [
          String(c?.id ?? ""),
          String(c?.title ?? ""),
          String(c?.slug ?? ""),
          resolveCreatorName(c),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (startBound || endBound) {
        const raw = createdDate(c);
        const d = parseLocalDate(raw);
        if (!d) return false;
        if (startBound && d < startBound) return false;
        if (endBound && d > endBound) return false;
      }

      return true;
    });
  }, [
    activeScopeRows,
    filter,
    debouncedSearch,
    queryDates.start,
    queryDates.end,
  ]);

  const quickSearchMatches = useMemo(() => {
    const raw = normalizeIdSearch(search).toLowerCase();
    if (!raw) return [];
    return nonTrashedCampaigns
      .filter((c) => {
        const hay = [
          String(c?.id ?? ""),
          String(c?.title ?? ""),
          String(c?.slug ?? ""),
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(raw);
      })
      .slice(0, 8);
  }, [search, nonTrashedCampaigns]);

  const totalPages = Math.max(1, Math.ceil(filteredCampaigns.length / 10));

  useEffect(() => {
    setPage((current) => Math.min(current, totalPages));
  }, [totalPages]);

  useEffect(() => {
    setPage(1);
  }, [filter, debouncedSearch, queryDates.start, queryDates.end]);

  const visibleCampaigns = useMemo(
    () => filteredCampaigns.slice((page - 1) * 10, page * 10),
    [filteredCampaigns, page]
  );

  const totals = useMemo(() => {
    let netMicro5Sum = 0;
    let activeCount = 0;
    let rowDonationsSum = 0;
    let fallbackContributorsSum = 0;

    for (let i = 0; i < nonTrashedCampaigns.length; i += 1) {
      const c = nonTrashedCampaigns[i];
      netMicro5Sum += campaignNetMicro5(c);
      rowDonationsSum += campaignCompletedDonations(c);
      fallbackContributorsSum += Number(c?.number_of_contributors ?? 0);

      const st = campaignStatus(c);
      if (
        ["published", "active", "launched", "approved", "funded"].includes(st)
      ) {
        activeCount += 1;
      }
    }

    return {
      all: nonTrashedCampaigns.length,
      active: activeCount,
      netMicro5: netMicro5Sum,
      donations:
        allBundle?.totalDonations !== null &&
        allBundle?.totalDonations !== undefined
          ? allBundle.totalDonations
          : rowDonationsSum,
      contributors:
        allBundle?.uniqueContributors !== null &&
        allBundle?.uniqueContributors !== undefined
          ? allBundle.uniqueContributors
          : fallbackContributorsSum,
    };
  }, [
    nonTrashedCampaigns,
    allBundle?.totalDonations,
    allBundle?.uniqueContributors,
  ]);

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);

  return (
    <div className="space-y-7">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-5">
        {[
          [
            "My campaigns",
            allLoading ? "…" : totals.all.toLocaleString(),
            "solar:flag-2-line-duotone",
          ],
          [
            "Active",
            allLoading ? "…" : totals.active.toLocaleString(),
            "solar:play-circle-line-duotone",
          ],
          [
            "Net Raised",
            allLoading ? "…" : formatMicro5Money(totals.netMicro5),
            "solar:wallet-money-line-duotone",
          ],
          [
            "Total Donations",
            allLoading ? "…" : totals.donations.toLocaleString(),
            "solar:hand-money-line-duotone",
          ],
          [
            "Contributors",
            allLoading ? "…" : totals.contributors.toLocaleString(),
            "solar:users-group-rounded-line-duotone",
          ],
        ].map(([label, value, icon]) => (
          <CardBox key={String(label)}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm text-darklink">{label}</p>
                <h4 className="mt-2 truncate text-2xl font-semibold tabular-nums">
                  {value}
                </h4>
              </div>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lightprimary text-primary">
                <Icon icon={String(icon)} height={23} />
              </span>
            </div>
          </CardBox>
        ))}
      </div>

      <CardBox className="w-full !max-w-none">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h5 className="card-title">Campaigns</h5>
              {isValidating && !loading && (
                <span className="text-xs text-primary animate-pulse">
                  Syncing...
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-darklink">
              Manage campaigns where you are listed as the fundraiser.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isValidating}
              onClick={() => void refreshAll()}
            >
              <Icon
                icon="solar:refresh-line-duotone"
                className={isValidating && !loading ? "animate-spin" : ""}
              />
              Refresh
            </Button>

            {filter === "trash" && (
              <Button variant="outline" onClick={() => void emptyTrash()}>
                <Icon icon="solar:trash-bin-trash-line-duotone" />
                Empty trash
              </Button>
            )}

            <Button
              type="button"
              disabled={creatingCampaign}
              onClick={() => void createCampaignDraft()}
            >
              <Icon
                icon={
                  creatingCampaign
                    ? "solar:refresh-circle-line-duotone"
                    : "solar:add-circle-line-duotone"
                }
                height={20}
              />
              {creatingCampaign ? "Creating..." : "Create campaign"}
            </Button>
          </div>
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div ref={searchBoxRef} className="relative flex-1">
            <Icon
              icon="solar:magnifer-linear"
              className="absolute left-3 top-5 -translate-y-1/2 text-darklink"
              height={20}
            />
            <input
              value={search}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearch(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Search your campaigns"
              className="w-full rounded-md border border-ld bg-transparent py-2.5 pl-10 pr-3 outline-none focus:border-primary"
            />
            {searchFocused &&
              search.trim() &&
              quickSearchMatches.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-md border border-ld bg-white p-1 shadow-lg dark:bg-darkgray">
                  {quickSearchMatches.map((c) => {
                    const image = resolveThumb(c);
                    return (
                      <Link
                        key={c.id}
                        href={`/dashboard/campaigns/${c.id}/edit`}
                        onClick={() => setSearchFocused(false)}
                        className="flex items-center gap-3 rounded-md px-3 py-2 hover:bg-lightgray dark:hover:bg-gray-800"
                      >
                        {image ? (
                          <img
                            src={image}
                            alt=""
                            className="h-9 w-9 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <span className="h-9 w-9 shrink-0 rounded-md bg-lightgray dark:bg-gray-700" />
                        )}
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {c.title || `Campaign #${c.id}`}
                          </span>
                          <span className="text-xs text-darklink">
                            Campaign #{c.id}
                          </span>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
          </div>

          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="rounded-md border border-ld bg-transparent px-3 py-2.5 outline-none focus:border-primary"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="published">Published</option>
            <option value="paused">Paused</option>
            <option value="hidden">Hidden</option>
            <option value="ended">Ended</option>
            <option value="pending">Pending</option>
            <option value="draft">Draft</option>
            <option value="funded">Funded</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="declined">Declined</option>
            <option value="trash">Trash</option>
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
          />
        </div>

        {(filter !== "all" || search.trim() || hasDateFilter) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Active filters:</span>

            {filter !== "all" && (
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="rounded-full border border-ld px-3 py-1 text-xs capitalize hover:bg-lightgray"
              >
                Status: {filter} ×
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
                setFilter("all");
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
            tableClass="campaign-list-table"
            columns={[
              "Campaign ID",
              "Campaign",
              "Creator",
              "Raised / Goal",
              "Donations",
              "Date Created",
              "Status",
              "Actions",
            ]}
          />
        </div>

        <div className="mt-4 overflow-x-auto">
          <Table className="campaign-list-table">
            <TableHeader>
              <TableRow>
                <TableHead>Campaign ID</TableHead>
                <TableHead>Campaign</TableHead>
                <TableHead>Creator</TableHead>
                <TableHead>Raised / Goal</TableHead>
                <TableHead>Donations</TableHead>
                <TableHead>Date Created</TableHead>
                <TableHead>Status</TableHead>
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
                    Loading campaigns…
                  </TableCell>
                </TableRow>
              ) : visibleCampaigns.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={8}
                    className="py-10 text-center text-darklink"
                  >
                    No campaigns found for this account.
                  </TableCell>
                </TableRow>
              ) : (
                visibleCampaigns.map((c) => {
                  const netMicro5 = campaignNetMicro5(c);
                  const netDollars = micro5ToNumber(netMicro5);
                  const goal = Number(c.goal_amount ?? c.goal ?? 0);
                  const busy = workingId === c.id;
                  const image = resolveThumb(c);
                  const status = campaignStatus(c);
                  const statusPill = getCampaignStatusBadge(status);
                  const creator = resolveCreatorName(c);
                  const rawCreated = createdDate(c);
                  const parsedCreated = parseLocalDate(rawCreated);
                  const paidDonations = campaignCompletedDonations(c);

                  return (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium tabular-nums">
                        #{c.id}
                      </TableCell>

                      <TableCell>
                        <Link
                          href={`/dashboard/campaigns/${c.id}/edit`}
                          className="flex items-center gap-3 font-medium text-dark hover:text-primary dark:text-white"
                        >
                          {image ? (
                            <img
                              src={image}
                              alt=""
                              className="h-11 w-11 shrink-0 rounded-md object-cover"
                            />
                          ) : (
                            <span className="h-11 w-11 shrink-0 rounded-md bg-lightgray dark:bg-gray-800" />
                          )}

                          <span className="block line-clamp-1">
                            {c.title || `Campaign #${c.id}`}
                          </span>
                        </Link>
                      </TableCell>

                      <TableCell>{creator}</TableCell>

                      <TableCell>
                        <div className="min-w-40">
                          <p className="font-medium tabular-nums">
                            {formatMicro5Money(netMicro5)}
                            {goal > 0 && (
                              <span className="font-normal text-darklink">
                                {" "}
                                / {formatGoalMoney(goal)}
                              </span>
                            )}
                          </p>

                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-lightgray dark:bg-gray-800">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{
                                width: `${
                                  goal > 0
                                    ? Math.min(100, (netDollars / goal) * 100)
                                    : 0
                                }%`,
                              }}
                            />
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="tabular-nums font-medium">
                        {paidDonations.toLocaleString()}
                      </TableCell>

                      <TableCell className="whitespace-nowrap text-darklink">
                        {parsedCreated
                          ? parsedCreated.toLocaleDateString()
                          : "—"}
                      </TableCell>

                      <TableCell>
                        <span
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium shadow-sm ${statusPill.className}`}
                        >
                          <Icon
                            icon={statusPill.icon}
                            className="shrink-0 text-sm"
                          />
                          {statusPill.label}
                        </span>
                      </TableCell>

                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm" disabled={busy}>
                              <Icon
                                icon={
                                  busy
                                    ? "solar:refresh-circle-linear"
                                    : "solar:menu-dots-bold"
                                }
                                height={20}
                              />
                            </Button>
                          </DropdownMenuTrigger>

                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuItem
                              onClick={() => void openUpdates(c)}
                            >
                              <Icon icon="solar:document-text-line-duotone" />
                              Campaign updates
                            </DropdownMenuItem>

                            <DropdownMenuItem onClick={() => openPostUpdate(c)}>
                              <Icon icon="solar:document-add-line-duotone" />
                              Post an update
                            </DropdownMenuItem>

                            <DropdownMenuItem asChild>
                              <Link
                                href={`/dashboard/campaigns/${c.id}/overview`}
                              >
                                <Icon icon="solar:chart-2-line-duotone" />
                                Overview
                              </Link>
                            </DropdownMenuItem>

                            <DropdownMenuItem asChild>
                              <Link href={`/campaign/${c.id}`}>
                                <Icon icon="solar:eye-line-duotone" />
                                Preview
                              </Link>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => void duplicateCampaign(c)}
                            >
                              <Icon icon="solar:copy-line-duotone" />
                              Make a copy
                            </DropdownMenuItem>

                            <DropdownMenuSeparator />

                            {status === "trashed" ? (
                              <>
                                <DropdownMenuItem
                                  onClick={() =>
                                    void bulkCampaign([c.id], "restore")
                                  }
                                >
                                  <Icon icon="solar:restart-line-duotone" />
                                  Restore
                                </DropdownMenuItem>

                                <DropdownMenuItem
                                  className="text-error focus:text-error"
                                  onClick={() =>
                                    void bulkCampaign(
                                      [c.id],
                                      "delete",
                                      "Permanently delete this campaign? This cannot be undone."
                                    )
                                  }
                                >
                                  <Icon icon="solar:trash-bin-trash-line-duotone" />
                                  Delete permanently
                                </DropdownMenuItem>
                              </>
                            ) : (
                              <DropdownMenuItem
                                className="text-error focus:text-error"
                                onClick={() => setTrashCampaign(c)}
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

        {!loading && (
          <ListPagination
            page={page}
            totalPages={totalPages}
            totalRecords={filteredCampaigns.length}
            pageSize={10}
            onPageChange={setPage}
            recordLabel="campaigns"
          />
        )}
      </CardBox>

      {/* Move to Trash Confirmation Dialog */}
      <Dialog
        open={Boolean(trashCampaign)}
        onOpenChange={(open) => {
          if (!open && !trashingCampaign) {
            setTrashCampaign(null);
          }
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
                  `Campaign #${trashCampaign?.id ?? ""}`}
              </span>{" "}
              to trash?
            </p>

            <p className="text-sm text-darklink">
              You can restore this campaign later from the Trash filter.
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

      {/* Campaign Updates List Dialog */}
      <Dialog
        open={Boolean(updatesCampaign)}
        onOpenChange={(v) => !v && setUpdatesCampaign(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Campaign updates</DialogTitle>
          </DialogHeader>
          {updatesCampaign && (
            <div className="flex items-center justify-between rounded-md border border-ld p-3">
              <div>
                <div className="font-medium">
                  {updatesCampaign.title || `Campaign #${updatesCampaign.id}`}
                </div>
                <div className="text-xs text-darklink">
                  Updates linked to campaign #{updatesCampaign.id}
                </div>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  const c = updatesCampaign;
                  setUpdatesCampaign(null);
                  openPostUpdate(c);
                }}
              >
                <Icon icon="solar:add-circle-line-duotone" /> Post an update
              </Button>
            </div>
          )}
          <div className="max-h-[55vh] overflow-auto">
            {updatesLoading ? (
              <div className="py-10 text-center text-darklink">
                Loading updates…
              </div>
            ) : campaignUpdates.length === 0 ? (
              <div className="py-10 text-center text-darklink">
                No updates have been posted for this campaign.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {campaignUpdates.map((u: any, i: number) => (
                  <div key={String(u?.id ?? u?.post_id ?? i)} className="py-4">
                    <div className="font-medium">
                      {u?.title || u?.post_title || `Update #${u?.id ?? i + 1}`}
                    </div>
                    <div className="mt-1 whitespace-pre-wrap text-sm text-darklink">
                      {u?.description || u?.content || u?.post_content || ""}
                    </div>
                  </div>
                ))}
              </div>
            )}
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
          <div className="space-y-4">
            <label className="block text-sm">
              Title
              <input
                value={updateTitle}
                onChange={(e) => setUpdateTitle(e.target.value)}
                className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2.5"
              />
            </label>
            <label className="block text-sm">
              Update
              <textarea
                value={updateDescription}
                onChange={(e) => setUpdateDescription(e.target.value)}
                rows={6}
                className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2.5"
              />
            </label>
            <label className="block text-sm">
              Image
              <input
                type="file"
                accept="image/*"
                onChange={(e) => void uploadUpdateImage(e.target.files)}
                className="mt-1 block w-full text-sm"
              />
            </label>
            {updateImages.length > 0 && (
              <p className="text-xs text-success">
                {updateImages.length} image(s) uploaded.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setUpdateCampaign(null)}
              >
                Cancel
              </Button>
              <Button
                onClick={() => void submitPostUpdate()}
                disabled={postingUpdate || uploadingImage}
              >
                {postingUpdate
                  ? "Posting…"
                  : uploadingImage
                    ? "Uploading…"
                    : "Post update"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}