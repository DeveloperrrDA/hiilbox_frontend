"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  __lifetimeGrossMicro5: number;
  __lifetimeNetMicro5: number;
  __lifetimeNetDollars: number;
  __lifetimeCount: number;
  __lifetimeDonors: number;
  __periodGrossMicro5: number;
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

interface ResolvedChartTokens {
  isDark: boolean;
  primary: string;
  primary500: string;
  primary600: string;
  primary700: string;
  chart1: string;
  success: string;
  warning: string;
  warningEmphasis: string;
  error: string;
  errorEmphasis: string;
  infoEmphasis: string;
  heading: string;
  mutedForeground: string;
  darklink: string;
  border: string;
  card: string;
  surfaceSubtle: string;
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

/**
 * Maps each campaign lifecycle status to its semantic CSS custom property
 * from `tokens.css` (hiilbox-color-tokens) so zero hardcoded hex values exist.
 */
const STATUS_TOKEN_META: Record<
  string,
  {
    tokenVar: keyof Omit<ResolvedChartTokens, "isDark">;
    dotClass: string;
  }
> = {
  published: { tokenVar: "primary600", dotClass: "bg-dot-success" },
  active: { tokenVar: "primary500", dotClass: "bg-dot-success" },
  approved: { tokenVar: "primary600", dotClass: "bg-dot-success" },
  launched: { tokenVar: "infoEmphasis", dotClass: "bg-dot-info" },
  funded: { tokenVar: "success", dotClass: "bg-dot-success" },
  completed: { tokenVar: "primary700", dotClass: "bg-dot-success" },
  ended: { tokenVar: "errorEmphasis", dotClass: "bg-dot-error" },
  paused: { tokenVar: "warning", dotClass: "bg-dot-warning" },
  pending: { tokenVar: "warningEmphasis", dotClass: "bg-dot-warning" },
  draft: { tokenVar: "mutedForeground", dotClass: "bg-badge-muted-text" },
  hidden: { tokenVar: "darklink", dotClass: "bg-badge-muted-text" },
  declined: { tokenVar: "error", dotClass: "bg-dot-error" },
  cancelled: { tokenVar: "errorEmphasis", dotClass: "bg-dot-error" },
};

const DATE_PRESETS = [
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
] as const;

const SCIENTIFIC_REGEX = /[eE]/;
const DIGITS_ONLY_REGEX = /^\d+$/;
const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_CODE_REGEX = /^[A-Z]{3}$/;
const ALPHA_SYMBOL_REGEX = /^[A-Z]{2,3}$/i;

/* -------------------------------------------------------------------------- */
/*            Runtime Token Resolver for SVG/Canvas Chart Engines             */
/* -------------------------------------------------------------------------- */

function readCssToken(
  styles: CSSStyleDeclaration | null,
  varName: string,
  fallbackCssVar: string
): string {
  const val = styles?.getPropertyValue(varName)?.trim();
  return val || fallbackCssVar;
}

function snapshotChartTokens(): ResolvedChartTokens {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {
      isDark: false,
      primary: "var(--color-primary)",
      primary500: "var(--color-primary-500)",
      primary600: "var(--color-primary-600)",
      primary700: "var(--color-primary-700)",
      chart1: "var(--color-chart-1)",
      success: "var(--color-success)",
      warning: "var(--color-warning)",
      warningEmphasis: "var(--color-warning-emphasis)",
      error: "var(--color-error)",
      errorEmphasis: "var(--color-error-emphasis)",
      infoEmphasis: "var(--color-info-emphasis)",
      heading: "var(--color-heading)",
      mutedForeground: "var(--color-muted-foreground)",
      darklink: "var(--color-darklink)",
      border: "var(--color-border)",
      card: "var(--color-card)",
      surfaceSubtle: "var(--color-surface-subtle)",
    };
  }

  const root = document.documentElement;
  const styles = window.getComputedStyle(root);
  const isDark = root.classList.contains("dark");

  const primary600 = readCssToken(
    styles,
    "--color-primary-600",
    "var(--color-primary-600)"
  );

  return {
    isDark,
    primary: readCssToken(styles, "--color-primary", primary600),
    primary500: readCssToken(
      styles,
      "--color-primary-500",
      "var(--color-primary-500)"
    ),
    primary600,
    primary700: readCssToken(
      styles,
      "--color-primary-700",
      "var(--color-primary-700)"
    ),
    chart1: readCssToken(styles, "--color-chart-1", primary600),
    success: readCssToken(styles, "--color-success", "var(--color-success)"),
    warning: readCssToken(styles, "--color-warning", "var(--color-warning)"),
    warningEmphasis: readCssToken(
      styles,
      "--color-warning-emphasis",
      "var(--color-warning-emphasis)"
    ),
    error: readCssToken(styles, "--color-error", "var(--color-error)"),
    errorEmphasis: readCssToken(
      styles,
      "--color-error-emphasis",
      "var(--color-error-emphasis)"
    ),
    infoEmphasis: readCssToken(
      styles,
      "--color-info-emphasis",
      "var(--color-info-emphasis)"
    ),
    heading: readCssToken(styles, "--color-heading", "var(--color-heading)"),
    mutedForeground: readCssToken(
      styles,
      "--color-muted-foreground",
      "var(--color-muted-foreground)"
    ),
    darklink: readCssToken(styles, "--color-darklink", "var(--color-darklink)"),
    border: readCssToken(styles, "--color-border", "var(--color-border)"),
    card: readCssToken(styles, "--color-card", "var(--color-card)"),
    surfaceSubtle: readCssToken(
      styles,
      "--color-surface-subtle",
      "var(--color-surface-subtle)"
    ),
  };
}

