"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import CardBox from "@/app/components/shared/CardBox";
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

const USD_SIGN = String.fromCharCode(36);

type SummaryKey = "all" | "completed" | "pending" | "failed";
type DonationSummary = Record<SummaryKey, number | null>;

interface SummaryCardConfig {
  key: SummaryKey;
  label: string;
  icon: string;
  iconBoxClass: string;
  activeCardClass: string;
}

const SUMMARY_CARDS: SummaryCardConfig[] = [
  {
    key: "all",
    label: "Total Donations",
    icon: "solar:layers-bold-duotone",
    iconBoxClass: "bg-primary/10 text-primary dark:bg-primary/20",
    activeCardClass:
      "border-primary bg-primary/[0.05] ring-1 ring-primary/30 dark:bg-primary/10",
  },
  {
    key: "completed",
    label: "Completed",
    icon: "solar:check-circle-bold-duotone",
    iconBoxClass:
      "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400",
    activeCardClass:
      "border-emerald-500 bg-emerald-500/[0.05] ring-1 ring-emerald-500/30 dark:bg-emerald-500/10",
  },
  {
    key: "pending",
    label: "Pending",
    icon: "solar:clock-circle-bold-duotone",
    iconBoxClass:
      "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400",
    activeCardClass:
      "border-amber-500 bg-amber-500/[0.05] ring-1 ring-amber-500/30 dark:bg-amber-500/10",
  },
  {
    key: "failed",
    label: "Failed",
    icon: "solar:close-circle-bold-duotone",
    iconBoxClass: "bg-error/10 text-error dark:bg-error/20",
    activeCardClass:
      "border-error bg-error/[0.05] ring-1 ring-error/30 dark:bg-error/10",
  },
];

const EMPTY_SUMMARY: DonationSummary = {
  all: null,
  completed: null,
  pending: null,
  failed: null,
};

const COMPLETED_STATUS_SET = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

/* -------------------------------------------------------------------------- */
/*                         String & Parsing Utilities                         */
/* -------------------------------------------------------------------------- */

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

function isThreeLetterAlpha(value: string): boolean {
  if (value.length !== 3) return false;
  const upper = value.toUpperCase();
  for (let i = 0; i < 3; i += 1) {
    const code = upper.charCodeAt(i);
    if (code < 65 || code > 90) return false;
  }
  return true;
}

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

function isTruthyFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return (
      normalized === "1" ||
      normalized === "true" ||
      normalized === "yes"
    );
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/*                      Donation Status & Badge Styling                       */
/* -------------------------------------------------------------------------- */

function isTrashedStatus(s: string) {
  return s === "trash" || s === "trashed";
}

function statusOf(r: any): string {
  const rawStatus = String(r?.status ?? r?.donation_status ?? "")
    .trim()
    .toLowerCase();
  if (isTrashedStatus(rawStatus)) return "trashed";
  if (rawStatus) return rawStatus;
  const paymentStatus = String(r?.payment_status ?? "").trim().toLowerCase();
  return paymentStatus || "unknown";
}

