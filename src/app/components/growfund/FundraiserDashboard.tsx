"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import CardBox from "@/app/components/shared/CardBox";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import SimpleBar from "simplebar-react";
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
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { savedDashboardUser } from "@/lib/dashboard/roles";

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

const USD_SIGN = String.fromCharCode(36);

type Campaign = Record<string, any>;

interface EnrichedCampaign extends Record<string, any> {
  id?: number | string;
  title?: string;
  __lifetimeNetMicro5: number;
  __lifetimeNetDollars: number;
  __lifetimeCount: number;
  __lifetimeDonors: number;
  __periodNetMicro5: number;
  __periodCount: number;
  __periodDonors: number;
  __effectiveStatus: string;
}

type User = {
  id?: number;
  ID?: number;
  user_id?: number;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  username?: string;
  email?: string;
};

interface ChartBucket {
  label: string;
  startMs: number;
  endMs: number;
}

interface FundraiserOverviewPayload {
  campaigns: Campaign[];
  donations: any[];
}

const COMPLETED_STATUS_SET = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_STATUS_SET = new Set([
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

const PLACEHOLDER_EMAIL_VALUES = new Set([
  "null",
  "undefined",
  "none",
  "n/a",
  "na",
  "-",
  "—",
  "anonymous",
  "guest",
]);

const PLACEHOLDER_EMAIL_LOCAL_PARTS = new Set([
  "guest",
  "anonymous",
  "noemail",
  "no-email",
  "noreply",
  "no-reply",
]);

const STATUS_DONUT_COLORS: Record<string, string> = {
  published: "#01A14B",
  active: "#01A14B",
  launched: "#2563eb",
  funded: "#13deb9",
  completed: "#0d9488",
  ended: "#dc2626",
  paused: "#f5b225",
  pending: "#d97706",
  draft: "#64748b",
  hidden: "#94a3b8",
  declined: "#ef4444",
  cancelled: "#e11d48",
};

const datePresets = [
  "Today",
  "Yesterday",
  "Last 7 days",
  "Last 30 days",
  "Last 90 days",
  "This month",
  "Last month",
  "This year",
  "Last year",
  "All time",
];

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

function micro5ToNumber(micro5: number): number {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return Number(String(whole) + "." + frac);
}

function getCurrencyPrefix(code: string): string {
  const upper = String(code || "USD").trim().toUpperCase();
  if (!upper || upper === "USD" || upper === USD_SIGN) return USD_SIGN;
  if (/^[A-Z]{3}$/.test(upper)) {
    try {
      const parts = new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: upper,
      }).formatToParts(0);
      const sym = parts.find((p) => p.type === "currency")?.value;
      if (sym) return /^[A-Z]{2,3}$/i.test(sym) ? sym + " " : sym;
    } catch {
      return upper + " ";
    }
  }
  return upper + " ";
}

function formatMicro5(micro5: number, code = "USD"): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return getCurrencyPrefix(code) + whole.toLocaleString("en-US") + "." + frac;
}

function formatGoalMoney(value: number, code = "USD"): string {
  const safe = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return (
      getCurrencyPrefix(code) +
      safe.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }
}

/**
 * Strictly computes checkout net donation in micro5 units:
 * `net = max(0, amount - (gateway_fee/100 + platform_fee/100))`
 * Zero synthetic fees are ever added.
 */
function donationNetMicro5(d: any): number {
  if (
    typeof d?.net_amount_exact === "string" &&
    d.net_amount_exact.trim() !== ""
  ) {
    return dollarsToMicro5(d.net_amount_exact);
  }

  const hasFeeCols =
    (d?.gateway_fee !== undefined && d?.gateway_fee !== null) ||
    (d?.platform_fee !== undefined && d?.platform_fee !== null);

  if (hasFeeCols) {
    const grossMicro5 = dollarsToMicro5(
      d?.amount ?? d?.donation_amount ?? d?.total ?? d?.gross_amount ?? 0
    );
    const gatewayMicro5 = centsToMicro5(d?.gateway_fee);
    const platformMicro5 = centsToMicro5(d?.platform_fee);
    return Math.max(0, grossMicro5 - (gatewayMicro5 + platformMicro5));
  }

  if (d?.net_amount !== undefined && d?.net_amount !== null) {
    return dollarsToMicro5(d.net_amount);
  }

  return dollarsToMicro5(d?.amount ?? 0);
}

/* -------------------------------------------------------------------------- */
/*     Completed Donation Filter & Donor ID + Email Union-Find Deduplicator   */
/* -------------------------------------------------------------------------- */

function parseJsonRecord(raw: unknown): Record<string, any> | null {
  let current = raw;
  for (let depth = 0; depth < 2; depth += 1) {
    if (typeof current === "string") {
      const trimmed = current.trim();
      if (
        !trimmed ||
        (!trimmed.startsWith("{") && !trimmed.startsWith('"'))
      ) {
        break;
      }
      try {
        current = JSON.parse(trimmed);
      } catch {
        break;
      }
    }
  }
  return current && typeof current === "object" && !Array.isArray(current)
    ? (current as Record<string, any>)
    : null;
}

function parsePositiveInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") {
    return null;
  }
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function normalizeValidDonorEmail(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().toLowerCase();
  if (!cleaned || PLACEHOLDER_EMAIL_VALUES.has(cleaned)) return null;

  const atIdx = cleaned.indexOf("@");
  if (atIdx <= 0 || atIdx === cleaned.length - 1) return null;

  const localPart = cleaned.slice(0, atIdx);
  const domain = cleaned.slice(atIdx + 1);
  if (
    !domain.includes(".") ||
    domain.startsWith(".") ||
    domain.endsWith(".") ||
    PLACEHOLDER_EMAIL_LOCAL_PARTS.has(localPart)
  ) {
    return null;
  }

  return cleaned;
}

function extractDonorIdentityTokens(donation: any): string[] {
  const donorObj = parseJsonRecord(donation?.donor);
  const userObj = parseJsonRecord(donation?.user);
  const donorBilling = parseJsonRecord(donorObj?.billing_address);
  const rowBilling = parseJsonRecord(donation?.billing_address);

  const tokens: string[] = [];
  const seen = new Set<string>();

  const opaqueDonorKey =
    typeof donation?.donor_key === "string" ? donation.donor_key.trim() : "";
  if (opaqueDonorKey) {
    const keyToken = `key:${opaqueDonorKey}`;
    seen.add(keyToken);
    tokens.push(keyToken);
  }

  const idCandidates = [
    donation?.donor_id,
    donorObj?.id,
    donorObj?.ID,
    donorObj?.donor_id,
    donorObj?.user_id,
    userObj?.id,
    userObj?.ID,
    userObj?.user_id,
  ];

  const emailCandidates = [
    donorObj?.email,
    donorObj?.user_email,
    donorObj?.donor_email,
    donorObj?.billing_email,
    donorBilling?.email,
    userObj?.email,
    userObj?.user_email,
    donation?.donor_email,
    donation?.email,
    donation?.user_email,
    donation?.billing_email,
    rowBilling?.email,
    donation?.joined_donor_email,
    donation?.joined_user_email,
  ];

  for (const candidate of idCandidates) {
    const parsedId = parsePositiveInt(candidate);
    if (parsedId !== null) {
      const token = `id:${parsedId}`;
      if (!seen.has(token)) {
        seen.add(token);
        tokens.push(token);
      }
    }
  }

  for (const candidate of emailCandidates) {
    const email = normalizeValidDonorEmail(candidate);
    if (email !== null) {
      const token = `email:${email}`;
      if (!seen.has(token)) {
        seen.add(token);
        tokens.push(token);
      }
    }
  }

  return tokens;
}