function useResolvedChartTokens(): ResolvedChartTokens {
  const [tokens, setTokens] = useState<ResolvedChartTokens>(() =>
    snapshotChartTokens()
  );

  useEffect(() => {
    const sync = () => setTokens(snapshotChartTokens());
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });

    return () => observer.disconnect();
  }, []);

  return tokens;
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
  if (CURRENCY_CODE_REGEX.test(upper)) {
    try {
      const parts = new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: upper,
      }).formatToParts(0);
      const sym = parts.find((p) => p.type === "currency")?.value;
      if (sym) return ALPHA_SYMBOL_REGEX.test(sym) ? sym + " " : sym;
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
 * Computes gross donation amount (before fees are subtracted, excluding tips)
 * in exact micro5 (10^-5) units.
 */
function donationGrossMicro5(d: any): number {
  if (
    typeof d?.gross_amount_exact === "string" &&
    d.gross_amount_exact.trim() !== ""
  ) {
    return dollarsToMicro5(d.gross_amount_exact);
  }
  if (typeof d?.amount_exact === "string" && d.amount_exact.trim() !== "") {
    return dollarsToMicro5(d.amount_exact);
  }
  return dollarsToMicro5(
    d?.amount ?? d?.donation_amount ?? d?.gross_amount ?? d?.total ?? 0
  );
}

/**
 * Strictly computes checkout net donation in micro5 units:
 * `net = max(0, amount - (gateway_fee/100 + platform_fee/100))`
 * Zero synthetic fees are added.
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
    const grossMicro5 = donationGrossMicro5(d);
    const gatewayMicro5 = centsToMicro5(d?.gateway_fee);
    const platformMicro5 = centsToMicro5(d?.platform_fee);
    return Math.max(0, grossMicro5 - (gatewayMicro5 + platformMicro5));
  }

  if (d?.net_amount !== undefined && d?.net_amount !== null) {
    return dollarsToMicro5(d.net_amount);
  }

  return donationGrossMicro5(d);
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
    if (!DIGITS_ONLY_REGEX.test(trimmed)) return null;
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
  if (ISO_DATE_ONLY_REGEX.test(str)) {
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

/**
 * Semantic badge styling powered exclusively by `hiilbox-color-tokens`
 * (`--color-badge-*` and `--color-dot-*`), which invert automatically in `.dark`.
 */