function getDonationStatusBadge(rawStatus: unknown): {
  label: string;
  className: string;
} {
  const normalized = String(rawStatus ?? "")
    .trim()
    .toLowerCase();

  if (!normalized || normalized === "unknown") {
    return {
      label: "Unknown",
      className:
        "bg-[#f3f4f6] text-[#1f2937] [.dark_&]:bg-white/10 [.dark_&]:text-[#e5e7eb]",
    };
  }

  const prettyLabel = normalized
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  if (COMPLETED_STATUS_SET.has(normalized)) {
    return {
      label: prettyLabel === "Paid" ? "Paid" : "Completed",
      className:
        "bg-[#dcfce7] text-[#166534] [.dark_&]:bg-[#22c55e]/20 [.dark_&]:text-[#86efac]",
    };
  }

  if (["pending", "unpaid", "awaiting"].includes(normalized)) {
    return {
      label: prettyLabel,
      className:
        "bg-[#f3f4f6] text-[#1f2937] [.dark_&]:bg-white/10 [.dark_&]:text-[#e5e7eb]",
    };
  }

  if (["cancelled", "canceled"].includes(normalized)) {
    return {
      label: "Cancelled",
      className:
        "bg-[#fee2e2] text-[#991b1b] [.dark_&]:bg-[#ef4444]/20 [.dark_&]:text-[#fca5a5]",
    };
  }

  if (["failed", "expired"].includes(normalized)) {
    return {
      label: prettyLabel,
      className:
        "bg-[#ffedd5] text-[#9a3412] [.dark_&]:bg-[#f97316]/20 [.dark_&]:text-[#fdba74]",
    };
  }

  if (["trash", "trashed"].includes(normalized)) {
    return {
      label: "Trashed",
      className:
        "border border-[#d1d5db] bg-transparent text-[#1f2937] [.dark_&]:border-[#4b5563] [.dark_&]:text-[#e5e7eb]",
    };
  }

  if (["declined", "rejected", "denied"].includes(normalized)) {
    return {
      label: prettyLabel,
      className:
        "bg-[#ffe4e6] text-[#9f1239] [.dark_&]:bg-[#f43f5e]/20 [.dark_&]:text-[#fda4af]",
    };
  }

  if (["refunded", "reversed", "chargeback"].includes(normalized)) {
    return {
      label: prettyLabel,
      className:
        "bg-[#f3e8ff] text-[#6b21a8] [.dark_&]:bg-[#a855f7]/20 [.dark_&]:text-[#d8b4fe]",
    };
  }

  if (
    [
      "processing",
      "review",
      "in review",
      "in_review",
      "on-hold",
      "on_hold",
    ].includes(normalized)
  ) {
    return {
      label: prettyLabel,
      className:
        "bg-[#dbeafe] text-[#1e40af] [.dark_&]:bg-[#3b82f6]/20 [.dark_&]:text-[#93c5fd]",
    };
  }

  return {
    label: prettyLabel,
    className:
      "bg-[#f3f4f6] text-[#1f2937] [.dark_&]:bg-white/10 [.dark_&]:text-[#e5e7eb]",
  };
}

function getCampaignDropdownBadge(rawStatus: unknown): {
  label: string;
  className: string;
} {
  const st = String(rawStatus ?? "")
    .trim()
    .toLowerCase();

  if (["published", "active", "approved", "funded"].includes(st)) {
    return {
      label: st.charAt(0).toUpperCase() + st.slice(1),
      className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    };
  }
  if (["pending", "review", "submitted", "paused"].includes(st)) {
    return {
      label: st.charAt(0).toUpperCase() + st.slice(1),
      className: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
    };
  }
  if (["declined", "rejected", "cancelled", "trash", "trashed"].includes(st)) {
    return {
      label: st.charAt(0).toUpperCase() + st.slice(1),
      className: "bg-rose-500/10 text-rose-700 dark:text-rose-400",
    };
  }
  return {
    label: (st || "Draft").replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    className: "bg-slate-500/10 text-slate-700 dark:text-slate-300",
  };
}

function getCampaignOptionImage(c: any): string {
  try {
    let imgs = c?.images || c?.image || c?.campaign?.images;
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
    // Ignore malformed image data
  }
  return "";
}

function backendStatusParam(uiStatus: string): string | null {
  switch (uiStatus) {
    case "all":
      return null;
    case "paid":
      return "paid,completed";
    case "cancelled":
      return "cancelled,canceled";
    case "declined":
      return "declined,rejected,denied";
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
  if (wanted === "cancelled") {
    return rawSt === "cancelled" || rawSt === "canceled";
  }
  if (wanted === "declined") {
    return ["declined", "rejected", "denied"].includes(rawSt);
  }
  return rawSt === wanted || paySt === wanted;
}

/* -------------------------------------------------------------------------- */
/*                     Admin Donor Name & Row Helpers                         */
/* -------------------------------------------------------------------------- */

function cleanText(val: unknown): string {
  if (val === null || val === undefined) return "";
  const trimmed = String(val).trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "null" || lower === "undefined") return "";
  return trimmed;
}