function buildDonorKeyResolver(
  completedDonations: any[]
): (donation: any, fallbackIndex?: number) => string {
  const parent = new Map<string, string>();

  const find = (x: string): string => {
    let root = x;
    while (parent.has(root) && parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let curr = x;
    while (parent.has(curr) && parent.get(curr) !== root) {
      const next = parent.get(curr)!;
      parent.set(curr, root);
      curr = next;
    }
    return root;
  };

  const rankPrefix = (tok: string): number => {
    if (tok.startsWith("id:")) return 0;
    if (tok.startsWith("key:")) return 1;
    return 2;
  };

  const union = (a: string, b: string) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;

    const rA = rankPrefix(rootA);
    const rB = rankPrefix(rootB);
    if (rA < rB) {
      parent.set(rootB, rootA);
    } else if (rB < rA) {
      parent.set(rootA, rootB);
    } else if (rootA < rootB) {
      parent.set(rootB, rootA);
    } else {
      parent.set(rootA, rootB);
    }
  };

  for (const donation of completedDonations) {
    const tokens = extractDonorIdentityTokens(donation);
    for (let i = 0; i < tokens.length; i += 1) {
      if (!parent.has(tokens[i])) {
        parent.set(tokens[i], tokens[i]);
      }
      if (i > 0) {
        union(tokens[0], tokens[i]);
      }
    }
  }

  return (donation: any, fallbackIndex = 0): string => {
    const tokens = extractDonorIdentityTokens(donation);
    if (tokens.length > 0) {
      const primary = tokens[0];
      return parent.has(primary) ? find(primary) : primary;
    }
    const rawDonationId =
      donation?.id ??
      donation?.ID ??
      donation?.donation_id ??
      donation?.uid ??
      donation?.transaction_id ??
      fallbackIndex;
    return `anon-donation:${String(rawDonationId).trim() || fallbackIndex}`;
  };
}

function dedupeDonationRows(rows: any[]): any[] {
  const seen = new Set<string>();
  const deduped: any[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || typeof row !== "object") continue;

    const parsedId = parsePositiveInt(row?.id ?? row?.ID ?? row?.donation_id);
    const uid = row?.uid ? String(row.uid).trim() : "";
    const key =
      parsedId !== null ? `id:${parsedId}` : uid ? `uid:${uid}` : "";

    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }

    deduped.push(row);
  }

  return deduped;
}

function hasDonorIdentityFields(rows: any[]): boolean {
  if (rows.length === 0) return true;
  return rows.some(
    (d) =>
      d &&
      typeof d === "object" &&
      ("donor_key" in d ||
        "donor" in d ||
        "donor_id" in d ||
        "donor_email" in d ||
        "email" in d)
  );
}

/* -------------------------------------------------------------------------- */
/*                    Date, Campaign & Status Resolution                      */
/* -------------------------------------------------------------------------- */

function n(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function isTruthyFlag(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === "string") {
    const lower = val.trim().toLowerCase();
    return lower === "1" || lower === "true" || lower === "yes";
  }
  return false;
}

function goal(c: Campaign): number {
  return n(c?.goal_amount ?? c?.goal);
}

function campaignHasGoal(c: Campaign): boolean {
  const g = goal(c);
  if (g <= 0) return false;
  if (c?.has_goal === undefined || c?.has_goal === null) return true;
  return isTruthyFlag(c.has_goal);
}

function currencyCodeOf(campaigns: Campaign[]): string {
  const match = campaigns.find((c) => c?.currency || c?.currency_code);
  return String(
    match?.currency ?? match?.currency_code ?? "USD"
  ).toUpperCase();
}

/**
 * Primary donation status (`status`) takes priority over `payment_status` so:
 * 1. Manual/admin-completed donations (`status = "completed"`, `payment_status = "unpaid"`) are included.
 * 2. Cancelled/failed/pending/refunded rows (`status = "cancelled"`, `payment_status = "paid"`) are excluded.
 */
function isCompletedDonationRow(r: any): boolean {
  if (!r || typeof r !== "object") return false;
  if (r?.is_trashed === true || r?.is_deleted === true) return false;

  const raw = String(r?.status ?? r?.donation_status ?? "")
    .trim()
    .toLowerCase();
  const pay = String(r?.payment_status ?? r?.order_status ?? "")
    .trim()
    .toLowerCase();

  if (
    raw === "trash" ||
    raw === "trashed" ||
    pay === "trash" ||
    pay === "trashed"
  ) {
    return false;
  }

  if (raw) {
    if (NON_COMPLETED_STATUS_SET.has(raw)) return false;
    if (COMPLETED_STATUS_SET.has(raw)) return true;
  }

  if (pay) {
    if (NON_COMPLETED_STATUS_SET.has(pay)) return false;
    if (COMPLETED_STATUS_SET.has(pay)) return true;
  }

  return false;
}

function parseLocalTimestamp(raw: unknown): number {
  if (!raw) return Number.NaN;
  const str = String(raw).trim();
  if (!str) return Number.NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return new Date(str + "T00:00:00").getTime();
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  return new Date(normalized).getTime();
}

function donationTimestamp(d: any): number {
  return parseLocalTimestamp(
    d?.created_at ??
      d?.date_created ??
      d?.date ??
      d?.created ??
      d?.paid_at ??
      d?.completed_at
  );
}

