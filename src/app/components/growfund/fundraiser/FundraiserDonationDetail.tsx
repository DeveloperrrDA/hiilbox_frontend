"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import CardBox from "@/app/components/shared/CardBox";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { campaignImage as resolveCampaignMediaUrl } from "@/lib/dashboard/campaignMedia";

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
  "processing",
  "on-hold",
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

const PLACEHOLDER_NAMES = new Set([
  "",
  "anonymous",
  "guest",
  "guest donor",
  "unknown",
  "null",
  "undefined",
  "n/a",
  "na",
  "-",
  "—",
]);

const GATEWAY_LABELS: Record<string, string> = {
  zes_pay: "Waafi",
  waafi: "Waafi",
  waafipay: "WaafiPay",
  edahab_pay: "eDahab",
  edahab: "eDahab",
  premier_wallet_pay: "Premier Wallet",
  card_pay: "Credit / Debit Card",
  sifalo: "Credit / Debit Card (SifaloPay)",
  sifalo_pay: "Credit / Debit Card (SifaloPay)",
  shalo: "Credit / Debit Card",
  shalo_pay: "Credit / Debit Card",
  bacs: "Bank / Offline Transfer",
  cheque: "Check Payment",
  cod: "Cash / Offline",
  manual: "Manual / Offline",
  offline: "Offline Payment",
};

const CURRENCY_SYMBOL_MAP: Record<string, string> = {
  [USD_SIGN]: "USD",
  ["US" + USD_SIGN]: "USD",
  "€": "EUR",
  "£": "GBP",
  KSH: "KES",
  KSHS: "KES",
};

const SCIENTIFIC_REGEX = /[eE]/;
const THREE_ALPHA_REGEX = /^[A-Z]{3}$/;
const SHORT_CURRENCY_REGEX = /^[A-Z]{2,6}$/i;
const GATEWAY_SLUG_REGEX = /^[a-z0-9]+(?:[_-][a-z0-9]+)+$/i;
const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

interface FundraiserDonationsBundle {
  rows: Record<string, any>[];
  campaigns: Record<string, any>[] | null;
}

/* -------------------------------------------------------------------------- */
/*                     Parsing & Privacy-Safe Data Helpers                    */
/* -------------------------------------------------------------------------- */

function cleanText(val: unknown): string {
  if (val === null || val === undefined) return "";
  const trimmed = String(val).trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "null" || lower === "undefined") return "";
  return trimmed;
}

function parseJsonValue(value: unknown): any {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }
  return value;
}

function parseJsonObject(raw: unknown): Record<string, any> | null {
  const parsed = parseJsonValue(raw);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, any>)
    : null;
}

function firstNonEmpty(row: Record<string, any> | null | undefined, ...keys: string[]): any {
  if (!row) return undefined;
  for (const key of keys) {
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return val;
    }
  }
  return undefined;
}