function isPlaceholderName(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    !lower ||
    lower === "anonymous" ||
    lower === "guest" ||
    lower === "guest donor" ||
    lower === "unknown" ||
    lower === "—"
  );
}

function adminDonorName(r: any): string {
  const d = parseJsonObject(r?.donor) ?? parseJsonObject(r?.user) ?? {};

  const donorFirst = cleanText(d.first_name);
  const donorLast = cleanText(d.last_name);
  const combinedFromDonor = [donorFirst, donorLast]
    .filter((part) => part && !isPlaceholderName(part))
    .join(" ")
    .trim();

  if (combinedFromDonor) {
    return combinedFromDonor;
  }

  for (const candidate of [d.display_name, d.full_name, d.name]) {
    const cleaned = cleanText(candidate);
    if (cleaned && !isPlaceholderName(cleaned)) {
      return cleaned;
    }
  }

  const rowFirst = cleanText(r?.donor_first_name ?? r?.first_name);
  const rowLast = cleanText(r?.donor_last_name ?? r?.last_name);
  const combinedFromRow = [rowFirst, rowLast]
    .filter((part) => part && !isPlaceholderName(part))
    .join(" ")
    .trim();

  if (combinedFromRow) {
    return combinedFromRow;
  }

  for (const candidate of [
    r?.donor_name,
    r?.full_name,
    r?.display_name,
    r?.name,
  ]) {
    const cleaned = cleanText(candidate);
    if (cleaned && !isPlaceholderName(cleaned)) {
      return cleaned;
    }
  }

  for (const candidate of [
    d.username,
    d.email,
    d.user_email,
    r?.donor_email,
    r?.email,
    r?.user_email,
  ]) {
    const cleaned = cleanText(candidate);
    if (cleaned) {
      return cleaned;
    }
  }

  return isTruthyFlag(r?.is_anonymous) ? "Anonymous" : "Guest";
}

function donorType(r: any): "Guest" | "Registered" {
  const d = parseJsonObject(r?.donor) ?? parseJsonObject(r?.user) ?? {};
  const explicitType = cleanText(
    r?.donor_type ?? r?.user_type ?? d.type
  ).toLowerCase();

  if (explicitType) {
    if (explicitType === "guest" || explicitType === "anonymous") {
      return "Guest";
    }
    return "Registered";
  }

  const registeredId =
    d.id ?? d.ID ?? d.user_id ?? r?.donor_id ?? r?.user_id;

  if (
    registeredId !== undefined &&
    registeredId !== null &&
    Number(registeredId) > 0
  ) {
    return "Registered";
  }

  return "Guest";
}

function getDonorTypeBadge(type: "Guest" | "Registered"): {
  icon: string;
  className: string;
} {
  if (type === "Registered") {
    return {
      icon: "solar:user-check-rounded-outline",
      className:
        "border-[#c7d2fe] bg-[#eef2ff] text-[#3730a3] [.dark_&]:border-[#6366f1]/30 [.dark_&]:bg-[#6366f1]/15 [.dark_&]:text-[#a5b4fc]",
    };
  }

  return {
    icon: "solar:user-outline",
    className:
      "border-[#fde68a] bg-[#fef3c7] text-[#92400e] [.dark_&]:border-[#f59e0b]/30 [.dark_&]:bg-[#f59e0b]/15 [.dark_&]:text-[#fcd34d]",
  };
}

function normalizeIdSearch(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("#") && isDigitsOnly(trimmed.slice(1))) {
    return trimmed.slice(1);
  }
  return trimmed;
}