function getCampaignStatusBadge(status: string): {
  label: string;
  icon: string;
  className: string;
  dotClass: string;
} {
  if (["published", "active", "approved"].includes(status)) {
    return {
      label: status.charAt(0).toUpperCase() + status.slice(1),
      icon: "solar:check-circle-outline",
      className: "border-primary/20 bg-badge-primary text-badge-primary-text",
      dotClass: "bg-dot-success",
    };
  }
  if (status === "funded") {
    return {
      label: "Funded",
      icon: "solar:confetti-outline",
      className: "border-success/25 bg-badge-success text-badge-success-text",
      dotClass: "bg-dot-success",
    };
  }
  if (status === "launched") {
    return {
      label: "Launched",
      icon: "solar:rocket-outline",
      className: "border-info/25 bg-badge-info text-badge-info-text",
      dotClass: "bg-dot-info",
    };
  }
  if (status === "ended") {
    return {
      label: "Ended",
      icon: "solar:close-circle-outline",
      className: "border-error/25 bg-badge-error text-badge-error-text",
      dotClass: "bg-dot-error",
    };
  }
  if (status === "paused") {
    return {
      label: "Paused",
      icon: "solar:pause-circle-outline",
      className: "border-warning/25 bg-badge-warning text-badge-warning-text",
      dotClass: "bg-dot-warning",
    };
  }
  if (status === "pending") {
    return {
      label: "Pending",
      icon: "solar:clock-circle-outline",
      className: "border-warning/25 bg-badge-warning text-badge-warning-text",
      dotClass: "bg-dot-warning",
    };
  }
  if (status === "declined" || status === "cancelled") {
    return {
      label: status === "declined" ? "Declined" : "Cancelled",
      icon: "solar:forbidden-circle-outline",
      className: "border-error/25 bg-badge-error text-badge-error-text",
      dotClass: "bg-dot-error",
    };
  }
  if (status === "completed") {
    return {
      label: "Completed",
      icon: "solar:flag-2-outline",
      className: "border-success/25 bg-badge-success text-badge-success-text",
      dotClass: "bg-dot-success",
    };
  }

  const pretty = status
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  return {
    label: pretty || "Draft",
    icon: "solar:document-text-outline",
    className: "border-border bg-badge-muted text-badge-muted-text",
    dotClass: "bg-badge-muted-text",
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

  // 2. Client Secondary Fallback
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
  const chartTokens = useResolvedChartTokens();

  const [dateRange, setDateRange] = useState(() => ({
    label: "This year",
    ...getDates("This year"),
  }));
  const [customDate, setCustomDate] = useState({ start: "", end: "" });
  const [user, setUser] = useState<User>({});

  // Hydrate cached user immediately and refresh quietly in background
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

  const handleSelectPreset = useCallback((preset: string) => {
    setDateRange({ label: preset, ...getDates(preset) });
  }, []);

  const handleApplyCustomDate = useCallback(() => {
    setCustomDate((curr) => {
      if (curr.start && curr.end) {
        const [orderedStart, orderedEnd] =
          curr.start <= curr.end
            ? [curr.start, curr.end]
            : [curr.end, curr.start];
        setDateRange({
          label: `${orderedStart} to ${orderedEnd}`,
          start: orderedStart,
          end: orderedEnd,
        });
      }
      return curr;
    });
  }, []);

  // Single-pass aggregation of exact lifetime & period metrics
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
      {
        grossMicro5: number;
        netMicro5: number;
        count: number;
        donors: Set<string>;
      }
    >();
    const periodByCamp = new Map<
      number,
      {
        grossMicro5: number;
        netMicro5: number;
        count: number;
        donors: Set<string>;
      }
    >();

    const allFundedDonorsSet = new Set<string>();
    const periodDonorsSet = new Set<string>();
    let periodNetMicro5 = 0;
    let periodDonationsCount = 0;

    for (let i = 0; i < completedDonations.length; i += 1) {
      const d = completedDonations[i];
      const cid = Number(d?.campaign_id ?? d?.campaign?.id ?? 0);
      const grossMicro5 = donationGrossMicro5(d);
      const netMicro5 = donationNetMicro5(d);
      const donorKey = resolveDonorKey(d, i);

      let life = lifetimeByCamp.get(cid);
      if (!life) {
        life = {
          grossMicro5: 0,
          netMicro5: 0,
          count: 0,
          donors: new Set<string>(),
        };
        lifetimeByCamp.set(cid, life);
      }
      life.grossMicro5 += grossMicro5;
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
        periodDonorsSet.add(donorKey);

        let per = periodByCamp.get(cid);
        if (!per) {
          per = {
            grossMicro5: 0,
            netMicro5: 0,
            count: 0,
            donors: new Set<string>(),
          };
          periodByCamp.set(cid, per);
        }
        per.grossMicro5 += grossMicro5;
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

        const fallbackServerGrossMicro5 = !hasLoadedDonations
          ? typeof c?.gross_raised_exact === "string" && c.gross_raised_exact
            ? dollarsToMicro5(c.gross_raised_exact)
            : c?.gross_raised !== undefined && c?.gross_raised !== null
              ? dollarsToMicro5(c.gross_raised)
              : c?.fund_raised !== undefined && c?.fund_raised !== null
                ? dollarsToMicro5(c.fund_raised)
                : c?.raised_amount !== undefined && c?.raised_amount !== null
                  ? dollarsToMicro5(c.raised_amount)
                  : fallbackServerNetMicro5
          : 0;

        const lifetimeGrossMicro5 = lifeAgg
          ? lifeAgg.grossMicro5
          : fallbackServerGrossMicro5;
        const lifetimeNetMicro5 = lifeAgg
          ? lifeAgg.netMicro5
          : fallbackServerNetMicro5;
        const lifetimeCount = lifeAgg
          ? lifeAgg.count
          : !hasLoadedDonations
            ? n(c?.paid_donations_count)
            : 0;
        const lifetimeDonors = lifeAgg ? lifeAgg.donors.size : 0;

        const periodCampGrossMicro5 = perAgg ? perAgg.grossMicro5 : 0;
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
          __lifetimeGrossMicro5: lifetimeGrossMicro5,
          __lifetimeNetMicro5: lifetimeNetMicro5,
          __lifetimeNetDollars: lifetimeNetDollars,
          __lifetimeCount: lifetimeCount,
          __lifetimeDonors: lifetimeDonors,
          __periodGrossMicro5: periodCampGrossMicro5,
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

    const performanceCampaigns: EnrichedCampaign[] = [...enrichedCampaigns].sort(
      (a, b) =>
        b.__lifetimeNetMicro5 - a.__lifetimeNetMicro5 ||
        b.__lifetimeGrossMicro5 - a.__lifetimeGrossMicro5 ||
        b.__lifetimeCount - a.__lifetimeCount ||
        Number(b.id || 0) - Number(a.id || 0)
    );

    const fundedCampaigns: EnrichedCampaign[] = performanceCampaigns.filter(
      (c) => c.__lifetimeCount > 0
    );

    let fundedTotalGrossMicro5 = 0;
    let fundedTotalNetMicro5 = 0;
    let fundedTotalDonations = 0;
    for (const c of fundedCampaigns) {
      fundedTotalGrossMicro5 += c.__lifetimeGrossMicro5;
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
      periodDonorsCount: periodDonorsSet.size,
      totalLifetimeNetMicro5,
      totalGoalAmount,
      activeCount,
      overallProgress,
      fundedCampaigns,
      fundedTotals: {
        grossMicro5: fundedTotalGrossMicro5,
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

  const mainAreaOptions: any = useMemo(
    () => ({
      chart: {
        fontFamily: "inherit",
        foreColor: chartTokens.mutedForeground,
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
          shade: chartTokens.isDark ? "dark" : "light",
          type: "vertical",
          opacityFrom: 0.4,
          opacityTo: 0.05,
          stops: [0, 100],
        },
      },
      colors: [chartTokens.chart1],
      markers: {
        size: 5,
        strokeColors: chartTokens.card,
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
        borderColor: chartTokens.border,
        strokeDashArray: 4,
        yaxis: { lines: { show: true } },
      },
      tooltip: {
        theme: chartTokens.isDark ? "dark" : "light",
        y: {
          formatter: (val: number) =>
            formatMicro5(dollarsToMicro5(val), code),
        },
      },
    }),
    [chartTokens, computed.chartLabels, code]
  );

  const statusOptions: any = useMemo(
    () => ({
      labels: computed.statusCounts.map(([st]) =>
        st.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())
      ),
      colors: computed.statusCounts.map(([st]) => {
        const meta = STATUS_TOKEN_META[st];
        return meta ? chartTokens[meta.tokenVar] : chartTokens.mutedForeground;
      }),
      chart: {
        fontFamily: "inherit",
        foreColor: chartTokens.mutedForeground,
      },
      legend: { show: false },
      dataLabels: { enabled: false },
      stroke: { width: 2, colors: [chartTokens.card] },
      plotOptions: {
        pie: {
          donut: {
            size: "70%",
            labels: {
              show: true,
              name: {
                show: true,
                fontSize: "12px",
                color: chartTokens.mutedForeground,
              },
              value: {
                show: true,
                fontSize: "24px",
                fontWeight: 700,
                color: chartTokens.heading,
              },
              total: {
                show: true,
                label: "Campaigns",
                fontSize: "12px",
                color: chartTokens.mutedForeground,
                formatter: () => String(liveCampaigns.length),
              },
            },
          },
        },
      },
      tooltip: {
        theme: chartTokens.isDark ? "dark" : "light",
      },
    }),
    [computed.statusCounts, chartTokens, liveCampaigns.length]
  );

  const progressOptions: any = useMemo(
    () => ({
      chart: {
        fontFamily: "inherit",
        foreColor: chartTokens.mutedForeground,
      },
      plotOptions: {
        radialBar: {
          hollow: { size: "68%" },
          track: {
            background: chartTokens.border,
            opacity: chartTokens.isDark ? 0.35 : 0.45,
          },
          dataLabels: {
            name: {
              show: true,
              offsetY: 20,
              fontSize: "13px",
              color: chartTokens.mutedForeground,
            },
            value: {
              fontSize: "28px",
              fontWeight: 700,
              offsetY: -16,
              color: chartTokens.heading,
              formatter: (v: number) => `${Math.round(v)}%`,
            },
          },
        },
      },
      stroke: { lineCap: "round" },
      labels: ["Funded"],
      colors: [chartTokens.primary],
    }),
    [chartTokens]
  );

  return (
    <div className="min-h-screen space-y-6 pb-10 text-foreground">
      {/* Header Bar */}
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
              Welcome back, {name}
            </h1>
            {isValidating && !loading ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-badge-primary px-2.5 py-0.5 text-xs font-semibold text-badge-primary-text">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-dot-success" />
                Syncing
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Your campaign snapshot, net settlement totals, and goal progress for{" "}
            <span className="font-semibold text-foreground">
              {dateRange.label}
            </span>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Date Filter Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="h-10 rounded-full border-border bg-card px-5 text-sm font-medium text-foreground shadow-[0_1px_2px_var(--color-shadow-light)] transition-colors hover:bg-surface-subtle dark:hover:bg-dark/60"
              >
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
              className="w-[290px] rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-[0_12px_28px_var(--color-shadow-md)]"
            >
              <div className="max-h-60 overflow-y-auto">
                {DATE_PRESETS.map((preset) => (
                  <DropdownMenuItem
                    key={preset}
                    onClick={() => handleSelectPreset(preset)}
                    className={`mb-1 cursor-pointer rounded-lg px-3 py-2 text-sm transition-colors ${
                      dateRange.label === preset
                        ? "bg-badge-primary font-semibold text-badge-primary-text"
                        : "text-foreground hover:bg-surface-subtle dark:hover:bg-dark/50"
                    }`}
                  >
                    {preset}
                  </DropdownMenuItem>
                ))}
              </div>

              <div className="mt-1 border-t border-border px-3 py-3">
                <p className="mb-2 text-xs font-semibold text-muted-foreground">
                  Custom date range
                </p>
                <div className="mb-3 flex items-center gap-2">
                  <input
                    type="date"
                    className="w-full rounded-md border border-border bg-surface-subtle px-2 py-1.5 text-base text-foreground outline-none transition-colors focus:border-primary sm:text-xs dark:bg-dark/60"
                    value={customDate.start}
                    onChange={(e) =>
                      setCustomDate((prev) => ({
                        ...prev,
                        start: e.target.value,
                      }))
                    }
                  />
                  <span className="text-xs text-muted-foreground">to</span>
                  <input
                    type="date"
                    className="w-full rounded-md border border-border bg-surface-subtle px-2 py-1.5 text-base text-foreground outline-none transition-colors focus:border-primary sm:text-xs dark:bg-dark/60"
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
                  className="h-8 w-full rounded-lg bg-primary text-xs font-semibold text-white hover:bg-primary-hover"
                  disabled={!customDate.start || !customDate.end}
                  onClick={handleApplyCustomDate}
                >
                  Apply range
                </Button>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            asChild
            className="h-10 rounded-full bg-primary px-6 text-sm font-semibold text-white shadow-[0_2px_8px_var(--color-shadow-light)] transition-colors hover:bg-primary-hover"
          >
            <Link href="/create-campaign">
              <Icon
                icon="solar:add-circle-line-duotone"
                className="mr-2"
                height={18}
              />
              New Campaign
            </Link>
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-error/30 bg-badge-error px-4 py-3 text-sm font-medium text-badge-error-text">
          {error}
        </div>
      ) : null}

      {/* Top Row: White Campaign Impact Card + 3 Chart-Free KPI Cards */}
      <div className="grid grid-cols-12 gap-5">
        {/* Card 1: Campaign Impact (White bg in light mode, clear graphic, token text & icons) */}
        <CardBox className="relative col-span-12 flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] lg:col-span-5 xl:col-span-4">
          {/* Soft brand accent stage behind graphic so artwork pops on white */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-10 -end-10 h-48 w-48 rounded-full bg-primary-soft dark:bg-lightprimary"
          />

          <div className="relative z-10 max-w-[62%] sm:max-w-[65%] lg:max-w-[60%]">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-lightprimary px-3 py-1 text-xs font-semibold text-primary">
              <Icon icon="solar:flag-2-line-duotone" height={16} />
              <span>Campaign Impact</span>
            </div>
            <h2 className="text-lg font-bold leading-snug text-heading sm:text-xl">
              Portfolio snapshot
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
              Track total campaigns launched and live active fundraisers.
            </p>
          </div>

          <div className="relative z-10 mt-5 flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-subtle/95 px-3.5 py-2.5 backdrop-blur-sm dark:bg-dark/65">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-lightprimary text-primary">
                <Icon icon="solar:folder-with-files-line-duotone" height={18} />
              </span>
              <div>
                <p className="text-lg font-bold leading-none text-heading tabular-nums">
                  {loading ? "…" : liveCampaigns.length}
                </p>
                <span className="mt-1 block text-[11px] font-medium text-muted-foreground">
                  Campaigns
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-xl border border-primary/20 bg-badge-primary/95 px-3.5 py-2.5 backdrop-blur-sm">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-badge-primary-text">
                <Icon icon="solar:bolt-circle-line-duotone" height={18} />
              </span>
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-lg font-bold leading-none text-badge-primary-text tabular-nums">
                    {loading ? "…" : computed.activeCount}
                  </p>
                  <span className="h-2 w-2 rounded-full bg-dot-success" />
                </div>
                <span className="mt-1 block text-[11px] font-semibold text-badge-primary-text">
                  Active
                </span>
              </div>
            </div>
          </div>

          <Image
            src="/images/backgrounds/make-social-media.png"
            alt="Fundraising impact illustration"
            width={240}
            height={168}
            className="pointer-events-none absolute end-2 bottom-2 z-[1] h-auto w-[124px] object-contain opacity-95 sm:end-4 sm:bottom-3 sm:w-[164px] lg:w-[126px] xl:w-[138px] 2xl:w-[162px] dark:opacity-90"
          />
        </CardBox>

        {/* Cards 2–4: Clean Chart-Free KPI Cards (Matching Admin Dashboard Pattern) */}
        <div className="col-span-12 grid grid-cols-1 gap-5 sm:grid-cols-3 lg:col-span-7 xl:col-span-8">
          {/* KPI 1: Net Raised (Selected Period) */}
          <CardBox className="flex h-full flex-col justify-between rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-semibold text-muted-foreground">
                Net Raised
              </p>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-badge-primary text-badge-primary-text">
                <Icon icon="solar:wallet-money-line-duotone" height={22} />
              </span>
            </div>

            <div className="my-3">
              <p className="text-2xl font-bold tracking-tight text-heading tabular-nums xl:text-[22px] 2xl:text-[26px]">
                {loading ? "…" : formatMicro5(computed.periodNetMicro5, code)}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
              <span>Lifetime net</span>
              <strong className="font-semibold text-foreground tabular-nums">
                {loading
                  ? "…"
                  : formatMicro5(computed.totalLifetimeNetMicro5, code)}
              </strong>
            </div>
          </CardBox>

          {/* KPI 2: Completed Donations (Selected Period) */}
          <CardBox className="flex h-full flex-col justify-between rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-semibold text-muted-foreground">
                Donations
              </p>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-badge-info text-badge-info-text">
                <Icon icon="solar:hand-money-line-duotone" height={22} />
              </span>
            </div>

            <div className="my-3">
              <p className="text-2xl font-bold tracking-tight text-heading tabular-nums xl:text-[22px] 2xl:text-[26px]">
                {loading
                  ? "…"
                  : computed.periodDonationsCount.toLocaleString()}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
              <span>Unique donors</span>
              <strong className="font-semibold text-foreground tabular-nums">
                {loading ? "…" : computed.periodDonorsCount.toLocaleString()}
              </strong>
            </div>
          </CardBox>

          {/* KPI 3: Goal Progress */}
          <CardBox className="flex h-full flex-col justify-between rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-semibold text-muted-foreground">
                Goal Progress
              </p>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-badge-warning text-badge-warning-text">
                <Icon icon="solar:chart-2-line-duotone" height={22} />
              </span>
            </div>

            <div className="my-3">
              <p className="text-2xl font-bold tracking-tight text-heading tabular-nums xl:text-[22px] 2xl:text-[26px]">
                {loading ? "…" : `${computed.overallProgress.toFixed(1)}%`}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
              <span>Combined goal</span>
              <strong className="font-semibold text-foreground tabular-nums">
                {loading
                  ? "…"
                  : computed.totalGoalAmount > 0
                    ? formatGoalMoney(computed.totalGoalAmount, code)
                    : "Open goal"}
              </strong>
            </div>
          </CardBox>
        </div>
      </div>

      {/* Main Net Donations Area Chart */}
      <CardBox className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] sm:p-7">
        <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-lg font-bold text-heading sm:text-xl">
              Donations Overview
            </h2>
            <div className="mt-1 flex flex-wrap items-baseline gap-3">
              <p className="text-2xl font-bold tracking-tight text-heading tabular-nums sm:text-3xl">
                {loading ? "…" : formatMicro5(computed.periodNetMicro5, code)}
              </p>
              <span className="text-sm text-muted-foreground">
                Net raised across your campaigns ({dateRange.label})
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-3 py-1.5 text-xs font-medium text-muted-foreground dark:bg-dark/50">
              <span className="h-2 w-2 rounded-full bg-primary" />
              <strong className="font-semibold text-foreground tabular-nums">
                {loading
                  ? "…"
                  : computed.periodDonationsCount.toLocaleString()}
              </strong>{" "}
              completed
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-3 py-1.5 text-xs font-medium text-muted-foreground dark:bg-dark/50">
              <Icon
                icon="solar:users-group-rounded-line-duotone"
                className="text-primary"
                height={15}
              />
              <strong className="font-semibold text-foreground tabular-nums">
                {loading ? "…" : computed.periodDonorsCount.toLocaleString()}
              </strong>{" "}
              donors
            </span>
          </div>
        </div>

        <div className="min-h-[320px]">
          {loading ? (
            <div className="flex h-[320px] items-center justify-center rounded-xl bg-surface-subtle text-sm text-muted-foreground dark:bg-dark/35">
              Loading donations chart…
            </div>
          ) : (
            <div className="-ml-3">
              <Chart
                options={mainAreaOptions}
                series={[{ name: "Net Raised", data: computed.chartNetSeries }]}
                type="area"
                height="320px"
                width="100%"
              />
            </div>
          )}
        </div>
      </CardBox>

      {/* Mid Section: Funding by Campaign Table & Overall Progress Radial */}
      <div className="grid grid-cols-12 gap-6">
        <CardBox className="col-span-12 flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card p-0 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-5 sm:px-7">
            <div>
              <h2 className="text-lg font-bold text-heading sm:text-xl">
                Funding by Campaign
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Total donations (before fees), lifetime net donations, completed
                count, and unique donors per funded campaign.
              </p>
            </div>
            <Button
              asChild
              variant="outline"
              className="h-9 shrink-0 rounded-full border-border bg-card text-foreground hover:bg-surface-subtle dark:hover:bg-dark/60"
            >
              <Link href="/dashboard/campaigns">View All</Link>
            </Button>
          </div>

          <SimpleBar className="max-h-[430px] flex-grow">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-surface-subtle dark:bg-dark/50">
                  <TableRow className="border-b border-border">
                    <TableHead className="px-6 py-3.5 text-xs font-semibold text-muted-foreground sm:px-7">
                      Campaign
                    </TableHead>
                    <TableHead className="px-4 py-3.5 text-right text-xs font-semibold whitespace-nowrap text-muted-foreground">
                      Total donations
                    </TableHead>
                    <TableHead className="px-4 py-3.5 text-right text-xs font-semibold whitespace-nowrap text-muted-foreground">
                      Net donations
                    </TableHead>
                    <TableHead className="px-4 py-3.5 text-right text-xs font-semibold text-muted-foreground">
                      Donations
                    </TableHead>
                    <TableHead className="px-6 py-3.5 text-right text-xs font-semibold text-muted-foreground sm:px-7">
                      Donors
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody className="divide-y divide-border">
                  {loading && computed.fundedCampaigns.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-12 text-center text-sm text-muted-foreground"
                      >
                        Loading campaign funding…
                      </TableCell>
                    </TableRow>
                  ) : computed.fundedCampaigns.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-14 text-center text-sm text-muted-foreground"
                      >
                        No campaigns have received completed donations yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    <>
                      {computed.fundedCampaigns.map((c, index) => {
                        const imgUrl = getSafeCampaignImage(c);
                        return (
                          <TableRow
                            key={c.id || index}
                            className="border-0 transition-colors hover:bg-surface-subtle/70 dark:hover:bg-dark/35"
                          >
                            <TableCell className="px-6 py-4 sm:px-7">
                              <div className="flex min-w-[190px] items-center gap-3.5">
                                {imgUrl ? (
                                  <img
                                    src={imgUrl}
                                    alt=""
                                    className="h-10 w-10 shrink-0 rounded-lg border border-border object-cover"
                                  />
                                ) : (
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-subtle text-muted-foreground dark:bg-dark/60">
                                    <Icon
                                      icon="solar:gallery-bold"
                                      className="text-lg"
                                    />
                                  </div>
                                )}
                                <Link
                                  href={`/dashboard/campaigns/${c.id}/overview`}
                                  className="line-clamp-1 text-sm font-semibold text-foreground transition-colors hover:text-link"
                                  title={String(c.title || `Campaign #${c.id}`)}
                                >
                                  {c.title || `Campaign #${c.id}`}
                                </Link>
                              </div>
                            </TableCell>

                            <TableCell className="px-4 py-4 text-right text-sm font-medium whitespace-nowrap text-foreground tabular-nums">
                              {formatMicro5(c.__lifetimeGrossMicro5, code)}
                            </TableCell>

                            <TableCell className="px-4 py-4 text-right text-sm font-semibold whitespace-nowrap text-foreground tabular-nums">
                              {formatMicro5(c.__lifetimeNetMicro5, code)}
                            </TableCell>

                            <TableCell className="px-4 py-4 text-right text-sm text-muted-foreground tabular-nums">
                              {c.__lifetimeCount.toLocaleString()}
                            </TableCell>

                            <TableCell className="px-6 py-4 text-right text-sm text-muted-foreground tabular-nums sm:px-7">
                              {c.__lifetimeDonors.toLocaleString()}
                            </TableCell>
                          </TableRow>
                        );
                      })}

                      {/* Totals Summary Row */}
                      <TableRow className="border-t-2 border-border bg-surface-subtle hover:bg-surface-subtle dark:bg-dark/60 dark:hover:bg-dark/60">
                        <TableCell className="px-6 py-4 text-xs font-semibold text-muted-foreground sm:px-7">
                          Total ({computed.fundedCampaigns.length} funded)
                        </TableCell>
                        <TableCell
                          className="px-4 py-4 text-right text-sm font-bold whitespace-nowrap text-heading tabular-nums"
                          title="Gross donations total before fees"
                        >
                          {formatMicro5(computed.fundedTotals.grossMicro5, code)}
                        </TableCell>
                        <TableCell
                          className="px-4 py-4 text-right text-sm font-bold whitespace-nowrap text-link tabular-nums"
                          title="Net donations total after fees"
                        >
                          {formatMicro5(computed.fundedTotals.netMicro5, code)}
                        </TableCell>
                        <TableCell className="px-4 py-4 text-right text-sm font-bold text-heading tabular-nums">
                          {computed.fundedTotals.donations.toLocaleString()}
                        </TableCell>
                        <TableCell
                          className="px-6 py-4 text-right text-sm font-bold text-heading tabular-nums sm:px-7"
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

        <CardBox className="col-span-12 flex flex-col justify-between rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] sm:p-7 lg:col-span-4">
          <div>
            <h2 className="text-lg font-bold text-heading sm:text-xl">
              Overall Progress
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Lifetime net raised compared against your combined campaign goals.
            </p>
          </div>

          <div className="my-4 min-h-[260px]">
            {loading ? (
              <div className="flex h-[260px] items-center justify-center text-sm text-muted-foreground">
                Calculating progress…
              </div>
            ) : (
              <Chart
                options={progressOptions}
                series={[Number(computed.overallProgress.toFixed(1))]}
                type="radialBar"
                height={265}
              />
            )}
          </div>

          <div className="mt-auto space-y-2.5 border-t border-border pt-4">
            <div className="flex items-center justify-between rounded-xl bg-surface-subtle px-3.5 py-2.5 text-sm dark:bg-dark/50">
              <span className="font-medium text-muted-foreground">
                Total Net Raised
              </span>
              <strong className="text-sm font-bold text-heading tabular-nums sm:text-base">
                {loading
                  ? "…"
                  : formatMicro5(computed.totalLifetimeNetMicro5, code)}
              </strong>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-surface-subtle px-3.5 py-2.5 text-sm dark:bg-dark/50">
              <span className="font-medium text-muted-foreground">
                Combined Goal
              </span>
              <strong className="text-sm font-bold text-heading tabular-nums sm:text-base">
                {loading
                  ? "…"
                  : formatGoalMoney(computed.totalGoalAmount, code)}
              </strong>
            </div>
          </div>
        </CardBox>
      </div>

      {/* Bottom Section: Campaign Status Breakdown & Campaign Performance Table */}
      <div className="grid grid-cols-12 gap-6">
        <CardBox className="col-span-12 flex flex-col justify-between rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] sm:p-7 lg:col-span-4">
          <div>
            <h2 className="text-lg font-bold text-heading sm:text-xl">
              Campaign Status
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Lifecycle distribution across your campaigns.
            </p>
          </div>

          {computed.statusCounts.length > 0 ? (
            <>
              <div className="my-4">
                <Chart
                  options={statusOptions}
                  series={computed.statusCounts.map(([, count]) => count)}
                  type="donut"
                  height={250}
                />
              </div>

              <div className="mt-auto space-y-2 border-t border-border pt-4">
                {computed.statusCounts.map(([st, count]) => {
                  const badge = getCampaignStatusBadge(st);
                  return (
                    <div
                      key={st}
                      className="flex items-center justify-between text-sm"
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-foreground">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${badge.dotClass}`}
                        />
                        {badge.label}
                      </span>
                      <span className="font-bold text-heading tabular-nums">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="my-auto py-14 text-center text-sm text-muted-foreground">
              {loading ? "Loading status breakdown…" : "No campaigns yet."}
            </div>
          )}
        </CardBox>

        <CardBox className="col-span-12 flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card p-0 text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-5 sm:px-7">
            <div>
              <h2 className="text-lg font-bold text-heading sm:text-xl">
                Campaign Performance
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Individual goal progress, net settlement amounts, and current
                approval state.
              </p>
            </div>
            <span className="rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-semibold text-muted-foreground dark:bg-dark/50">
              {liveCampaigns.length}{" "}
              {liveCampaigns.length === 1 ? "campaign" : "campaigns"}
            </span>
          </div>

          <SimpleBar className="max-h-[460px] flex-grow">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-surface-subtle dark:bg-dark/50">
                  <TableRow className="border-b border-border">
                    <TableHead className="px-6 py-3.5 text-xs font-semibold text-muted-foreground sm:px-7">
                      Campaign
                    </TableHead>
                    <TableHead className="px-4 py-3.5 text-xs font-semibold text-muted-foreground">
                      Goal progress
                    </TableHead>
                    <TableHead className="px-6 py-3.5 text-right text-xs font-semibold text-muted-foreground sm:px-7">
                      Status
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody className="divide-y divide-border">
                  {loading && computed.performanceCampaigns.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={3}
                        className="py-12 text-center text-sm text-muted-foreground"
                      >
                        Loading campaigns…
                      </TableCell>
                    </TableRow>
                  ) : computed.performanceCampaigns.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={3}
                        className="py-14 text-center text-sm text-muted-foreground"
                      >
                        No campaigns found. Click{" "}
                        <Link
                          href="/create-campaign"
                          className="font-semibold text-link hover:underline"
                        >
                          New Campaign
                        </Link>{" "}
                        to get started.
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
                          className="border-0 transition-colors hover:bg-surface-subtle/70 dark:hover:bg-dark/35"
                        >
                          <TableCell className="px-6 py-4 sm:px-7">
                            <div className="flex items-center gap-3.5">
                              {imgUrl ? (
                                <img
                                  src={imgUrl}
                                  alt=""
                                  className="h-12 w-12 shrink-0 rounded-xl border border-border object-cover"
                                />
                              ) : (
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-subtle text-muted-foreground dark:bg-dark/60">
                                  <Icon
                                    icon="solar:gallery-bold"
                                    className="text-xl"
                                  />
                                </div>
                              )}
                              <div className="max-w-[240px] min-w-0">
                                <Link
                                  href={`/dashboard/campaigns/${c.id}/overview`}
                                  className="block truncate text-sm font-bold text-heading transition-colors hover:text-link"
                                  title={String(c.title || `Campaign #${c.id}`)}
                                >
                                  {c.title || `Campaign #${c.id}`}
                                </Link>
                                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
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

                          <TableCell className="min-w-[210px] px-4 py-4">
                            <div className="mb-2 flex items-baseline justify-between gap-2">
                              <span className="text-sm font-bold text-heading tabular-nums">
                                {formatMicro5(netMicro5, code)}
                              </span>
                              {hasGoal && g > 0 ? (
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  of {formatGoalMoney(g, code)} (
                                  {pct.toFixed(0)}%)
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  Open goal
                                </span>
                              )}
                            </div>
                            <Progress
                              value={hasGoal && g > 0 ? pct : 100}
                              variant={progressColor as any}
                              className="h-1.5 bg-surface-subtle dark:bg-dark/60"
                            />
                          </TableCell>

                          <TableCell className="px-6 py-4 text-right sm:px-7">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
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