function getSafeCampaignImage(c: Campaign): string {
  try {
    let imgs = c?.images ?? c?.image;
    if (typeof imgs === "string" && imgs.trim().startsWith("[")) {
      imgs = JSON.parse(imgs);
    }
    if (Array.isArray(imgs) && imgs.length > 0) {
      const first = imgs[0];
      if (typeof first === "string") return first;
      return first?.sizes?.thumbnail?.url || first?.url || first?.src || "";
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

function isTrashedCampaign(c: Campaign): boolean {
  const primary = String(c?.status ?? c?.campaign_status ?? "")
    .trim()
    .toLowerCase();
  return (
    primary === "trash" ||
    primary === "trashed" ||
    c?.is_trashed === true ||
    c?.is_deleted === true
  );
}

/**
 * Resolves effective campaign status including secondary flags (`is_ended`, `is_paused`, `is_hidden`).
 */
function resolveCampaignStatus(c: Campaign, netRaisedDollars: number): string {
  if (isTrashedCampaign(c)) return "trashed";

  const primary =
    String(c?.status ?? c?.campaign_status ?? "")
      .trim()
      .toLowerCase() || "unknown";

  if (
    ["pending", "review", "submitted", "awaiting_review", "inactive"].includes(
      primary
    )
  ) {
    return "pending";
  }
  if (["declined", "denied", "rejected"].includes(primary)) return "declined";
  if (["cancelled", "canceled"].includes(primary)) return "cancelled";
  if (primary === "draft") return "draft";

  const secondary = String(c?.secondary_status ?? "").trim().toLowerCase();

  if (
    isTruthyFlag(c?.is_ended) ||
    primary === "ended" ||
    secondary === "ended"
  ) {
    return "ended";
  }
  if (
    isTruthyFlag(c?.is_paused) ||
    primary === "paused" ||
    secondary === "paused"
  ) {
    return "paused";
  }
  if (
    isTruthyFlag(c?.is_hidden) ||
    primary === "hidden" ||
    secondary === "hidden"
  ) {
    return "hidden";
  }
  if (primary === "completed" || primary === "complete") return "completed";
  if (primary === "funded") return "funded";

  const g = goal(c);
  if (campaignHasGoal(c) && g > 0 && netRaisedDollars >= g) {
    return "funded";
  }

  return primary;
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
  if (status === "ended") {
    return {
      label: "Ended",
      icon: "solar:close-circle-outline",
      className:
        "border-[#fecaca] bg-[#fee2e2] text-[#dc2626] [.dark_&]:border-[#ef4444]/30 [.dark_&]:bg-[#ef4444]/15 [.dark_&]:text-[#f87171]",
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
  if (status === "declined" || status === "cancelled") {
    return {
      label: status === "declined" ? "Declined" : "Cancelled",
      icon: "solar:forbidden-circle-outline",
      className:
        "border-[#fecaca] bg-[#fee2e2] text-[#dc2626] [.dark_&]:border-[#ef4444]/30 [.dark_&]:bg-[#ef4444]/15 [.dark_&]:text-[#f87171]",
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

const toLocalISOString = (date: Date) => {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().split("T")[0];
};

const getDates = (preset: string) => {
  const today = new Date();
  let start = new Date();
  let end = new Date();

  switch (preset) {
    case "Today":
      break;
    case "Yesterday":
      start.setDate(today.getDate() - 1);
      end.setDate(today.getDate() - 1);
      break;
    case "Last 7 days":
      start.setDate(today.getDate() - 6);
      break;
    case "Last 30 days":
      start.setDate(today.getDate() - 29);
      break;
    case "Last 90 days":
      start.setDate(today.getDate() - 89);
      break;
    case "This month":
      start = new Date(today.getFullYear(), today.getMonth(), 1);
      break;
    case "Last month":
      start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      end = new Date(today.getFullYear(), today.getMonth(), 0);
      break;
    case "This year":
      start = new Date(today.getFullYear(), 0, 1);
      break;
    case "Last year":
      start = new Date(today.getFullYear() - 1, 0, 1);
      end = new Date(today.getFullYear() - 1, 11, 31);
      break;
    case "All time":
    default:
      start = new Date("2020-01-01T00:00:00");
      break;
  }

  return { start: toLocalISOString(start), end: toLocalISOString(end) };
};

function getDynamicBuckets(startDate: string, endDate: string): ChartBucket[] {
  const start = new Date(startDate + "T00:00:00");
  const end = new Date(endDate + "T00:00:00");
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start > end
  ) {
    return [];
  }

  const diffDays = Math.round(
    (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)
  );

  const actualStart = new Date(start);
  const actualEnd = new Date(end);

  if (diffDays === 0) {
    actualStart.setDate(start.getDate() - 5);
    actualEnd.setDate(start.getDate() + 6);
  } else if (diffDays <= 12) {
    const pad = 12 - diffDays;
    const padStart = Math.floor(pad / 2);
    const padEnd = pad - padStart;
    actualStart.setDate(start.getDate() - padStart);
    actualEnd.setDate(end.getDate() + padEnd);
  }

  const adjustedDiff = Math.round(
    (actualEnd.getTime() - actualStart.getTime()) / (1000 * 60 * 60 * 24)
  );
  const buckets: ChartBucket[] = [];

  if (adjustedDiff <= 12) {
    for (
      let d = new Date(actualStart);
      d <= actualEnd;
      d.setDate(d.getDate() + 1)
    ) {
      const lbl = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      buckets.push({
        label: lbl,
        startMs: new Date(d).setHours(0, 0, 0, 0),
        endMs: new Date(d).setHours(23, 59, 59, 999),
      });
    }
  } else if (adjustedDiff <= 35) {
    const chunkSize = Math.ceil(adjustedDiff / 12);
    for (
      let d = new Date(actualStart);
      d <= actualEnd;
      d.setDate(d.getDate() + chunkSize)
    ) {
      const chunkEnd = new Date(d);
      chunkEnd.setDate(chunkEnd.getDate() + chunkSize - 1);
      if (chunkEnd > actualEnd) chunkEnd.setTime(actualEnd.getTime());

      const l1 = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      const l2 = chunkEnd.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });

      let lbl = l1;
      if (l1 !== l2) {
        const m1 = l1.split(" ")[0];
        const m2 = l2.split(" ")[0];
        lbl = m1 === m2 ? l1 + " - " + l2.split(" ")[1] : l1 + " - " + l2;
      }
      buckets.push({
        label: lbl,
        startMs: new Date(d).setHours(0, 0, 0, 0),
        endMs: new Date(chunkEnd).setHours(23, 59, 59, 999),
      });
    }
  } else if (adjustedDiff <= 95) {
    const chunkSize = Math.ceil(adjustedDiff / 12);
    for (
      let d = new Date(actualStart);
      d <= actualEnd;
      d.setDate(d.getDate() + chunkSize)
    ) {
      const chunkEnd = new Date(d);
      chunkEnd.setDate(chunkEnd.getDate() + chunkSize - 1);
      if (chunkEnd > actualEnd) chunkEnd.setTime(actualEnd.getTime());

      const l1 = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      const l2 = chunkEnd.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      buckets.push({
        label: l1 === l2 ? l1 : l1 + " - " + l2,
        startMs: new Date(d).setHours(0, 0, 0, 0),
        endMs: new Date(chunkEnd).setHours(23, 59, 59, 999),
      });
    }
  } else if (adjustedDiff <= 366) {
    let currentMonth = new Date(
      actualStart.getFullYear(),
      actualStart.getMonth(),
      1
    );
    while (currentMonth <= actualEnd) {
      const lbl = currentMonth.toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
      });
      const nextMonth = new Date(
        currentMonth.getFullYear(),
        currentMonth.getMonth() + 1,
        1
      );
      buckets.push({
        label: lbl,
        startMs: currentMonth.getTime(),
        endMs: nextMonth.getTime() - 1,
      });
      currentMonth = nextMonth;
    }
  } else {
    let y = actualStart.getFullYear();
    let q = Math.floor(actualStart.getMonth() / 3) + 1;
    const endY = actualEnd.getFullYear();
    const endQ = Math.floor(actualEnd.getMonth() / 3) + 1;

    while (y < endY || (y === endY && q <= endQ)) {
      const lbl = "Q" + String(q) + " " + String(y);
      const startMs = new Date(y, (q - 1) * 3, 1).getTime();
      const endMs = new Date(y, q * 3, 0, 23, 59, 59, 999).getTime();
      buckets.push({ label: lbl, startMs, endMs });
      q += 1;
      if (q > 4) {
        q = 1;
        y += 1;
      }
    }
  }

  return buckets;
}

async function fetchFundraiserOverview(): Promise<FundraiserOverviewPayload> {
  const token = localStorage.getItem("access_token") || "";
  if (!token) {
    throw new Error("Please sign in to view your fundraiser dashboard.");
  }

  const headers = { Authorization: "Bearer " + token };

  // 1. Primary Fast Path: Single D1 Batched Endpoint
  try {
    const res = await fetch(
      "/api/dashboard/analytics?type=fundraiser-overview",
      { headers, cache: "no-store" }
    );
    const json: any = await res.json().catch(() => null);
    const payload = json?.data;

    if (
      res.ok &&
      payload &&
      Array.isArray(payload.campaigns) &&
      Array.isArray(payload.donations)
    ) {
      const liveCampaigns = (payload.campaigns as Campaign[]).filter(
        (c) => !isTrashedCampaign(c)
      );
      const ownedIds = new Set<number>(
        liveCampaigns
          .map((c) => Number(c?.id ?? 0))
          .filter((id) => id > 0)
      );

      let donations = dedupeDonationRows(payload.donations as any[]).filter(
        (d) => {
          const cid = Number(d?.campaign_id ?? d?.campaign?.id ?? 0);
          return cid > 0 && ownedIds.has(cid) && isCompletedDonationRow(d);
        }
      );

      // If `analytics?type=fundraiser-overview` returned lean donation rows without donor identity fields,
      // enrich once from `/api/dashboard/fundraiser-donations` so per-campaign & total Donors are 100% accurate.
      if (donations.length > 0 && !hasDonorIdentityFields(donations)) {
        try {
          const donRes = await fetch("/api/dashboard/fundraiser-donations", {
            headers,
            cache: "no-store",
          });
          const donJson: any = await donRes.json().catch(() => null);
          if (donRes.ok && Array.isArray(donJson?.data)) {
            donations = dedupeDonationRows(donJson.data).filter((d: any) => {
              const cid = Number(d?.campaign_id ?? d?.campaign?.id ?? 0);
              return cid > 0 && ownedIds.has(cid) && isCompletedDonationRow(d);
            });
          }
        } catch {
          // Keep primary donations if enrichment endpoint is unreachable
        }
      }

      return {
        campaigns: liveCampaigns,
        donations,
      };
    }
  } catch {
    // Fall through to parallel secondary fallback below
  }

  // 2. Client Secondary Fallback (`/api/dashboard/campaigns` + `/api/dashboard/fundraiser-donations`)
  const [campRes, donRes] = await Promise.all([
    fetch("/api/dashboard/campaigns", { headers, cache: "no-store" }),
    fetch("/api/dashboard/fundraiser-donations", {
      headers,
      cache: "no-store",
    }),
  ]);

  const [campJson, donJson]: [any, any] = await Promise.all([
    campRes.json().catch(() => null),
    donRes.json().catch(() => null),
  ]);

  if (!campRes.ok) {
    throw new Error(
      campJson?.message || "Unable to load dashboard campaigns."
    );
  }

  const ownedList = (Array.isArray(campJson?.data) ? campJson.data : []).filter(
    (c: any) => !isTrashedCampaign(c)
  );
  const ownedIds = new Set<number>(
    ownedList
      .map((c: any) => Number(c?.id ?? 0))
      .filter((id: number) => id > 0)
  );

  const rawDons = Array.isArray(donJson?.data) ? donJson.data : [];
  const scopedDons = dedupeDonationRows(rawDons).filter((d: any) => {
    const cid = Number(d?.campaign_id ?? d?.campaign?.id ?? 0);
    return cid > 0 && ownedIds.has(cid) && isCompletedDonationRow(d);
  });

  return {
    campaigns: ownedList,
    donations: scopedDons,
  };
}

export default function FundraiserDashboard() {
  const [dateRange, setDateRange] = useState({
    label: "This year",
    ...getDates("This year"),
  });
  const [customDate, setCustomDate] = useState({ start: "", end: "" });
  const [user, setUser] = useState<User>({});

  // Hydrate cached user immediately and refresh quietly in background without blocking charts
  useEffect(() => {
    const saved = savedDashboardUser();
    if (saved) setUser(saved);

    const token = localStorage.getItem("access_token") || "";
    if (!token) return;

    let cancelled = false;
    fetch("/api/dashboard/me", {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((meJson: any) => {
        if (cancelled || !meJson?.data) return;
        setUser(meJson.data);
        let previous: any = {};
        try {
          previous = JSON.parse(localStorage.getItem("auth_user") || "{}");
        } catch {
          previous = {};
        }
        localStorage.setItem(
          "auth_user",
          JSON.stringify({
            ...previous,
            ...meJson.data,
            roles: meJson.data?.roles?.length
              ? meJson.data.roles
              : previous?.roles,
          })
        );
        window.dispatchEvent(new Event("hiilbox-auth-changed"));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const currentUserId = Number(user?.id ?? user?.ID ?? user?.user_id ?? 0);

  const {
    data: bundle,
    error: swrError,
    isLoading: loading,
    isValidating,
  } = useSWR<FundraiserOverviewPayload>(
    ["fundraiser_dashboard_overview", currentUserId],
    () => fetchFundraiserOverview(),
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const liveCampaigns = useMemo(
    () => (bundle?.campaigns ?? []).filter((c) => !isTrashedCampaign(c)),
    [bundle?.campaigns]
  );
  const donationsList = bundle?.donations ?? [];
  const hasLoadedDonations = Array.isArray(bundle?.donations);

  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load dashboard."
    : "";

  const code = useMemo(() => currencyCodeOf(liveCampaigns), [liveCampaigns]);

  // Aggregate exact lifetime & period metrics strictly from completed donations of owned non-trashed campaigns
  const computed = useMemo(() => {
    const isAllTime = dateRange.label === "All time";
    const liveCampaignIds = new Set<number>(
      liveCampaigns
        .map((c) => Number(c?.id ?? 0))
        .filter((id) => id > 0)
    );

    const completedDonations = dedupeDonationRows(donationsList).filter((d) => {
      if (!isCompletedDonationRow(d)) return false;
      const cid = Number(d?.campaign_id ?? d?.campaign?.id ?? 0);
      return cid > 0 && liveCampaignIds.has(cid);
    });

    const resolveDonorKey = buildDonorKeyResolver(completedDonations);

    let effectiveStart = dateRange.start;
    let effectiveEnd = dateRange.end;

    if (isAllTime && completedDonations.length > 0) {
      let earliestMs = Number.POSITIVE_INFINITY;
      let latestMs = new Date(effectiveEnd + "T00:00:00").getTime();

      for (let i = 0; i < completedDonations.length; i += 1) {
        const ts = donationTimestamp(completedDonations[i]);
        if (!Number.isNaN(ts)) {
          if (ts < earliestMs) earliestMs = ts;
          if (ts > latestMs) latestMs = ts;
        }
      }

      if (Number.isFinite(earliestMs)) {
        const earliestYmd = toLocalISOString(new Date(earliestMs));
        const latestYmd = toLocalISOString(new Date(latestMs));
        if (earliestYmd <= latestYmd) {
          effectiveStart = earliestYmd;
          effectiveEnd = latestYmd;
        }
      }
    }

    const buckets = getDynamicBuckets(effectiveStart, effectiveEnd);
    const safeBuckets =
      buckets.length > 0
        ? buckets
        : [{ label: "Data", startMs: 0, endMs: Number.POSITIVE_INFINITY }];

    const exactStartMs = isAllTime
      ? Number.NEGATIVE_INFINITY
      : new Date(dateRange.start + "T00:00:00").getTime();
    const exactEndMs = isAllTime
      ? Number.POSITIVE_INFINITY
      : new Date(dateRange.end + "T23:59:59.999").getTime();

    const netByBucketMicro5 = new Array<number>(safeBuckets.length).fill(0);
    const countByBucket = new Array<number>(safeBuckets.length).fill(0);

    const lifetimeByCamp = new Map<
      number,
      { netMicro5: number; count: number; donors: Set<string> }
    >();
    const periodByCamp = new Map<
      number,
      { netMicro5: number; count: number; donors: Set<string> }
    >();

    const allFundedDonorsSet = new Set<string>();
    let periodNetMicro5 = 0;
    let periodDonationsCount = 0;

    for (let i = 0; i < completedDonations.length; i += 1) {
      const d = completedDonations[i];
      const cid = Number(d?.campaign_id ?? d?.campaign?.id ?? 0);
      const netMicro5 = donationNetMicro5(d);
      const donorKey = resolveDonorKey(d, i);

      let life = lifetimeByCamp.get(cid);
      if (!life) {
        life = { netMicro5: 0, count: 0, donors: new Set<string>() };
        lifetimeByCamp.set(cid, life);
      }
      life.netMicro5 += netMicro5;
      life.count += 1;
      life.donors.add(donorKey);
      allFundedDonorsSet.add(donorKey);

      const ts = donationTimestamp(d);

      if (!Number.isNaN(ts)) {
        for (let bIdx = 0; bIdx < safeBuckets.length; bIdx += 1) {
          const b = safeBuckets[bIdx];
          if (ts >= b.startMs && ts <= b.endMs) {
            netByBucketMicro5[bIdx] += netMicro5;
            countByBucket[bIdx] += 1;
            break;
          }
        }
      }

      const inSelectedPeriod = isAllTime
        ? true
        : !Number.isNaN(ts) && ts >= exactStartMs && ts <= exactEndMs;

      if (inSelectedPeriod) {
        periodNetMicro5 += netMicro5;
        periodDonationsCount += 1;

        let per = periodByCamp.get(cid);
        if (!per) {
          per = { netMicro5: 0, count: 0, donors: new Set<string>() };
          periodByCamp.set(cid, per);
        }
        per.netMicro5 += netMicro5;
        per.count += 1;
        per.donors.add(donorKey);
      }
    }

    let totalLifetimeNetMicro5 = 0;
    let totalGoalAmount = 0;
    let activeCount = 0;
    const statusMap = new Map<string, number>();

    const enrichedCampaigns: EnrichedCampaign[] = liveCampaigns.map(
      (c: Campaign): EnrichedCampaign => {
        const cid = Number(c?.id ?? 0);
        const lifeAgg = lifetimeByCamp.get(cid);
        const perAgg = periodByCamp.get(cid);

        const fallbackServerNetMicro5 = !hasLoadedDonations
          ? typeof c?.net_raised_exact === "string" && c.net_raised_exact
            ? dollarsToMicro5(c.net_raised_exact)
            : c?.net_raised !== undefined
              ? dollarsToMicro5(c.net_raised)
              : 0
          : 0;

        const lifetimeNetMicro5 = lifeAgg
          ? lifeAgg.netMicro5
          : fallbackServerNetMicro5;
        const lifetimeCount = lifeAgg
          ? lifeAgg.count
          : !hasLoadedDonations
            ? n(c?.paid_donations_count)
            : 0;
        const lifetimeDonors = lifeAgg ? lifeAgg.donors.size : 0;

        const periodCampNetMicro5 = perAgg ? perAgg.netMicro5 : 0;
        const periodCampCount = perAgg ? perAgg.count : 0;
        const periodCampDonors = perAgg ? perAgg.donors.size : 0;

        const lifetimeNetDollars = micro5ToNumber(lifetimeNetMicro5);
        const effectiveStatus = resolveCampaignStatus(c, lifetimeNetDollars);

        totalLifetimeNetMicro5 += lifetimeNetMicro5;
        if (campaignHasGoal(c)) {
          totalGoalAmount += goal(c);
        }

        if (
          ["published", "active", "launched", "approved", "funded"].includes(
            effectiveStatus
          )
        ) {
          activeCount += 1;
        }

        statusMap.set(
          effectiveStatus,
          (statusMap.get(effectiveStatus) || 0) + 1
        );

        return {
          ...c,
          id: c?.id,
          title: c?.title,
          __lifetimeNetMicro5: lifetimeNetMicro5,
          __lifetimeNetDollars: lifetimeNetDollars,
          __lifetimeCount: lifetimeCount,
          __lifetimeDonors: lifetimeDonors,
          __periodNetMicro5: periodCampNetMicro5,
          __periodCount: periodCampCount,
          __periodDonors: periodCampDonors,
          __effectiveStatus: effectiveStatus,
        };
      }
    );

    const totalLifetimeNetDollars = micro5ToNumber(totalLifetimeNetMicro5);
    const overallProgress =
      totalGoalAmount > 0
        ? Math.min(100, (totalLifetimeNetDollars / totalGoalAmount) * 100)
        : 0;

    // Ordered list for Campaign Performance (shows all live campaigns)
    const performanceCampaigns: EnrichedCampaign[] = [...enrichedCampaigns].sort(
      (a, b) =>
        b.__lifetimeNetMicro5 - a.__lifetimeNetMicro5 ||
        b.__lifetimeCount - a.__lifetimeCount ||
        Number(b.id || 0) - Number(a.id || 0)
    );

    // Strictly campaigns with at least 1 completed donation for "Funding by campaign"
    const fundedCampaigns: EnrichedCampaign[] = performanceCampaigns.filter(
      (c) => c.__lifetimeCount > 0
    );

    let fundedTotalNetMicro5 = 0;
    let fundedTotalDonations = 0;
    for (const c of fundedCampaigns) {
      fundedTotalNetMicro5 += c.__lifetimeNetMicro5;
      fundedTotalDonations += c.__lifetimeCount;
    }

    const statusCounts = Array.from(statusMap.entries()).sort(
      (a, b) => b[1] - a[1]
    );

    const chartLabels = safeBuckets.map((b) => b.label);
    const chartNetSeries = netByBucketMicro5.map((m5) => micro5ToNumber(m5));

    return {
      periodNetMicro5,
      periodDonationsCount,
      totalLifetimeNetMicro5,
      totalGoalAmount,
      activeCount,
      overallProgress,
      fundedCampaigns,
      fundedTotals: {
        netMicro5: fundedTotalNetMicro5,
        donations: fundedTotalDonations,
        donors: allFundedDonorsSet.size,
      },
      performanceCampaigns,
      statusCounts,
      chartLabels,
      chartNetSeries,
      countByBucket,
    };
  }, [liveCampaigns, donationsList, hasLoadedDonations, dateRange]);

  const name =
    user.first_name?.trim() ||
    user.display_name?.trim() ||
    user.username?.trim() ||
    "Fundraiser";

  const statusOptions: any = useMemo(
    () => ({
      labels: computed.statusCounts.map(([st]) =>
        st.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())
      ),
      colors: computed.statusCounts.map(
        ([st]) => STATUS_DONUT_COLORS[st] || "#64748b"
      ),
      chart: { fontFamily: "inherit" },
      legend: { position: "bottom" },
      dataLabels: { enabled: true },
      stroke: { width: 2 },
    }),
    [computed.statusCounts]
  );

  const progressOptions: any = useMemo(
    () => ({
      chart: { fontFamily: "inherit" },
      plotOptions: {
        radialBar: {
          hollow: { size: "68%" },
          dataLabels: {
            name: { show: true, offsetY: 20 },
            value: {
              fontSize: "26px",
              fontWeight: 700,
              offsetY: -18,
              formatter: (v: number) => `${Math.round(v)}%`,
            },
          },
        },
      },
      labels: ["Funded"],
      colors: ["#01A14B"],
    }),
    []
  );

  return (
    <div className="space-y-7 bg-[#f1f2f5] dark:bg-[#121621] min-h-screen pb-10">
      {/* Modern Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 mb-8">
        <div>
          <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400 tracking-[0.15em] uppercase">
            — FUNDRAISER PORTAL
          </span>
          <h3 className="text-3xl font-bold text-gray-900 dark:text-white mt-1 tracking-tight">
            Welcome back, {name}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Your campaign snapshot, recent net donations, and progress.
            {isValidating && !loading && (
              <span className="ml-2 text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          {/* Date Filter Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="rounded-full bg-white dark:bg-dark text-gray-900 dark:text-white border border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 shadow-sm text-sm h-10 px-5 transition-colors">
                <Icon
                  icon="solar:calendar-line-duotone"
                  className="mr-2 text-primary"
                  height={18}
                />
                Date: {dateRange.label}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-[280px] bg-white dark:bg-dark border border-gray-100 dark:border-gray-800 p-2 shadow-lg rounded-xl"
            >
              <div className="max-h-60 overflow-y-auto">
                {datePresets.map((preset) => (
                  <DropdownMenuItem
                    key={preset}
                    onClick={() =>
                      setDateRange({ label: preset, ...getDates(preset) })
                    }
                    className={`cursor-pointer rounded-lg px-3 py-2 text-sm mb-1 transition-colors ${
                      dateRange.label === preset
                        ? "bg-primary/10 text-primary font-semibold"
                        : "text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                    }`}
                  >
                    {preset}
                  </DropdownMenuItem>
                ))}
              </div>

              <div className="px-3 py-3 mt-1 border-t border-gray-100 dark:border-gray-800">
                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2">
                  Custom Range
                </p>
                <div className="flex items-center gap-2 mb-3">
                  <input
                    type="date"
                    className="w-full rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-2 py-1.5 text-xs text-gray-900 dark:text-white outline-none focus:border-primary transition-colors"
                    value={customDate.start}
                    onChange={(e) =>
                      setCustomDate((prev) => ({
                        ...prev,
                        start: e.target.value,
                      }))
                    }
                  />
                  <span className="text-gray-400 text-xs">to</span>
                  <input
                    type="date"
                    className="w-full rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-2 py-1.5 text-xs text-gray-900 dark:text-white outline-none focus:border-primary transition-colors"
                    value={customDate.end}
                    onChange={(e) =>
                      setCustomDate((prev) => ({
                        ...prev,
                        end: e.target.value,
                      }))
                    }
                  />
                </div>
                <Button
                  size="sm"
                  className="w-full h-8 text-xs bg-[#01A14B] hover:bg-[#018b41] text-white rounded-lg shadow-sm"
                  disabled={!customDate.start || !customDate.end}
                  onClick={() => {
                    if (customDate.start && customDate.end) {
                      const [orderedStart, orderedEnd] =
                        customDate.start <= customDate.end
                          ? [customDate.start, customDate.end]
                          : [customDate.end, customDate.start];
                      setDateRange({
                        label: `${orderedStart} to ${orderedEnd}`,
                        start: orderedStart,
                        end: orderedEnd,
                      });
                    }
                  }}
                >
                  Apply Custom Date
                </Button>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            asChild
            className="rounded-full bg-[#01A14B] hover:bg-[#018b41] text-white shadow-sm text-sm h-10 px-6"
          >
            <Link href="/create-campaign">
              <Icon
                icon="solar:add-circle-line-duotone"
                className="mr-2"
                height={18}
              />{" "}
              New Campaign
            </Link>
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-error/30 bg-lighterror px-4 py-3 text-sm text-error mb-4">
          {error}
        </div>
      )}

      {/* Hero Stats */}
      <div className="grid grid-cols-12 gap-6">
        <CardBox className="relative col-span-12 overflow-hidden bg-primary lg:col-span-4 rounded-2xl shadow-sm border-0 h-full flex flex-col justify-center p-8">
          <div className="relative z-10">
            <h4 className="text-2xl font-bold text-white mb-2">
              Campaign Impact
            </h4>
            <p className="text-sm font-medium text-white/90 mb-6">
              Here is how your overall fundraising efforts are performing.
            </p>
            <div className="flex w-fit items-center rounded-xl bg-white/10 backdrop-blur-sm border border-white/20 overflow-hidden">
              <div className="px-6 py-4 text-center">
                <h5 className="text-2xl font-bold text-white tabular-nums">
                  {loading ? "…" : liveCampaigns.length}
                </h5>
                <small className="block text-xs font-semibold text-white/80 uppercase tracking-wider mt-1">
                  Campaigns
                </small>
              </div>
              <div className="border-s border-white/20 px-6 py-4 text-center bg-black/5">
                <h5 className="text-2xl font-bold text-white tabular-nums">
                  {loading ? "…" : computed.activeCount}
                </h5>
                <small className="block text-xs font-semibold text-white/80 uppercase tracking-wider mt-1">
                  Active
                </small>
              </div>
            </div>
          </div>
          <Image
            src="/images/backgrounds/make-social-media.png"
            alt=""
            width={294}
            height={206}
            className="absolute -bottom-10 -end-10 opacity-30 w-fit sm:block pointer-events-none"
          />
        </CardBox>

        <div className="col-span-12 grid grid-cols-12 gap-6 lg:col-span-8">
          {/* Card 1: Net Raised (Selected Period) */}
          <CardBox className="col-span-12 md:col-span-4 border-0 shadow-sm rounded-2xl bg-white dark:bg-dark p-0 overflow-hidden flex flex-col justify-between h-full">
            <div className="flex justify-between p-5 pb-2 items-start">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">
                  Net Raised
                </p>
                <h5 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight tabular-nums">
                  {loading ? "…" : formatMicro5(computed.periodNetMicro5, code)}
                </h5>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lightsuccess dark:bg-darksuccess text-success">
                <Icon icon="solar:wallet-money-line-duotone" height={22} />
              </span>
            </div>
            {!loading && (
              <div className="mt-auto">
                <Chart
                  options={{
                    chart: {
                      type: "area",
                      fontFamily: "inherit",
                      sparkline: { enabled: true },
                    },
                    colors: ["#01A14B"],
                    stroke: { curve: "smooth", width: 2 },
                    fill: {
                      type: "gradient",
                      gradient: {
                        shadeIntensity: 1,
                        opacityFrom: 0.3,
                        opacityTo: 0.05,
                        stops: [0, 100],
                      },
                    },
                    tooltip: {
                      theme: "dark",
                      x: { show: false },
                      y: {
                        formatter: (v: number) =>
                          formatMicro5(dollarsToMicro5(v), code),
                        title: { formatter: () => "Net:" },
                      },
                    },
                  }}
                  series={[{ name: "Net Raised", data: computed.chartNetSeries }]}
                  type="area"
                  height="70px"
                  width="100%"
                />
              </div>
            )}
          </CardBox>

          {/* Card 2: Donations Count (Selected Period) */}
          <CardBox className="col-span-12 md:col-span-4 border-0 shadow-sm rounded-2xl bg-white dark:bg-dark p-0 overflow-hidden flex flex-col justify-between h-full">
            <div className="flex justify-between p-5 pb-2 items-start">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">
                  Donations
                </p>
                <h5 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight tabular-nums">
                  {loading
                    ? "…"
                    : computed.periodDonationsCount.toLocaleString()}
                </h5>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lightinfo dark:bg-darkinfo text-info">
                <Icon icon="solar:hand-money-line-duotone" height={22} />
              </span>
            </div>
            {!loading && (
              <div className="mt-auto px-4 pb-2">
                <Chart
                  options={{
                    chart: {
                      type: "bar",
                      fontFamily: "inherit",
                      sparkline: { enabled: true },
                    },
                    colors: ["#539bff"],
                    plotOptions: {
                      bar: { borderRadius: 3, columnWidth: "50%" },
                    },
                    tooltip: {
                      theme: "dark",
                      x: { show: false },
                      y: { title: { formatter: () => "Donations:" } },
                    },
                  }}
                  series={[
                    { name: "Donations", data: computed.countByBucket },
                  ]}
                  type="bar"
                  height="60px"
                  width="100%"
                />
              </div>
            )}
          </CardBox>

          {/* Card 3: Goal Progress */}
          <CardBox className="col-span-12 md:col-span-4 border-0 shadow-sm rounded-2xl bg-white dark:bg-dark p-0 overflow-hidden flex flex-col justify-between h-full">
            <div className="flex justify-between p-5 pb-2 items-start">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">
                  Goal Progress
                </p>
                <h5 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight tabular-nums">
                  {loading ? "…" : `${computed.overallProgress.toFixed(1)}%`}
                </h5>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lightwarning dark:bg-darkwarning text-warning">
                <Icon icon="solar:chart-2-line-duotone" height={22} />
              </span>
            </div>
            {!loading && (
              <div className="mt-auto px-5 pb-6">
                <div className="flex justify-between items-end mb-2">
                  <span className="text-xs text-gray-400 font-medium">0%</span>
                  <span className="text-xs text-gray-400 font-medium">
                    100%
                  </span>
                </div>
                <Progress
                  value={computed.overallProgress}
                  variant="warning"
                  className="h-2 bg-gray-100 dark:bg-gray-800"
                />
              </div>
            )}
          </CardBox>
        </div>
      </div>

      {/* Full Width Net Donations Line Chart */}
      <CardBox className="border-0 shadow-sm rounded-2xl p-7 mt-6">
        <div className="mb-6 flex justify-between items-center">
          <div>
            <h4 className="text-xl font-bold text-gray-900 dark:text-white">
              Donations Overview
            </h4>
            <h3 className="text-3xl font-bold text-gray-900 dark:text-white mt-1 tracking-tight tabular-nums">
              {loading ? "…" : formatMicro5(computed.periodNetMicro5, code)}
            </h3>
            <span className="text-sm text-gray-500 mt-1">
              Total net raised across your campaigns in period
            </span>
          </div>
        </div>

        {!loading && (
          <div className="-ml-3">
            <Chart
              options={{
                chart: {
                  fontFamily: "inherit",
                  foreColor: "#9ca3af",
                  toolbar: { show: false },
                },
                stroke: { width: 4, curve: "smooth" },
                xaxis: {
                  type: "category",
                  categories: computed.chartLabels,
                  axisBorder: { show: false },
                  axisTicks: { show: false },
                },
                fill: {
                  type: "gradient",
                  gradient: {
                    shade: "light",
                    type: "vertical",
                    opacityFrom: 0.4,
                    opacityTo: 0.05,
                    stops: [0, 100],
                  },
                },
                colors: ["#13deb9"],
                markers: {
                  size: 5,
                  strokeColors: "#fff",
                  strokeWidth: 2,
                  hover: { size: 7 },
                },
                yaxis: {
                  min: 0,
                  labels: {
                    formatter: (val: number) =>
                      `${getCurrencyPrefix(code)}${val.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`,
                  },
                },
                grid: {
                  borderColor: "#f3f4f6",
                  strokeDashArray: 4,
                  yaxis: { lines: { show: true } },
                },
                tooltip: {
                  theme: "light",
                  y: {
                    formatter: (val: number) =>
                      formatMicro5(dollarsToMicro5(val), code),
                  },
                },
              }}
              series={[{ name: "Net Raised", data: computed.chartNetSeries }]}
              type="area"
              height="320px"
              width="100%"
            />
          </div>
        )}
      </CardBox>

      {/* Mid Section: Funding by Campaign Table & Overall Progress */}
      <div className="grid grid-cols-12 gap-6 mt-6">
        <CardBox className="col-span-12 lg:col-span-8 p-0 border-0 shadow-sm rounded-2xl h-full flex flex-col overflow-hidden">
          <div className="p-7 pb-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-3">
            <div>
              <h5 className="text-xl font-bold text-gray-900 dark:text-white">
                Funding by campaign
              </h5>
              <p className="mt-1 text-sm text-gray-500">
                Completed donations, raised totals, and unique donors per
                funded campaign.
              </p>
            </div>
            <Button
              asChild
              variant="outline"
              className="rounded-full h-9 shrink-0"
            >
              <Link href="/dashboard/campaigns">View All</Link>
            </Button>
          </div>

          <SimpleBar className="max-h-[430px] flex-grow">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-gray-50/60 dark:bg-gray-800/50">
                  <TableRow className="border-b border-gray-100 dark:border-gray-800">
                    <TableHead className="py-4 px-7 text-xs font-semibold text-gray-500 uppercase tracking-wider">
                      Campaign name
                    </TableHead>
                    <TableHead className="py-4 px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-right">
                      Raised amount
                    </TableHead>
                    <TableHead className="py-4 px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-right">
                      Donations
                    </TableHead>
                    <TableHead className="py-4 px-7 text-xs font-semibold text-gray-500 uppercase tracking-wider text-right">
                      Donors
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {loading && computed.fundedCampaigns.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="py-12 text-center text-sm text-gray-500"
                      >
                        Loading campaign funding...
                      </TableCell>
                    </TableRow>
                  ) : computed.fundedCampaigns.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="py-14 text-center text-sm text-gray-500"
                      >
                        No campaigns with completed donations yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    <>
                      {computed.fundedCampaigns.map((c, index) => {
                        const imgUrl = getSafeCampaignImage(c);
                        return (
                          <TableRow
                            key={c.id || index}
                            className="hover:bg-gray-50/50 dark:hover:bg-gray-800/20 transition-colors border-0"
                          >
                            <TableCell className="px-7 py-4">
                              <div className="flex items-center gap-3.5 min-w-[200px]">
                                {imgUrl ? (
                                  <img
                                    src={imgUrl}
                                    alt=""
                                    className="h-10 w-10 rounded-lg object-cover shadow-xs shrink-0"
                                  />
                                ) : (
                                  <div className="h-10 w-10 rounded-lg bg-gray-100 dark:bg-gray-800 flex items-center justify-center shrink-0">
                                    <Icon
                                      icon="solar:gallery-bold"
                                      className="text-gray-400 text-lg"
                                    />
                                  </div>
                                )}
                                <Link
                                  href={`/dashboard/campaigns/${c.id}/overview`}
                                  className="font-semibold text-sm text-gray-900 dark:text-white hover:text-primary transition-colors line-clamp-1"
                                  title={String(c.title || `Campaign #${c.id}`)}
                                >
                                  {c.title || `Campaign #${c.id}`}
                                </Link>
                              </div>
                            </TableCell>

                            <TableCell className="px-4 py-4 text-right font-semibold text-sm text-gray-900 dark:text-white tabular-nums whitespace-nowrap">
                              {formatMicro5(c.__lifetimeNetMicro5, code)}
                            </TableCell>

                            <TableCell className="px-4 py-4 text-right text-sm text-gray-700 dark:text-gray-300 tabular-nums">
                              {c.__lifetimeCount.toLocaleString()}
                            </TableCell>

                            <TableCell className="px-7 py-4 text-right text-sm text-gray-700 dark:text-gray-300 tabular-nums">
                              {c.__lifetimeDonors.toLocaleString()}
                            </TableCell>
                          </TableRow>
                        );
                      })}

                      {/* Totals Row (Skips Campaign Name Column) */}
                      <TableRow className="bg-gray-50/90 dark:bg-gray-800/60 border-t-2 border-gray-200 dark:border-gray-700 hover:bg-gray-50/90 dark:hover:bg-gray-800/60">
                        <TableCell className="px-7 py-4" />
                        <TableCell className="px-4 py-4 text-right font-bold text-sm text-success tabular-nums whitespace-nowrap">
                          {formatMicro5(computed.fundedTotals.netMicro5, code)}
                        </TableCell>
                        <TableCell className="px-4 py-4 text-right font-bold text-sm text-gray-900 dark:text-white tabular-nums">
                          {computed.fundedTotals.donations.toLocaleString()}
                        </TableCell>
                        <TableCell
                          className="px-7 py-4 text-right font-bold text-sm text-gray-900 dark:text-white tabular-nums"
                          title="Unique donors across all completed donations"
                        >
                          {computed.fundedTotals.donors.toLocaleString()}
                        </TableCell>
                      </TableRow>
                    </>
                  )}
                </TableBody>
              </Table>
            </div>
          </SimpleBar>
        </CardBox>

        <CardBox className="col-span-12 lg:col-span-4 border-0 shadow-sm rounded-2xl p-7 flex flex-col justify-between">
          <div>
            <h5 className="text-xl font-bold text-gray-900 dark:text-white">
              Overall progress
            </h5>
            <p className="mt-1 text-sm text-gray-500">
              Net Raised vs Combined Goal across your campaigns.
            </p>
          </div>
          <div className="my-6">
            <Chart
              options={progressOptions}
              series={[Number(computed.overallProgress.toFixed(1))]}
              type="radialBar"
              height={280}
            />
          </div>
          <div className="mt-auto space-y-4 pt-4 border-t border-gray-100 dark:border-gray-800">
            <div className="flex justify-between text-sm">
              <span className="text-gray-500 font-medium">
                Total Net Raised
              </span>
              <strong className="text-gray-900 dark:text-white text-base tabular-nums">
                {loading
                  ? "…"
                  : formatMicro5(computed.totalLifetimeNetMicro5, code)}
              </strong>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-500 font-medium">Combined Goal</span>
              <strong className="text-gray-900 dark:text-white text-base tabular-nums">
                {loading
                  ? "…"
                  : formatGoalMoney(computed.totalGoalAmount, code)}
              </strong>
            </div>
          </div>
        </CardBox>
      </div>

      {/* Bottom Section - Status & Campaign Performance Table */}
      <div className="grid grid-cols-12 gap-6 mt-6">
        <CardBox className="col-span-12 lg:col-span-4 border-0 shadow-sm rounded-2xl p-7">
          <h5 className="text-xl font-bold text-gray-900 dark:text-white">
            Campaign status
          </h5>
          <p className="mt-1 text-sm text-gray-500 mb-6">
            Current lifecycle distribution.
          </p>
          {computed.statusCounts.length ? (
            <Chart
              options={statusOptions}
              series={computed.statusCounts.map(([, count]) => count)}
              type="donut"
              height={320}
            />
          ) : (
            <p className="py-14 text-center text-sm text-gray-500">
              No status data yet.
            </p>
          )}
        </CardBox>

        <CardBox className="col-span-12 lg:col-span-8 p-0 border-0 shadow-sm rounded-2xl h-full flex flex-col overflow-hidden">
          <div className="p-7 pb-4 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center">
            <div>
              <h5 className="text-xl font-bold text-gray-900 dark:text-white">
                Campaign Performance
              </h5>
              <p className="text-sm text-gray-500 mt-1">
                Net raised, goal progress and completed donation totals.
              </p>
            </div>
          </div>

          <SimpleBar className="max-h-[450px] flex-grow">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-gray-50/50 dark:bg-gray-800/50">
                  <TableRow className="border-b-0">
                    <TableHead className="py-4 px-7 text-xs font-semibold text-gray-500 uppercase tracking-wider">
                      Campaign
                    </TableHead>
                    <TableHead className="py-4 px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider">
                      Goal Progress
                    </TableHead>
                    <TableHead className="py-4 px-7 text-xs font-semibold text-gray-500 uppercase tracking-wider text-right">
                      Status
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {loading && computed.performanceCampaigns.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={3}
                        className="text-center py-10 text-gray-500"
                      >
                        Loading campaigns...
                      </TableCell>
                    </TableRow>
                  ) : computed.performanceCampaigns.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={3}
                        className="text-center py-10 text-gray-500"
                      >
                        No campaigns found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    computed.performanceCampaigns.map((c, index) => {
                      const netMicro5 = c.__lifetimeNetMicro5;
                      const netDollars = c.__lifetimeNetDollars;
                      const g = goal(c);
                      const hasGoal = campaignHasGoal(c);
                      const pct =
                        hasGoal && g > 0
                          ? Math.min((netDollars / g) * 100, 100)
                          : 0;
                      const isFunded = hasGoal && g > 0 && netDollars >= g;

                      const badge = getCampaignStatusBadge(
                        String(c.__effectiveStatus || "unknown")
                      );
                      const progressColor = isFunded ? "success" : "primary";
                      const imgUrl = getSafeCampaignImage(c);

                      return (
                        <TableRow
                          key={c.id || index}
                          className="hover:bg-gray-50/50 dark:hover:bg-gray-800/20 transition-colors border-0"
                        >
                          <TableCell className="px-7 py-4">
                            <div className="flex gap-4 items-center">
                              {imgUrl ? (
                                <img
                                  src={imgUrl}
                                  alt=""
                                  className="h-12 w-12 rounded-xl object-cover shadow-sm shrink-0"
                                />
                              ) : (
                                <div className="h-12 w-12 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center shrink-0">
                                  <Icon
                                    icon="solar:gallery-bold"
                                    className="text-gray-400 text-xl"
                                  />
                                </div>
                              )}
                              <div className="truncate max-w-[240px]">
                                <Link
                                  href={`/dashboard/campaigns/${c.id}/overview`}
                                  className="hover:text-primary transition-colors"
                                >
                                  <h6 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                                    {c.title || `Campaign #${c.id}`}
                                  </h6>
                                </Link>
                                <p className="text-xs text-gray-500 mt-1 tabular-nums">
                                  {c.__lifetimeCount.toLocaleString()} donation
                                  {c.__lifetimeCount === 1 ? "" : "s"}
                                  {c.__lifetimeDonors > 0
                                    ? ` · ${c.__lifetimeDonors.toLocaleString()} donor${
                                        c.__lifetimeDonors === 1 ? "" : "s"
                                      }`
                                    : ""}
                                </p>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="px-4 py-4 min-w-[200px]">
                            <div className="flex justify-between items-end mb-2 gap-2">
                              <h5 className="text-sm font-bold text-gray-900 dark:text-white tabular-nums">
                                {formatMicro5(netMicro5, code)}
                              </h5>
                              {hasGoal && g > 0 && (
                                <span className="text-xs text-gray-500 tabular-nums">
                                  of {formatGoalMoney(g, code)}
                                </span>
                              )}
                            </div>
                            <Progress
                              value={hasGoal && g > 0 ? pct : 100}
                              variant={progressColor as any}
                              className="h-1.5"
                            />
                          </TableCell>

                          <TableCell className="px-7 py-4 text-right">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium shadow-sm ${badge.className}`}
                            >
                              <Icon
                                icon={badge.icon}
                                className="shrink-0 text-sm"
                              />
                              {badge.label}
                            </span>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </SimpleBar>
        </CardBox>
      </div>
    </div>
  );
}