function normalizeSearchQuery(raw: string): string {
  const cleaned = normalizeIdSearch(raw);
  if (!cleaned) return "";
  return cleaned.replace(/\bslsh\b/gi, "SOS");
}

function normalizeCampaignFilterInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("#") && isDigitsOnly(trimmed.slice(1))) {
    return trimmed.slice(1);
  }
  return trimmed;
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

function campaignIdOf(r: any) {
  const parsedCamp = parseJsonObject(r?.campaign);
  const v = r?.campaign_id ?? parsedCamp?.id ?? r?.campaign?.id;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function campaignName(r: any) {
  const parsedCamp = parseJsonObject(r?.campaign);
  const cid = campaignIdOf(r);
  return (
    parsedCamp?.title ??
    r?.campaign?.title ??
    r?.campaign_title ??
    r?.campaign_name ??
    (cid ? "Campaign #" + String(cid) : "—")
  );
}

function dateOf(r: any) {
  return r?.date ?? r?.created_at ?? r?.date_created ?? r?.created_date;
}

/* -------------------------------------------------------------------------- */
/*       5-Decimal Exact Financial Helpers (10^-5 Units, No Rounding Up)      */
/* -------------------------------------------------------------------------- */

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
  const fracPart = parts[1] || "";
  const scaledFrac = fracPart.slice(0, decimals).padEnd(decimals, "0");
  return Number(wholePart) * Math.pow(10, decimals) + Number(scaledFrac);
}

function dollarsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 5);
}

function centsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 3);
}

function normalizeDisplayCurrency(rawCurrency: unknown, fallback = ""): string {
  const cleaned = cleanText(rawCurrency);
  if (!cleaned) return fallback;
  const upper = cleaned.toUpperCase();
  if (upper === "SOS" || upper === "SLSH") return "SLSH";
  return cleaned;
}

function getCurrencyPrefix(rawCurrency?: string): string {
  const trimmed = String(rawCurrency ?? USD_SIGN).trim();
  const upper = trimmed.toUpperCase();
  if (
    !trimmed ||
    trimmed === USD_SIGN ||
    upper === "USD" ||
    upper === "US" + USD_SIGN
  ) {
    return USD_SIGN;
  }
  if (upper === "SOS" || upper === "SLSH") {
    return "SLSH ";
  }
  if (isThreeLetterAlpha(trimmed)) {
    try {
      const parts = new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: upper,
      }).formatToParts(0);
      const sym = parts.find((p) => p.type === "currency")?.value;
      if (sym) {
        if (sym.toUpperCase() === "SOS") return "SLSH ";
        return isThreeLetterAlpha(sym) ? sym + " " : sym;
      }
    } catch {
      return upper + " ";
    }
  }
  return /^[A-Z]{2,6}$/i.test(trimmed) ? upper + " " : trimmed;
}

function formatPrimaryAmount(rawAmount: unknown, rawCurrency: string): string {
  if (rawCurrency.trim().toUpperCase() === "SLSH") {
    const n = Number(rawAmount ?? 0);
    const safe = Number.isFinite(n) ? n : 0;
    return (
      "SLSH " +
      safe.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }
  return money(rawAmount, rawCurrency);
}

function formatMicro5(micro5: number, rawCurrency?: string): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return (
    getCurrencyPrefix(rawCurrency) +
    whole.toLocaleString("en-US") +
    "." +
    frac
  );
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

function originalCurrencyOf(r: any): string {
  const normalized = normalizeDisplayCurrency(r?.original_currency, "");
  return normalized ? normalized.toUpperCase() : "";
}

function formatOriginalMajorAmount(
  rawAmount: unknown,
  rawOriginalCurrency?: unknown
): string {
  const cleaned = cleanText(rawAmount);
  if (!cleaned) return "—";

  const parsed = Number(cleaned.replace(/,/g, ""));
  if (!Number.isFinite(parsed)) return cleaned;

  const code = normalizeDisplayCurrency(rawOriginalCurrency, "").toUpperCase();
  const prefix = code ? getCurrencyPrefix(code) : "";
  const formatted = parsed.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 5,
  });

  return prefix + formatted;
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
  | "tip"
  | "originalCurrency"
  | "originalDonationAmount"
  | "originalTipAmount";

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
  originalCurrency: "Original Currency",
  originalDonationAmount: "Original Donation Amount",
  originalTipAmount: "Original Tip Amount",
};