function deepValue(input: any, keys: string[]): any {
  if (!input || typeof input !== "object") return undefined;
  for (const key of keys) {
    if (input[key] !== undefined && input[key] !== null && input[key] !== "") {
      return input[key];
    }
  }
  for (const val of Object.values(input)) {
    if (val && typeof val === "object") {
      const found = deepValue(val, keys);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function isTruthyFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    return lower === "1" || lower === "true" || lower === "yes";
  }
  return false;
}

function isAnonymousDonation(row: Record<string, any>): boolean {
  return isTruthyFlag(row?.is_anonymous ?? row?.anonymous);
}

function donationIdOf(row: Record<string, any>): number {
  const raw = firstNonEmpty(row, "id", "ID", "donation_id");
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function campaignIdOf(row: Record<string, any>): number {
  const camp = parseJsonObject(row?.campaign);
  const raw = camp?.id ?? firstNonEmpty(row, "campaign_id");
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function parseTimestampDate(raw: unknown): Date | null {
  const text = cleanText(raw);
  if (!text) return null;
  if (ISO_DATE_ONLY_REGEX.test(text)) {
    const d = new Date(text + "T00:00:00");
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const normalized =
    text.includes(" ") && !text.includes("T") ? text.replace(" ", "T") : text;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDateTime(raw: unknown): string {
  const d = parseTimestampDate(raw);
  if (!d) return "Date unavailable";
  const rawStr = cleanText(raw);
  if (ISO_DATE_ONLY_REGEX.test(rawStr)) {
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatShortDate(raw: unknown): string {
  const d = parseTimestampDate(raw);
  if (!d) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Resolves the supporter's public display name while strictly enforcing
 * HiilBox organizer privacy rules:
 * 1. Anonymous donations always display "Anonymous Supporter".
 * 2. Donor email addresses, phone numbers, and billing addresses are NEVER exposed.
 */
function resolvePublicSupporterName(row: Record<string, any>): string {
  if (isAnonymousDonation(row)) {
    return "Anonymous Supporter";
  }

  const donorObj = parseJsonObject(row?.donor);
  const userObj = parseJsonObject(row?.user);

  const isSafePublicName = (candidate: string): boolean => {
    if (!candidate || candidate.includes("@")) return false;
    return !PLACEHOLDER_NAMES.has(candidate.toLowerCase());
  };

  const dFirst = cleanText(donorObj?.first_name ?? userObj?.first_name);
  const dLast = cleanText(donorObj?.last_name ?? userObj?.last_name);
  const combinedObj = [dFirst, dLast].filter(isSafePublicName).join(" ").trim();
  if (combinedObj) return combinedObj;

  const rFirst = cleanText(row?.donor_first_name ?? row?.first_name);
  const rLast = cleanText(row?.donor_last_name ?? row?.last_name);
  const combinedRow = [rFirst, rLast].filter(isSafePublicName).join(" ").trim();
  if (combinedRow) return combinedRow;

  for (const candidate of [
    donorObj?.display_name,
    donorObj?.full_name,
    donorObj?.name,
    userObj?.display_name,
    userObj?.name,
    row?.donor_name,
    row?.full_name,
    row?.display_name,
    row?.name,
  ]) {
    const cleaned = cleanText(candidate);
    if (isSafePublicName(cleaned)) return cleaned;
  }

  return "Guest Supporter";
}

function resolveSupporterType(
  row: Record<string, any>
): "Anonymous" | "Registered" | "Guest" {
  if (isAnonymousDonation(row)) {
    return "Anonymous";
  }

  const donorObj = parseJsonObject(row?.donor);
  const userObj = parseJsonObject(row?.user);

  const explicitType = cleanText(
    row?.donor_type ?? row?.user_type ?? donorObj?.type ?? userObj?.type
  ).toLowerCase();

  if (explicitType) {
    if (explicitType === "anonymous") return "Anonymous";
    if (explicitType === "guest") return "Guest";
    return "Registered";
  }

  const registeredId = Number(
    row?.user_id ??
      row?.donor_id ??
      donorObj?.id ??
      donorObj?.user_id ??
      userObj?.id ??
      userObj?.user_id ??
      0
  );

  return Number.isFinite(registeredId) && registeredId > 0
    ? "Registered"
    : "Guest";
}

function initialsFromName(name: string, isAnon: boolean): string {
  if (isAnon) return "AN";
  const parts = name
    .split(/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return "GS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return ((parts[0][0] || "") + (parts[1][0] || "")).toUpperCase();
}

function prettifyGatewayToken(token: string): string {
  const lower = token.toLowerCase();
  if (GATEWAY_LABELS[lower]) return GATEWAY_LABELS[lower];
  if (GATEWAY_SLUG_REGEX.test(token)) {
    return token
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return token;
}

function extractPaymentMethodFromCandidate(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const parsed = parseJsonValue(raw);
  if (!parsed) return "";

  if (typeof parsed === "object" && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;

    for (const labelKey of ["label", "title", "method_title"]) {
      const text = cleanText(obj[labelKey]);
      if (text) return prettifyGatewayToken(text);
    }

    for (const codeKey of ["name", "id", "slug", "gateway", "method"]) {
      const code = cleanText(obj[codeKey]);
      if (code) return prettifyGatewayToken(code);
    }

    const fallbackType = cleanText(obj.type);
    if (fallbackType) return prettifyGatewayToken(fallbackType);

    return "";
  }

  const str = cleanText(parsed);
  return str ? prettifyGatewayToken(str) : "";
}

function resolvePaymentMethod(donation: Record<string, any>): string {
  const candidates = [
    donation?.payment_method,
    donation?.transaction?.payment_method,
    donation?.transaction?.gateway,
    donation?.payment?.method,
    donation?.payment?.payment_method,
    donation?.payment_engine,
    donation?.gateway,
    donation?.gateway_id,
  ];

  for (const candidate of candidates) {
    const resolved = extractPaymentMethodFromCandidate(candidate);
    if (resolved) return resolved;
  }

  if (isTruthyFlag(donation?.is_manual)) {
    return "Manual / Offline";
  }

  return "—";
}

function resolveEffectiveStatus(row: Record<string, any>): string {
  const raw = cleanText(
    firstNonEmpty(row, "status", "donation_status")
  ).toLowerCase();
  const pay = cleanText(
    firstNonEmpty(row, "payment_status", "order_status")
  ).toLowerCase();

  if (raw === "trash" || raw === "trashed" || pay === "trash" || pay === "trashed") {
    return "trashed";
  }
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

  if (raw) {
    if (COMPLETED_STATUS_SET.has(raw)) return "completed";
    if (NON_COMPLETED_PAYMENT_SET.has(raw)) return "pending";
  }

  if (pay) {
    if (NON_COMPLETED_PAYMENT_SET.has(pay)) return "pending";
    if (COMPLETED_STATUS_SET.has(pay)) return "completed";
  }

  return raw || pay || "pending";
}

function isCompletedDonationRow(row: Record<string, any>): boolean {
  if (!row || typeof row !== "object") return false;
  if (row?.is_trashed === true || row?.is_deleted === true) return false;
  return resolveEffectiveStatus(row) === "completed";
}

/**
 * Semantic status visuals powered exclusively by `hiilbox-color-tokens`
 * (`bg-badge-*`, `text-badge-*-text`, and `bg-dot-*`).
 */
function getStatusBadgeMeta(status: string): {
  label: string;
  icon: string;
  badgeClass: string;
  dotClass: string;
  settlementCaption: string;
} {
  if (status === "completed") {
    return {
      label: "Completed",
      icon: "solar:check-circle-outline",
      badgeClass: "border-success/25 bg-badge-success text-badge-success-text",
      dotClass: "bg-dot-success",
      settlementCaption: "Net amount credited to your campaign balance",
    };
  }
  if (status === "pending") {
    return {
      label: "Pending",
      icon: "solar:clock-circle-outline",
      badgeClass: "border-warning/25 bg-badge-warning text-badge-warning-text",
      dotClass: "bg-dot-warning",
      settlementCaption: "Expected net settlement once payment is confirmed",
    };
  }
  if (status === "failed") {
    return {
      label: "Failed",
      icon: "solar:close-circle-outline",
      badgeClass: "border-error/25 bg-badge-error text-badge-error-text",
      dotClass: "bg-dot-error",
      settlementCaption: "Not credited — payment attempt did not complete",
    };
  }
  if (status === "cancelled") {
    return {
      label: "Cancelled",
      icon: "solar:forbidden-circle-outline",
      badgeClass: "border-error/25 bg-badge-error text-badge-error-text",
      dotClass: "bg-dot-error",
      settlementCaption: "Not credited — donation was cancelled",
    };
  }
  if (status === "refunded") {
    return {
      label: "Refunded",
      icon: "solar:restart-line-duotone",
      badgeClass: "border-info/25 bg-badge-info text-badge-info-text",
      dotClass: "bg-dot-info",
      settlementCaption: "Reversed — donation was refunded to the supporter",
    };
  }

  const pretty = status
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return {
    label: pretty || "Unknown",
    icon: "solar:info-circle-outline",
    badgeClass: "border-border bg-badge-muted text-badge-muted-text",
    dotClass: "bg-badge-muted-text",
    settlementCaption: "Net settlement calculation for this donation record",
  };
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
      const nVal = Number(value);
      if (!Number.isFinite(nVal) || nVal === 0) return 0;
      const abs = Math.abs(nVal);
      const plain = String(abs);
      str = SCIENTIFIC_REGEX.test(plain) ? abs.toFixed(12) : plain;
    }
  } else {
    const nVal = Number(value);
    if (!Number.isFinite(nVal) || nVal === 0) return 0;
    const abs = Math.abs(nVal);
    const plain = String(abs);
    str = SCIENTIFIC_REGEX.test(plain) ? abs.toFixed(12) : plain;
  }

  const parts = str.split(".");
  const wholePart = parts[0] || "0";
  const rawFrac = parts[1] || "";
  const scaledFrac = rawFrac.slice(0, decimals).padEnd(decimals, "0");
  return (Number(wholePart) || 0) * Math.pow(10, decimals) + (Number(scaledFrac) || 0);
}

function dollarsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 5);
}

function centsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 3);
}

function micro5ToNumber(micro5: number): number {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return Number(String(whole) + "." + frac);
}

function normalizeCurrencyCode(rawCurrency: unknown, fallback = "USD"): string {
  const cleaned = cleanText(rawCurrency).toUpperCase();
  if (!cleaned) return fallback;
  const mapped = CURRENCY_SYMBOL_MAP[cleaned] ?? cleaned;
  if (mapped === "SOS" || mapped === "SLSH") return "SLSH";
  return THREE_ALPHA_REGEX.test(mapped) ? mapped : fallback;
}

function normalizeDisplayCurrency(rawCurrency: unknown, fallback = ""): string {
  const cleaned = cleanText(rawCurrency);
  if (!cleaned) return fallback;
  const upper = cleaned.toUpperCase();
  if (upper === "SOS" || upper === "SLSH") return "SLSH";
  return CURRENCY_SYMBOL_MAP[upper] ?? upper;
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
  if (THREE_ALPHA_REGEX.test(upper)) {
    try {
      const parts = new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: upper,
      }).formatToParts(0);
      const sym = parts.find((p) => p.type === "currency")?.value;
      if (sym) {
        if (sym.toUpperCase() === "SOS") return "SLSH ";
        return THREE_ALPHA_REGEX.test(sym.toUpperCase()) ? sym + " " : sym;
      }
    } catch {
      return upper + " ";
    }
  }
  return SHORT_CURRENCY_REGEX.test(trimmed) ? upper + " " : trimmed;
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

function formatGoalMoney(amount: number, currencyCode = "USD"): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currencyCode === "SLSH") {
    return (
      "SLSH " +
      safe.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currencyCode,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return (
      getCurrencyPrefix(currencyCode) +
      safe.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }
}

function formatOriginalMajorAmount(
  rawAmount: unknown,
  rawOriginalCurrency?: unknown
): string {
  const cleaned = cleanText(rawAmount);
  if (!cleaned) return "—";

  const parsed = Number(cleaned.replace(/,/g, ""));
  if (!Number.isFinite(parsed)) return cleaned;

  const code = normalizeDisplayCurrency(rawOriginalCurrency, "");
  const prefix = code ? getCurrencyPrefix(code) : "";
  const formatted = parsed.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 5,
  });

  return prefix + formatted;
}

function grossAmountMicro5(row: Record<string, any>): number {
  if (
    typeof row?.gross_amount_exact === "string" &&
    row.gross_amount_exact.trim() !== ""
  ) {
    return dollarsToMicro5(row.gross_amount_exact);
  }
  if (
    typeof row?.amount_exact === "string" &&
    row.amount_exact.trim() !== ""
  ) {
    return dollarsToMicro5(row.amount_exact);
  }
  return dollarsToMicro5(
    row?.amount ?? row?.donation_amount ?? row?.gross_amount ?? row?.total ?? 0
  );
}

function netAmountMicro5(row: Record<string, any>): number {
  if (
    typeof row?.net_amount_exact === "string" &&
    row.net_amount_exact.trim() !== ""
  ) {
    return dollarsToMicro5(row.net_amount_exact);
  }

  const hasFeeColumns =
    (row?.gateway_fee !== undefined && row?.gateway_fee !== null) ||
    (row?.platform_fee !== undefined && row?.platform_fee !== null);

  if (hasFeeColumns) {
    const gross = grossAmountMicro5(row);
    const gateway = centsToMicro5(row?.gateway_fee);
    const platform = centsToMicro5(row?.platform_fee);
    return Math.max(0, gross - (gateway + platform));
  }

  if (row?.net_amount !== undefined && row?.net_amount !== null) {
    return dollarsToMicro5(row.net_amount);
  }

  return grossAmountMicro5(row);
}

function resolveSafeImage(
  campaignObj: Record<string, any>,
  donationRow: Record<string, any>
): string {
  const source =
    Object.keys(campaignObj).length > 0 ? campaignObj : donationRow;
  const viaHelper = resolveCampaignMediaUrl(source);
  if (viaHelper) return String(viaHelper);

  for (const candidate of [
    campaignObj?.images,
    campaignObj?.image,
    parseJsonObject(donationRow?.campaign)?.images,
  ]) {
    const parsed = parseJsonValue(candidate);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const first = parsed[0];
      if (typeof first === "string" && first.trim()) return first.trim();
      const nested =
        first?.sizes?.thumbnail?.url || first?.url || first?.src || "";
      if (nested) return String(nested);
    }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const nested =
        parsed?.sizes?.thumbnail?.url || parsed?.url || parsed?.src || "";
      if (nested) return String(nested);
    }
    if (typeof parsed === "string" && parsed.startsWith("http")) {
      return parsed;
    }
  }

  return "";
}