const DEFAULT_HIDDEN_COLUMNS = new Set<ColumnKey>([
  "originalCurrency",
  "originalDonationAmount",
  "originalTipAmount",
]);

export default function AdminDonationManager() {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [campaignFilter, setCampaignFilter] = useState("");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>("");
  const [campaignDropdownOpen, setCampaignDropdownOpen] = useState(false);
  const campaignBoxRef = useRef<HTMLDivElement>(null);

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
        (Object.keys(labels) as ColumnKey[]).map((k) => [
          k,
          !DEFAULT_HIDDEN_COLUMNS.has(k),
        ])
      ) as Record<ColumnKey, boolean>
  );
  const visibleCount = useMemo(
    () => Object.values(visible).filter(Boolean).length + 2,
    [visible]
  );

  // Close campaign search dropdown on outside click
  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (
        campaignBoxRef.current &&
        !campaignBoxRef.current.contains(event.target as Node)
      ) {
        setCampaignDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Load campaigns list for the Campaign search dropdown
  const { data: campaignOptions = [] } = useSWR<any[]>(
    "admin_donations_campaign_options",
    async () => {
      try {
        const res: any = await adminApi("campaigns?page=1&per_page=200&status=all");
        const list = rowsFrom(res);
        const byId = new Map<number, any>();
        for (const item of list) {
          const cid = Number(item?.id ?? item?.ID ?? item?.campaign_id ?? 0);
          if (cid > 0 && !byId.has(cid)) {
            byId.set(cid, item);
          }
        }
        return Array.from(byId.values());
      } catch {
        return [] as any[];
      }
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 60000,
    }
  );

  const filteredCampaignDropdown = useMemo(() => {
    const raw = campaignFilter.trim().toLowerCase();
    if (!raw) {
      return campaignOptions.slice(0, 30);
    }

    const normalized = raw.replace(/\s+/g, " ");
    const idQuery = normalized.startsWith("#")
      ? normalized.slice(1).trim()
      : normalized;

    return campaignOptions
      .filter((c: any) => {
        const cidStr = String(c?.id ?? c?.ID ?? c?.campaign_id ?? "").trim();
        const titleStr = String(c?.title ?? c?.campaign_name ?? "")
          .trim()
          .toLowerCase()
          .replace(/\s+/g, " ");

        if (normalized.startsWith("#") && isDigitsOnly(idQuery)) {
          return cidStr.includes(idQuery);
        }

        return (
          (Boolean(idQuery) && cidStr.includes(idQuery)) ||
          titleStr.includes(normalized)
        );
      })
      .sort((a: any, b: any) => {
        const idA = String(a?.id ?? a?.ID ?? a?.campaign_id ?? "");
        const idB = String(b?.id ?? b?.ID ?? b?.campaign_id ?? "");
        const exactA = idA === idQuery ? 1 : 0;
        const exactB = idB === idQuery ? 1 : 0;
        if (exactA !== exactB) return exactB - exactA;
        return Number(idB || 0) - Number(idA || 0);
      })
      .slice(0, 30);
  }, [campaignOptions, campaignFilter]);

  // Resolve active API date bounds; wait until BOTH custom dates are picked before firing SWR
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

  useEffect(() => {
    const cleaned = normalizeSearchQuery(search);
    if (!cleaned) {
      setDebouncedSearch("");
      return;
    }
    const timer = setTimeout(() => setDebouncedSearch(cleaned), 250);
    return () => clearTimeout(timer);
  }, [search]);

  // Resolve campaign_id filter from either a selected campaign ID or a typed numeric ID
  const effectiveCampaignId = useMemo(() => {
    if (selectedCampaignId && isDigitsOnly(selectedCampaignId)) {
      return selectedCampaignId;
    }
    const cleaned = normalizeCampaignFilterInput(campaignFilter);
    return cleaned && isDigitsOnly(cleaned) ? cleaned : "";
  }, [selectedCampaignId, campaignFilter]);

  const effectiveCampaignTitleSearch = useMemo(() => {
    if (selectedCampaignId) return "";
    const cleaned = normalizeSearchQuery(campaignFilter);
    if (!cleaned) return "";
    if (isDigitsOnly(cleaned)) return "";
    return cleaned;
  }, [selectedCampaignId, campaignFilter]);

  const combinedSearchQuery = useMemo(() => {
    return [debouncedSearch, effectiveCampaignTitleSearch]
      .filter(Boolean)
      .join(" ")
      .trim();
  }, [debouncedSearch, effectiveCampaignTitleSearch]);

  useEffect(() => {
    setSelected([]);
  }, [
    status,
    combinedSearchQuery,
    effectiveCampaignId,
    queryDates.start,
    queryDates.end,
  ]);

  // 1. Primary SWR Fetcher (fetches table rows + batched D1 summary in 1 request)
  const swrKey = useMemo(
    () =>
      [
        "admin_donations",
        status,
        combinedSearchQuery,
        effectiveCampaignId,
        queryDates.start,
        queryDates.end,
        page,
      ] as const,
    [
      status,
      combinedSearchQuery,
      effectiveCampaignId,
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

      const data: any = await adminApi("donations/paginated?" + q.toString());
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
          effectiveCampaignId,
          combinedSearchQuery,
          queryDates.start,
          queryDates.end,
        ] as const)
        : null,
    [
      needsWpSummary,
      effectiveCampaignId,
      combinedSearchQuery,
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
              "donations/paginated?" + q.toString()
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

  const filteredRows: any[] = useMemo(() => {
    if (isD1Source) return rows;

    const startMs = queryDates.start
      ? new Date(queryDates.start + "T00:00:00").getTime()
      : null;
    const endMs = queryDates.end
      ? new Date(queryDates.end + "T23:59:59.999").getTime()
      : null;
    const wantedCid = effectiveCampaignId ? Number(effectiveCampaignId) : 0;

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
    effectiveCampaignId,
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
        "donation/" + String(id) + "/delete",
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
  const hasCampaignFilter = Boolean(
    selectedCampaignId || campaignFilter.trim()
  );

  return (
    <CardBox className="w-full !max-w-none">
      {/* Interactive Summary Cards */}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {SUMMARY_CARDS.map((item) => {
          const isActive = status === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={isActive}
              onClick={() => {
                setStatus((current) =>
                  current === item.key && item.key !== "all" ? "all" : item.key
                );
                setPage(1);
              }}
              className={`group flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-5 text-left shadow-sm transition-all ${
                isActive
                  ? item.activeCardClass
                  : "border-ld bg-white/60 hover:border-primary/40 hover:bg-lightgray/40 dark:bg-white/5 dark:hover:bg-white/[0.08]"
              }`}
            >
              <div className="min-w-0">
                <p className="text-sm text-darklink">{item.label}</p>

                <p className="mt-2 flex items-center gap-2 text-3xl font-semibold tabular-nums text-black dark:text-white">
                  {summaryLoading && summary[item.key] === null
                    ? "…"
                    : summary[item.key] === null
                      ? "—"
                      : summary[item.key]?.toLocaleString()}
                  {isValidating && !summaryLoading && (
                    <span className="ml-1 text-xs font-normal text-primary animate-pulse">
                      Updating...
                    </span>
                  )}
                </p>

                <p className="mt-2 text-xs text-darklink">
                  Number of donations
                </p>
              </div>

              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105 ${item.iconBoxClass}`}
              >
                <Icon icon={item.icon} className="text-2xl" />
              </span>
            </button>
          );
        })}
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
          <option value="cancelled">Cancelled</option>
          <option value="failed">Failed</option>
          <option value="declined">Declined</option>
          <option value="trash">Trash</option>
        </select>

        {/* Campaign Search with Click-to-Open Campaign Dropdown */}
        <div ref={campaignBoxRef} className="relative">
          <input
            value={campaignFilter}
            onFocus={() => setCampaignDropdownOpen(true)}
            onClick={() => setCampaignDropdownOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setCampaignDropdownOpen(false);
              }
            }}
            onChange={(e) => {
              setCampaignFilter(e.target.value);
              setSelectedCampaignId("");
              setCampaignDropdownOpen(true);
              setPage(1);
            }}
            placeholder="Search campaign name or #ID..."
            className="w-full rounded-md border border-ld bg-transparent py-2.5 pl-3 pr-8 outline-none focus:border-primary"
          />

          {campaignFilter ? (
            <button
              type="button"
              aria-label="Clear campaign filter"
              onClick={() => {
                setCampaignFilter("");
                setSelectedCampaignId("");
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
              onClick={() => setCampaignDropdownOpen((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-darklink hover:text-dark dark:hover:text-white"
            >
              <Icon
                icon={
                  campaignDropdownOpen
                    ? "solar:alt-arrow-up-linear"
                    : "solar:alt-arrow-down-linear"
                }
                className="text-sm"
              />
            </button>
          )}

          {campaignDropdownOpen && (
            <div className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-ld bg-white shadow-xl dark:bg-darkgray">
              <div className="flex items-center justify-between border-b border-ld px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-darklink">
                <span>
                  {campaignFilter.trim()
                    ? `Matching Campaigns (${filteredCampaignDropdown.length})`
                    : "Select Campaign"}
                </span>
                {selectedCampaignId && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCampaignId("");
                      setCampaignFilter("");
                      setPage(1);
                    }}
                    className="font-medium normal-case text-primary hover:underline"
                  >
                    All campaigns
                  </button>
                )}
              </div>

              <div className="max-h-72 overflow-y-auto p-1.5">
                {filteredCampaignDropdown.length === 0 ? (
                  <div className="px-3 py-6 text-center text-sm text-darklink">
                    No campaigns match &ldquo;{campaignFilter.trim()}&rdquo;.
                  </div>
                ) : (
                  filteredCampaignDropdown.map((c: any) => {
                    const cid = String(c?.id ?? c?.ID ?? c?.campaign_id ?? "");
                    const img = getCampaignOptionImage(c);
                    const cBadge = getCampaignDropdownBadge(c?.status);
                    const isPicked = selectedCampaignId === cid;

                    return (
                      <button
                        key={cid}
                        type="button"
                        onClick={() => {
                          setSelectedCampaignId(cid);
                          setCampaignFilter(
                            String(c?.title || c?.campaign_name || `Campaign #${cid}`)
                          );
                          setCampaignDropdownOpen(false);
                          setPage(1);
                        }}
                        className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          isPicked
                            ? "bg-primary/10 text-primary"
                            : "hover:bg-lightgray/70 dark:hover:bg-white/[0.06]"
                        }`}
                      >
                        {img ? (
                          <img
                            src={img}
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
                            {c?.title || c?.campaign_name || `Campaign #${cid}`}
                          </span>
                          <span className="mt-0.5 flex items-center gap-2 text-xs text-darklink">
                            <span className="font-medium tabular-nums">
                              #{cid}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${cBadge.className}`}
                            >
                              {cBadge.label}
                            </span>
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search ID, donor, email, currency (e.g. SLSH) or campaign..."
          className="rounded-md border border-ld bg-transparent px-3 py-2.5"
        />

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

      {(status !== "all" ||
        hasCampaignFilter ||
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

            {hasCampaignFilter && (
              <button
                type="button"
                onClick={() => {
                  setCampaignFilter("");
                  setSelectedCampaignId("");
                  setPage(1);
                }}
                className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
              >
                Campaign:{" "}
                {selectedCampaignId
                  ? `${campaignFilter.trim()} (#${selectedCampaignId})`
                  : campaignFilter.trim()}{" "}
                ×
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
                setCampaignFilter("");
                setSelectedCampaignId("");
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
              {visible.originalCurrency && (
                <TableHead>Original Currency</TableHead>
              )}
              {visible.originalDonationAmount && (
                <TableHead>Original Donation Amount</TableHead>
              )}
              {visible.originalTipAmount && (
                <TableHead>Original Tip Amount</TableHead>
              )}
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
                const statusBadge = getDonationStatusBadge(st);
                const statusPillClasses =
                  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap " +
                  statusBadge.className;
                const dType = donorType(r);
                const dTypeBadge = getDonorTypeBadge(dType);
                const currency = normalizeDisplayCurrency(
                  r?.currency_symbol || r?.currency,
                  USD_SIGN
                );
                const origCurrency = originalCurrencyOf(r);
                const detailPath = "/dashboard/donations/" + String(id);

                return (
                  <TableRow key={id}>
                    <TableCell>
                      <Checkbox
                        checked={selected.includes(id)}
                        onCheckedChange={() => toggle(id)}
                        aria-label={"Select donation " + String(id)}
                      />
                    </TableCell>

                    {visible.donationId && (
                      <TableCell className="font-medium">
                        {id ? "#" + String(id) : "—"}
                      </TableCell>
                    )}

                    {visible.amount && (
                      <TableCell>
                        <button
                          type="button"
                          onClick={() => router.push(detailPath)}
                          className="font-medium tabular-nums text-success hover:underline"
                        >
                          {formatPrimaryAmount(r?.amount, currency)}
                        </button>
                      </TableCell>
                    )}

                    {visible.campaign && (
                      <TableCell className="max-w-80">
                        <button
                          type="button"
                          onClick={() => router.push(detailPath)}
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
                          onClick={() => router.push(detailPath)}
                          className="flex items-center gap-2 text-left hover:text-primary"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lightprimary text-primary">
                            <Icon
                              icon="solar:user-rounded-line-duotone"
                              height={18}
                            />
                          </span>
                          <span className="whitespace-nowrap">
                            {adminDonorName(r)}
                          </span>
                        </button>
                      </TableCell>
                    )}

                    {visible.donorType && (
                      <TableCell>
                        <span
                          className={
                            "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium " +
                            dTypeBadge.className
                          }
                        >
                          <Icon
                            icon={dTypeBadge.icon}
                            className="shrink-0 text-sm"
                          />
                          {dType}
                        </span>
                      </TableCell>
                    )}

                    {visible.date && <TableCell>{fmtDate(dateOf(r))}</TableCell>}

                    {visible.status && (
                      <TableCell>
                        <span className={statusPillClasses}>
                          {statusBadge.label}
                        </span>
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

                    {visible.originalCurrency && (
                      <TableCell>
                        {origCurrency ? (
                          <span className="inline-flex items-center rounded-md border border-ld bg-lightgray/60 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide dark:bg-white/10">
                            {origCurrency}
                          </span>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                    )}

                    {visible.originalDonationAmount && (
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {formatOriginalMajorAmount(
                          r?.original_donation_amount,
                          origCurrency
                        )}
                      </TableCell>
                    )}

                    {visible.originalTipAmount && (
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {formatOriginalMajorAmount(
                          r?.original_tip_amount,
                          origCurrency
                        )}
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
                            onClick={() => router.push(detailPath)}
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