function activityTitle(activity: any): string {
  const raw = deepValue(activity, [
    "title",
    "activity_title",
    "action",
    "event",
    "activity_type",
    "type",
  ]);
  if (!raw) return "Donation update";
  const text = String(raw).replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function activityDescription(activity: any): string {
  const raw = deepValue(activity, [
    "description",
    "message",
    "content",
    "activity",
  ]);
  return raw ? String(raw).trim() : "";
}

function activityTimestamp(activity: any): unknown {
  return deepValue(activity, [
    "created_at",
    "date_created",
    "created",
    "date",
    "timestamp",
  ]);
}

/* -------------------------------------------------------------------------- */
/*       Data Fetchers (Same Routes & SWR Cache Key as FundraiserDonations)   */
/* -------------------------------------------------------------------------- */

async function fetchFundraiserDonationsAll(): Promise<FundraiserDonationsBundle> {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("access_token") || ""
      : "";
  if (!token) {
    throw new Error("Please sign in to view your campaign donations.");
  }

  const res = await fetch("/api/dashboard/fundraiser-donations", {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.message || "Unable to load donation details.");
  }

  return {
    rows: (Array.isArray(json?.data) ? json.data : []) as Record<string, any>[],
    campaigns: Array.isArray(json?.campaigns)
      ? (json.campaigns as Record<string, any>[])
      : null,
  };
}

async function fetchOwnedCampaignsFallback(): Promise<Record<string, any>[]> {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("access_token") || ""
      : "";
  if (!token) return [];

  const res = await fetch("/api/dashboard/campaigns", {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
  });
  const json: any = await res.json().catch(() => null);
  return res.ok && Array.isArray(json?.data) ? json.data : [];
}

export interface FundraiserDonationDetailProps {
  donationId: number;
}

export default function FundraiserDonationDetail({
  donationId,
}: FundraiserDonationDetailProps) {
  const router = useRouter();
  const validId = Number.isFinite(donationId) && donationId > 0;

  // Shares the exact SWR cache key & payload shape used by FundraiserDonations
  // ("All Campaigns" + "All time") for 0ms instant navigation when clicking a row.
  const {
    data: bundle,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR<FundraiserDonationsBundle>(
    validId ? (["fundraiser_donations", "", "", ""] as const) : null,
    fetchFundraiserDonationsAll,
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const matchedDonation = useMemo<Record<string, any> | null>(() => {
    if (!validId || !bundle?.rows) return null;
    return (
      bundle.rows.find((row) => donationIdOf(row) === donationId) ?? null
    );
  }, [validId, bundle?.rows, donationId]);

  const targetCampaignId = matchedDonation
    ? campaignIdOf(matchedDonation)
    : 0;

  // Only call `/api/dashboard/campaigns` if `/api/dashboard/fundraiser-donations`
  // did not bundle `campaigns` in its response (mirrors FundraiserDonations.tsx).
  const shouldFetchFallbackCampaigns = Boolean(
    validId &&
      bundle &&
      bundle.campaigns === null &&
      targetCampaignId > 0
  );

  const { data: fallbackCampaigns } = useSWR<Record<string, any>[]>(
    shouldFetchFallbackCampaigns ? (["fundraiser_campaigns_list"] as const) : null,
    fetchOwnedCampaignsFallback,
    {
      revalidateOnFocus: false,
      dedupingInterval: 60000,
    }
  );

  const campaignList = bundle?.campaigns ?? fallbackCampaigns ?? [];

  const resolvedCampaign = useMemo<Record<string, any>>(() => {
    const embedded = parseJsonObject(matchedDonation?.campaign) ?? {};
    if (targetCampaignId <= 0) return embedded;

    const fromList =
      campaignList.find((c) => Number(c?.id ?? 0) === targetCampaignId) ?? {};

    return {
      ...embedded,
      ...fromList,
    };
  }, [matchedDonation, campaignList, targetCampaignId]);

  // Compute exact lifetime net raised & completed count for this campaign from owned rows
  const campaignLedgerStats = useMemo(() => {
    if (targetCampaignId <= 0 || !bundle?.rows) {
      return { hasRows: false, netMicro5: 0, completedCount: 0 };
    }
    let netMicro5 = 0;
    let completedCount = 0;
    for (let i = 0; i < bundle.rows.length; i += 1) {
      const r = bundle.rows[i];
      if (campaignIdOf(r) === targetCampaignId && isCompletedDonationRow(r)) {
        netMicro5 += netAmountMicro5(r);
        completedCount += 1;
      }
    }
    return { hasRows: true, netMicro5, completedCount };
  }, [bundle?.rows, targetCampaignId]);

  const errorText = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load donation details."
    : "";

  /* ----------------------- Invalid ID / Loading States ---------------------- */

  if (!validId) {
    return (
      <CardBox className="rounded-2xl border border-border bg-card p-8 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
        <div className="mx-auto max-w-md text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-badge-error text-badge-error-text">
            <Icon icon="solar:danger-circle-line-duotone" height={24} />
          </span>
          <h2 className="mt-4 text-lg font-bold text-heading">
            Invalid donation link
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            The donation identifier in this URL is missing or invalid. Return to
            your donations list to select a valid record.
          </p>
          <div className="mt-6 flex justify-center">
            <Button
              type="button"
              onClick={() => router.push("/dashboard/donations")}
              className="rounded-full bg-primary px-6 text-white hover:bg-primary-hover"
            >
              Back to Donations
            </Button>
          </div>
        </div>
      </CardBox>
    );
  }

  if (isLoading && !bundle) {
    return (
      <div className="space-y-5 text-foreground">
        <CardBox className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
          <div className="flex items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lightprimary text-primary">
              <Icon
                icon="solar:refresh-line-duotone"
                className="animate-spin"
                height={20}
              />
            </span>
            <div>
              <h2 className="text-base font-bold text-heading">
                Loading Donation #{donationId}
              </h2>
              <p className="text-xs text-muted-foreground">
                Fetching settlement details from your campaigns…
              </p>
            </div>
          </div>
        </CardBox>
      </div>
    );
  }

  if (!matchedDonation) {
    return (
      <div className="space-y-5 text-foreground">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => router.push("/dashboard/donations")}
            className="h-9 rounded-full border-border bg-card px-4 text-foreground hover:bg-surface-subtle dark:hover:bg-dark/60"
          >
            <Icon icon="solar:arrow-left-linear" className="mr-1.5" />
            Back to Donations
          </Button>
        </div>

        {errorText ? (
          <div className="rounded-xl border border-error/30 bg-badge-error px-4 py-3 text-sm font-medium text-badge-error-text">
            {errorText}
          </div>
        ) : null}

        <CardBox className="rounded-2xl border border-border bg-card p-8 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] sm:p-10">
          <div className="mx-auto max-w-md text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-badge-warning text-badge-warning-text">
              <Icon icon="solar:shield-warning-line-duotone" height={26} />
            </span>
            <h2 className="mt-4 text-lg font-bold text-heading sm:text-xl">
              Donation #{donationId} is not in your campaigns
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              This donation record either does not exist or belongs to a
              campaign managed by another organizer. If a supporter just
              completed payment, refresh to check for new settlements.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={isValidating}
                onClick={() => void mutate()}
                className="h-10 rounded-full border-border bg-card px-5 text-foreground hover:bg-surface-subtle dark:hover:bg-dark/60"
              >
                <Icon
                  icon="solar:refresh-line-duotone"
                  className={isValidating ? "mr-1.5 animate-spin" : "mr-1.5"}
                  height={17}
                />
                Refresh
              </Button>
              <Button
                type="button"
                onClick={() => router.push("/dashboard/donations")}
                className="h-10 rounded-full bg-primary px-6 font-semibold text-white hover:bg-primary-hover"
              >
                View Your Donations
              </Button>
            </div>
          </div>
        </CardBox>
      </div>
    );
  }

  /* ----------------------- Resolved Donation Details ------------------------ */

  const status = resolveEffectiveStatus(matchedDonation);
  const statusMeta = getStatusBadgeMeta(status);

  const currency = normalizeCurrencyCode(
    matchedDonation?.currency_code ??
      matchedDonation?.currency ??
      resolvedCampaign?.currency ??
      resolvedCampaign?.currency_code ??
      "USD",
    "USD"
  );

  const createdAt = firstNonEmpty(
    matchedDonation,
    "created_at",
    "date_created",
    "created_date",
    "date",
    "created"
  );
  const paidAt = firstNonEmpty(matchedDonation, "paid_at", "completed_at");

  const grossMicro5 = grossAmountMicro5(matchedDonation);
  const gatewayFeeMicro5 = centsToMicro5(matchedDonation?.gateway_fee);
  const platformFeeMicro5 = centsToMicro5(matchedDonation?.platform_fee);
  const totalFeesMicro5 = gatewayFeeMicro5 + platformFeeMicro5;
  const netMicro5 = netAmountMicro5(matchedDonation);

  const paymentMethod = resolvePaymentMethod(matchedDonation);
  const transactionRef =
    cleanText(matchedDonation?.transaction_id) ||
    cleanText(matchedDonation?.payment_reference) ||
    cleanText(matchedDonation?.uid);

  const rawOriginalCurrency =
    cleanText(matchedDonation?.original_currency) ||
    cleanText(matchedDonation?.original_payment_currency) ||
    cleanText(matchedDonation?.order_currency) ||
    cleanText(matchedDonation?.payment_currency);

  const originalCurrencyDisplay = normalizeDisplayCurrency(
    rawOriginalCurrency,
    ""
  );
  const originalDonationDisplay = formatOriginalMajorAmount(
    matchedDonation?.original_donation_amount,
    rawOriginalCurrency
  );
  const showOriginalCurrencyBlock = Boolean(
    originalCurrencyDisplay || originalDonationDisplay !== "—"
  );

  // Supporter Card (Privacy-Safe)
  const isAnon = isAnonymousDonation(matchedDonation);
  const supporterName = resolvePublicSupporterName(matchedDonation);
  const supporterType = resolveSupporterType(matchedDonation);
  const supporterInitials = initialsFromName(supporterName, isAnon);

  const supporterMessage = cleanText(
    firstNonEmpty(
      matchedDonation,
      "message",
      "donor_message",
      "comment",
      "tribute_message",
      "dedication",
      "notes",
      "note"
    )
  );

  // Campaign Attribution Card
  const campaignTitle =
    cleanText(
      resolvedCampaign?.title ??
        matchedDonation?.campaign_title ??
        matchedDonation?.campaign_name
    ) ||
    (targetCampaignId > 0
      ? "Campaign #" + String(targetCampaignId)
      : "Campaign");

  const campaignThumb = resolveSafeImage(resolvedCampaign, matchedDonation);
  const campaignStartDate = firstNonEmpty(
    resolvedCampaign,
    "start_date",
    "created_at",
    "date_created"
  );

  const campaignGoal = Number(
    resolvedCampaign?.goal_amount ??
      resolvedCampaign?.goal ??
      resolvedCampaign?.target_amount ??
      matchedDonation?.campaign_goal ??
      0
  );
  const hasCampaignGoal =
    Number.isFinite(campaignGoal) &&
    campaignGoal > 0 &&
    (resolvedCampaign?.has_goal === undefined ||
      resolvedCampaign?.has_goal === null ||
      isTruthyFlag(resolvedCampaign.has_goal));

  const fallbackCampaignNetMicro5 = dollarsToMicro5(
    resolvedCampaign?.net_raised_exact ??
      resolvedCampaign?.net_raised ??
      resolvedCampaign?.fund_raised ??
      resolvedCampaign?.raised_amount ??
      0
  );

  const campaignNetRaisedMicro5 =
    campaignLedgerStats.hasRows && campaignLedgerStats.netMicro5 > 0
      ? campaignLedgerStats.netMicro5
      : fallbackCampaignNetMicro5;

  const campaignNetRaisedDollars = micro5ToNumber(campaignNetRaisedMicro5);
  const campaignProgressPct =
    hasCampaignGoal && campaignGoal > 0
      ? Math.min(100, (campaignNetRaisedDollars / campaignGoal) * 100)
      : 0;

  // Timeline / Activity Log
  const rawActivities = parseJsonValue(matchedDonation?.activities);
  const embeddedActivities = Array.isArray(rawActivities) ? rawActivities : [];

  const timelineItems = (() => {
    if (embeddedActivities.length > 0) {
      return embeddedActivities.map((act, idx) => ({
        id: String(act?.id ?? act?.activity_id ?? idx),
        title: activityTitle(act),
        description: activityDescription(act),
        timestamp: activityTimestamp(act),
        dotClass: idx === 0 ? statusMeta.dotClass : "bg-badge-muted-text",
      }));
    }

    const synthetic: Array<{
      id: string;
      title: string;
      description: string;
      timestamp: unknown;
      dotClass: string;
    }> = [
      {
        id: "created",
        title: "Donation initiated",
        description:
          paymentMethod !== "—"
            ? "Checkout started via " + paymentMethod + "."
            : "Donation record created on your campaign.",
        timestamp: createdAt,
        dotClass:
          status === "completed" ? "bg-badge-muted-text" : statusMeta.dotClass,
      },
    ];

    if (status === "completed") {
      synthetic.unshift({
        id: "settled",
        title: "Payment completed & credited",
        description:
          formatMicro5(netMicro5, currency) +
          " net credited to " +
          campaignTitle +
          ".",
        timestamp: paidAt ?? createdAt,
        dotClass: "bg-dot-success",
      });
    } else if (status === "refunded") {
      synthetic.unshift({
        id: "refunded",
        title: "Donation refunded",
        description: "Payment was reversed back to the supporter.",
        timestamp: paidAt ?? createdAt,
        dotClass: "bg-dot-info",
      });
    } else if (status === "failed" || status === "cancelled") {
      synthetic.unshift({
        id: "not-completed",
        title:
          status === "cancelled" ? "Donation cancelled" : "Payment failed",
        description: "No funds were deducted or added to your campaign wallet.",
        timestamp: paidAt ?? createdAt,
        dotClass: "bg-dot-error",
      });
    }

    return synthetic;
  })();

  return (
    <div className="space-y-6 pb-8 text-foreground">
      {/* Top Action & Context Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => router.push("/dashboard/donations")}
            aria-label="Back to donations"
            className="mt-0.5 h-9 w-9 shrink-0 rounded-full border-border bg-card p-0 text-foreground shadow-[0_1px_2px_var(--color-shadow-light)] hover:bg-surface-subtle dark:hover:bg-dark/60"
          >
            <Icon icon="solar:arrow-left-linear" height={18} />
          </Button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-heading tabular-nums sm:text-2xl">
                Donation #{donationId}
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusMeta.dotClass}`}
                />
                {statusMeta.label}
              </span>
              {isValidating ? (
                <span className="text-xs font-medium text-primary animate-pulse">
                  Syncing…
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
              Recorded {formatDateTime(createdAt)}
              {paymentMethod !== "—" ? ` · ${paymentMethod}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={isValidating}
            onClick={() => void mutate()}
            className="h-9 rounded-full border-border bg-card px-4 text-xs font-semibold text-foreground shadow-[0_1px_2px_var(--color-shadow-light)] hover:bg-surface-subtle sm:text-sm dark:hover:bg-dark/60"
          >
            <Icon
              icon="solar:refresh-line-duotone"
              className={isValidating ? "mr-1.5 animate-spin" : "mr-1.5"}
              height={16}
            />
            Refresh
          </Button>

          {targetCampaignId > 0 ? (
            <Button
              asChild
              className="h-9 rounded-full bg-primary px-4 text-xs font-semibold text-white shadow-[0_2px_8px_var(--color-shadow-light)] hover:bg-primary-hover sm:text-sm"
            >
              <Link href={`/dashboard/campaigns/${targetCampaignId}/overview`}>
                <Icon
                  icon="solar:chart-square-line-duotone"
                  className="mr-1.5"
                  height={16}
                />
                Campaign Overview
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {errorText ? (
        <div className="rounded-xl border border-error/30 bg-badge-error px-4 py-3 text-sm font-medium text-badge-error-text">
          {errorText}
        </div>
      ) : null}

      {/* Main 2-Column Layout */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        {/* Left Column: Focal Settlement Breakdown + Campaign Attribution */}
        <div className="space-y-6">
          {/* Primary Focal Card: Settlement Breakdown */}
          <CardBox className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
              <div>
                <p className="text-xs font-semibold text-muted-foreground">
                  Settlement breakdown
                </p>
                <p className="mt-1.5 text-3xl font-bold tracking-tight text-heading tabular-nums sm:text-4xl">
                  {formatMicro5(netMicro5, currency)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                  {statusMeta.settlementCaption}
                </p>
              </div>

              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-badge-primary text-badge-primary-text">
                <Icon icon="solar:wallet-money-line-duotone" height={24} />
              </span>
            </div>

            {/* Itemized Fee & Net Ledger */}
            <div className="mt-5 overflow-hidden rounded-xl border border-border">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3 text-sm">
                <span className="text-muted-foreground">
                  Gross donation amount
                </span>
                <strong className="font-semibold text-heading tabular-nums">
                  {formatMicro5(grossMicro5, currency)}
                </strong>
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3 text-sm">
                <span className="text-muted-foreground">
                  Payment gateway fee
                </span>
                <span className="font-medium text-foreground tabular-nums">
                  {gatewayFeeMicro5 > 0
                    ? "-" + formatMicro5(gatewayFeeMicro5, currency)
                    : formatMicro5(0, currency)}
                </span>
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3 text-sm">
                <span className="text-muted-foreground">
                  HiilBox platform fee
                </span>
                <span className="font-medium text-foreground tabular-nums">
                  {platformFeeMicro5 > 0
                    ? "-" + formatMicro5(platformFeeMicro5, currency)
                    : formatMicro5(0, currency)}
                </span>
              </div>

              {totalFeesMicro5 > 0 ? (
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border bg-surface-subtle/60 px-4 py-2.5 text-xs dark:bg-dark/35">
                  <span className="text-muted-foreground">
                    Total processing &amp; platform deductions
                  </span>
                  <span className="font-medium text-muted-foreground tabular-nums">
                    -{formatMicro5(totalFeesMicro5, currency)}
                  </span>
                </div>
              ) : null}

              <div className="flex flex-wrap items-baseline justify-between gap-2 bg-surface-subtle px-4 py-3.5 dark:bg-dark/60">
                <strong className="text-sm font-bold text-heading">
                  Net settlement amount
                </strong>
                <strong
                  className={`text-base font-bold tabular-nums ${
                    status === "completed" ? "text-link" : "text-heading"
                  }`}
                >
                  {formatMicro5(netMicro5, currency)}
                </strong>
              </div>
            </div>
          </CardBox>

          {/* Campaign Attribution Card */}
          <CardBox className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] sm:p-7">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-heading sm:text-lg">
                Campaign attribution
              </h2>
              {targetCampaignId > 0 ? (
                <span className="rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums dark:bg-dark/50">
                  ID #{targetCampaignId}
                </span>
              ) : null}
            </div>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              {campaignThumb ? (
                <img
                  src={campaignThumb}
                  alt=""
                  className="h-24 w-full shrink-0 rounded-xl border border-border object-cover sm:h-24 sm:w-28"
                />
              ) : (
                <div className="flex h-24 w-full shrink-0 items-center justify-center rounded-xl border border-border bg-surface-subtle text-muted-foreground sm:h-24 sm:w-28 dark:bg-dark/60">
                  <Icon
                    icon="solar:gallery-wide-line-duotone"
                    className="text-3xl"
                  />
                </div>
              )}

              <div className="min-w-0 flex-1">
                {targetCampaignId > 0 ? (
                  <Link
                    href={`/dashboard/campaigns/${targetCampaignId}/overview`}
                    className="text-base font-bold text-heading transition-colors hover:text-link sm:text-lg"
                  >
                    {campaignTitle}
                  </Link>
                ) : (
                  <h3 className="text-base font-bold text-heading sm:text-lg">
                    {campaignTitle}
                  </h3>
                )}

                <p className="mt-1 text-xs text-muted-foreground">
                  {campaignStartDate
                    ? "Started " + formatShortDate(campaignStartDate)
                    : "Your fundraiser campaign"}
                  {campaignLedgerStats.completedCount > 0
                    ? ` · ${campaignLedgerStats.completedCount.toLocaleString()} completed donation${
                        campaignLedgerStats.completedCount === 1 ? "" : "s"
                      }`
                    : ""}
                </p>

                {hasCampaignGoal ? (
                  <div className="mt-3.5">
                    <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-foreground tabular-nums">
                        {formatMicro5(campaignNetRaisedMicro5, currency)}{" "}
                        <span className="font-normal text-muted-foreground">
                          net raised
                        </span>
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        of {formatGoalMoney(campaignGoal, currency)} (
                        {campaignProgressPct.toFixed(1)}%)
                      </span>
                    </div>
                    <Progress
                      value={campaignProgressPct}
                      variant={
                        campaignProgressPct >= 100 ? "success" : "primary"
                      }
                      className="h-2 bg-surface-subtle dark:bg-dark/60"
                    />
                  </div>
                ) : (
                  <p className="mt-3 text-sm font-semibold text-foreground tabular-nums">
                    {formatMicro5(campaignNetRaisedMicro5, currency)}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      total net raised (open goal)
                    </span>
                  </p>
                )}
              </div>
            </div>
          </CardBox>

          {/* Supporter Message Card (Shown when donor left a note/message) */}
          {supporterMessage ? (
            <CardBox className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] sm:p-7">
              <div className="mb-3 flex items-center gap-2">
                <Icon
                  icon="solar:chat-round-line-duotone"
                  className="text-primary"
                  height={20}
                />
                <h2 className="text-base font-bold text-heading">
                  Supporter message
                </h2>
              </div>
              <p className="max-w-[70ch] whitespace-pre-wrap rounded-xl border border-border bg-surface-subtle px-4 py-3.5 text-sm leading-relaxed text-foreground dark:bg-dark/50">
                {supporterMessage}
              </p>
            </CardBox>
          ) : null}
        </div>

        {/* Right Column: Supporter Card + Checkout & Currency Metadata */}
        <div className="space-y-6">
          {/* Supporter Card (Strict Donor Privacy Compliance) */}
          <CardBox className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-heading">Supporter</h2>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  isAnon
                    ? "border-warning/25 bg-badge-warning text-badge-warning-text"
                    : supporterType === "Registered"
                      ? "border-primary/20 bg-badge-primary text-badge-primary-text"
                      : "border-border bg-badge-muted text-badge-muted-text"
                }`}
              >
                {supporterType}
              </span>
            </div>

            <div className="flex items-center gap-3.5">
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                  isAnon
                    ? "bg-surface-subtle text-muted-foreground border border-border dark:bg-dark/60"
                    : "bg-lightprimary text-primary"
                }`}
              >
                {isAnon ? (
                  <Icon icon="solar:incognito-line-duotone" height={22} />
                ) : (
                  supporterInitials
                )}
              </div>

              <div className="min-w-0">
                <p className="truncate text-base font-bold text-heading">
                  {supporterName}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {isAnon
                    ? "Name hidden at checkout"
                    : supporterType === "Registered"
                      ? "Registered HiilBox account"
                      : "Guest checkout supporter"}
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-xl border border-border bg-surface-subtle px-3.5 py-3 text-xs leading-relaxed text-muted-foreground dark:bg-dark/50">
              <div className="flex items-start gap-2">
                <Icon
                  icon="solar:shield-check-line-duotone"
                  className="mt-0.5 shrink-0 text-primary"
                  height={16}
                />
                <span>
                  {isAnon
                    ? "This supporter chose to donate anonymously. Their identity and contact details are kept private."
                    : "For supporter privacy, personal email addresses, phone numbers, and payment credentials are not shared with campaign organizers."}
                </span>
              </div>
            </div>
          </CardBox>

          {/* Checkout & Original Currency Details */}
          <CardBox className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
            <h2 className="mb-4 text-base font-bold text-heading">
              Checkout &amp; currency
            </h2>

            <div className="overflow-hidden rounded-xl border border-border text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
                <span className="text-muted-foreground">Payment method</span>
                <span className="font-semibold text-foreground">
                  {paymentMethod}
                </span>
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
                <span className="text-muted-foreground">Reference</span>
                <span className="max-w-[200px] break-all text-right font-mono text-xs font-medium text-foreground tabular-nums">
                  {transactionRef || `#${donationId}`}
                </span>
              </div>

              <div
                className={`flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 ${
                  showOriginalCurrencyBlock ? "border-b border-border" : ""
                }`}
              >
                <span className="text-muted-foreground">
                  Settlement currency
                </span>
                <span className="font-semibold text-foreground">
                  {currency}
                </span>
              </div>

              {showOriginalCurrencyBlock ? (
                <>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border bg-surface-subtle/50 px-4 py-3 dark:bg-dark/30">
                    <span className="text-muted-foreground">
                      Checkout currency
                    </span>
                    <span className="font-semibold text-foreground">
                      {originalCurrencyDisplay || currency}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-baseline justify-between gap-2 bg-surface-subtle/50 px-4 py-3 dark:bg-dark/30">
                    <span className="text-muted-foreground">
                      Original donation
                    </span>
                    <strong className="font-semibold text-heading tabular-nums">
                      {originalDonationDisplay !== "—"
                        ? originalDonationDisplay
                        : formatMicro5(grossMicro5, currency)}
                    </strong>
                  </div>
                </>
              ) : null}
            </div>
          </CardBox>
        </div>
      </div>

      {/* Bottom Activity Log */}
      <CardBox className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] sm:p-7">
        <h2 className="mb-4 text-base font-bold text-heading sm:text-lg">
          Activity log
        </h2>

        <div className="relative ml-3 border-l border-border pl-6">
          {timelineItems.map((item) => (
            <div key={item.id} className="relative pb-6 last:pb-1">
              <span className="absolute -left-[31px] top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-card bg-card">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${item.dotClass}`}
                />
              </span>

              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-heading">
                  {item.title}
                </p>
                {item.timestamp ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatDateTime(item.timestamp)}
                  </span>
                ) : null}
              </div>

              {item.description ? (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  {item.description}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </CardBox>
    </div>
  );
}