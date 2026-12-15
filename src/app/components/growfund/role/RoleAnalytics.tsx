"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import CardBox from "@/app/components/shared/CardBox";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import {
  dashboardRole,
  savedDashboardUser,
  type DashboardRole,
} from "@/lib/dashboard/roles";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

const USD_SIGN = String.fromCharCode(36);

const COMPLETED_STATUS_SET = new Set([
  "paid",
  "completed",
  "complete",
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

const EXCLUDED_STATUS_SET = new Set(["trash", "trashed"]);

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

interface AnalyticsMetricsView {
  totalDonation: number;
  netDonation: number;
  netDonationMicro5: number;
  hasExactNet: boolean;
  averageDonation: number;
  totalDonors: number;
  totalDonationsCount: number;
}

interface RevenuePointView {
  label: string;
  grossValue: number;
  netValue: number | null;
}

interface DonorOverTimePointView {
  label: string;
  firstTime: number;
  recurring: number;
  total: number;
}

interface TopCampaignItemView {
  id: string;
  title: string;
  hasGoal: boolean;
  goal: number;
  grossRaised: number;
  netRaisedMicro5: number | null;
  donorsCount: number;
  donationsCount: number;
}

interface TopDonorItemView {
  key: string;
  name: string;
  email: string;
  grossTotal: number;
  netTotalMicro5: number | null;
  count: number;
}

interface RecentContributionItemView {
  key: string;
  donorName: string;
  campaignTitle: string;
  dateLabel: string;
  grossAmount: number;
  netAmountMicro5: number;
  hasExactNet: boolean;
  status: string;
}

interface BreakdownRowView {
  date: string;
  donors: number;
  totalContributions: number;
  netPayout: number;
  netPayoutMicro5: number;
  hasExactNet: boolean;
}

interface NormalizedAnalyticsView {
  metrics: AnalyticsMetricsView;
  revenueChart: RevenuePointView[];
  donorOverTime: DonorOverTimePointView[];
  topCampaigns: TopCampaignItemView[];
  topDonors: TopDonorItemView[];
  recentDonations: RecentContributionItemView[];
  revenueBreakdown: BreakdownRowView[];
}

interface ClientIntervalBucket {
  label: string;
  donorOverTimeLabel: string;
  startKey: string;
  endKey: string;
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

function centsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 3);
}

function micro5ToNumber(micro5: number): number {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return Number(String(whole) + "." + frac);
}

function formatMoney(v: number): string {
  const safe = Number.isFinite(v) ? v : 0;
  return (
    USD_SIGN +
    safe.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function formatMicro5Money(micro5: number): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return USD_SIGN + whole.toLocaleString("en-US") + "." + frac;
}

/* -------------------------------------------------------------------------- */
/*                         Data & Identity Helpers                            */
/* -------------------------------------------------------------------------- */

function parseJsonObj(raw: unknown): Record<string, any> | null {
  let current: unknown = raw;
  for (let depth = 0; depth < 2; depth += 1) {
    if (typeof current !== "string") break;
    const trimmed = current.trim();
    if (!trimmed || (!trimmed.startsWith("{") && !trimmed.startsWith('"'))) {
      break;
    }
    try {
      current = JSON.parse(trimmed);
    } catch {
      break;
    }
  }
  return current && typeof current === "object" && !Array.isArray(current)
    ? (current as Record<string, any>)
    : null;
}

function cleanText(val: unknown): string {
  if (val === null || val === undefined) return "";
  const trimmed = String(val).trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "null" || lower === "undefined") return "";
  return trimmed;
}

function isTruthyFlag(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === "string") {
    const lower = val.trim().toLowerCase();
    return lower === "1" || lower === "true" || lower === "yes";
  }
  return false;
}

function isPlaceholderName(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    !lower ||
    lower === "anonymous" ||
    lower === "guest" ||
    lower === "guest donor" ||
    lower === "unknown" ||
    lower === "unknown donor" ||
    lower === "—" ||
    lower === "-"
  );
}

function isAnonymousFlag(r: any): boolean {
  return isTruthyFlag(r?.is_anonymous ?? r?.anonymous);
}

function parsePositiveInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") {
    return null;
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return null;
  const n = Number(str);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function normalizeValidEmail(raw: unknown): string | null {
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

function rowsFromPayload(v: any): any[] {
  if (Array.isArray(v)) return v;
  if (Array.isArray(v?.data?.results)) return v.data.results;
  if (Array.isArray(v?.data)) return v.data;
  if (Array.isArray(v?.data?.data)) return v.data.data;
  if (Array.isArray(v?.donations)) return v.donations;
  if (Array.isArray(v?.campaigns)) return v.campaigns;
  if (Array.isArray(v?.paginated?.results)) return v.paginated.results;
  if (Array.isArray(v?.results)) return v.results;
  return [];
}

function first(r: any, ...keys: string[]) {
  for (const k of keys) {
    const parts = k.split(".");
    let v = r;
    for (const p of parts) {
      if (typeof v === "string" && v.trim().startsWith("{")) {
        v = parseJsonObj(v);
      }
      v = v?.[p];
    }
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return v;
    }
  }
  return undefined;
}

function num(r: any, ...keys: string[]): number {
  const v = Number(first(r, ...keys));
  return Number.isFinite(v) ? v : 0;
}

function metricNumber(rawMetric: any): number {
  if (rawMetric === null || rawMetric === undefined) return 0;
  if (typeof rawMetric === "number") {
    return Number.isFinite(rawMetric) ? rawMetric : 0;
  }
  if (typeof rawMetric === "string") {
    const n = Number(rawMetric.replace(/[^0-9.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  if (typeof rawMetric === "object") {
    const candidate =
      rawMetric.amount ??
      rawMetric.value ??
      rawMetric.total ??
      rawMetric.count ??
      0;
    const n = Number(candidate);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function donationId(r: any): string {
  return String(first(r, "id", "donation_id", "uid") ?? "").trim();
}

function donationAmountMicro5(r: any): number {
  return dollarsToMicro5(
    first(r, "amount", "donation_amount", "total", "gross_amount", "order_total")
  );
}

/**
 * Exact 5-decimal net calculation (`amount - (gateway_fee + platform_fee)`):
 * 1. Uses `net_amount_exact` when provided by D1.
 * 2. Uses `gateway_fee` + `platform_fee` in minor units (never `processing_fee`).
 * 3. Falls back to `[GFCM fees]` in `notes` (major units) on raw WP rows.
 */
function resolveDonationNet(r: any): { micro5: number; hasExact: boolean } {
  if (
    typeof r?.net_amount_exact === "string" &&
    r.net_amount_exact.trim() !== ""
  ) {
    return { micro5: dollarsToMicro5(r.net_amount_exact), hasExact: true };
  }

  const hasDirectFeeCols =
    (r?.gateway_fee !== undefined && r?.gateway_fee !== null) ||
    (r?.platform_fee !== undefined && r?.platform_fee !== null);

  if (hasDirectFeeCols) {
    const grossMicro5 = donationAmountMicro5(r);
    const gatewayMicro5 = centsToMicro5(r?.gateway_fee ?? 0);
    const platformMicro5 = centsToMicro5(r?.platform_fee ?? 0);
    return {
      micro5: Math.max(0, grossMicro5 - (gatewayMicro5 + platformMicro5)),
      hasExact: true,
    };
  }

  const notes = typeof r?.notes === "string" ? r.notes : "";
  if (notes && notes.includes("[GFCM fees]")) {
    const grossMicro5 = donationAmountMicro5(r);
    const gwMatch = notes.match(
      /Total Gateway Fee:\s*\$([0-9]+(?:\.[0-9]+)?)/i
    );
    const pfMatch = notes.match(/Platform Fee:\s*\$([0-9]+(?:\.[0-9]+)?)/i);
    const gwMicro5 = gwMatch ? dollarsToMicro5(gwMatch[1]) : 0;
    const pfMicro5 = pfMatch ? dollarsToMicro5(pfMatch[1]) : 0;
    return {
      micro5: Math.max(0, grossMicro5 - (gwMicro5 + pfMicro5)),
      hasExact: true,
    };
  }

  const direct = first(
    r,
    "net_amount",
    "amount_after_fees",
    "net",
    "net_donation"
  );
  if (direct !== undefined && direct !== null && String(direct).trim() !== "") {
    return { micro5: dollarsToMicro5(direct), hasExact: false };
  }

  return { micro5: donationAmountMicro5(r), hasExact: false };
}

/**
 * Primary donation `status` takes priority over `payment_status`.
 */
function isCompletedDonation(r: any): boolean {
  if (!r || typeof r !== "object") return false;
  if (r?.is_trashed === true || r?.is_deleted === true) return false;

  const rawStatus = String(first(r, "status", "donation_status") ?? "")
    .trim()
    .toLowerCase();
  const payStatus = String(first(r, "payment_status", "order_status") ?? "")
    .trim()
    .toLowerCase();

  if (
    EXCLUDED_STATUS_SET.has(rawStatus) ||
    EXCLUDED_STATUS_SET.has(payStatus)
  ) {
    return false;
  }

  if (rawStatus) {
    if (NON_COMPLETED_STATUS_SET.has(rawStatus)) return false;
    if (COMPLETED_STATUS_SET.has(rawStatus)) return true;
  }

  if (payStatus) {
    if (NON_COMPLETED_STATUS_SET.has(payStatus)) return false;
    if (COMPLETED_STATUS_SET.has(payStatus)) return true;
  }

  return false;
}

function extractYmd(raw: unknown): string | null {
  if (!raw) return null;
  const str = String(raw).trim();
  const m = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

function donationDateRaw(r: any): string {
  return String(
    first(
      r,
      "created_at",
      "date_created",
      "date",
      "created",
      "paid_at",
      "completed_at"
    ) ?? ""
  ).trim();
}

function formatDateLabel(raw: string): string {
  if (!raw) return "—";
  const ymd = extractYmd(raw);
  if (ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    }
  }
  return raw;
}

function campaignIdOf(r: any): number {
  const parsedCamp = parseJsonObj(r?.campaign);
  const raw =
    r?.campaign_id ?? parsedCamp?.id ?? r?.campaign?.id ?? r?.fund_id ?? 0;
  return parsePositiveInt(raw) ?? 0;
}

function campaignTitleOf(r: any): string {
  const parsedCamp = parseJsonObj(r?.campaign);
  return cleanText(
    parsedCamp?.title ??
      r?.campaign?.title ??
      r?.campaign_title ??
      r?.campaign_name ??
      r?.fund_title ??
      ""
  );
}

/**
 * Strictly checks `campaign.fundraiser` / `campaign.fundraiser_id` (matching `_owned.ts`).
 * Never falls back to `author` / `created_by`.
 */
function isStrictFundraiserCampaign(campaign: any, userId: number): boolean {
  if (!campaign || !Number.isSafeInteger(userId) || userId <= 0) return false;
  const st = String(campaign?.status ?? "").trim().toLowerCase();
  if (EXCLUDED_STATUS_SET.has(st)) return false;

  const parsedFundraiser = parseJsonObj(campaign?.fundraiser);
  const candidates = [
    campaign?.fundraiser,
    campaign?.fundraiser_id,
    parsedFundraiser?.id,
    parsedFundraiser?.ID,
    parsedFundraiser?.user_id,
    parsedFundraiser?.fundraiser_id,
  ];

  for (const c of candidates) {
    const id = parsePositiveInt(c);
    if (id !== null && id === userId) return true;
  }
  return false;
}

function resolveDonorName(r: any, isAdmin: boolean): string {
  if (!isAdmin && isAnonymousFlag(r)) {
    return "Anonymous";
  }

  const d = parseJsonObj(r?.donor) ?? parseJsonObj(r?.user) ?? {};
  const dFirst = cleanText(d.first_name);
  const dLast = cleanText(d.last_name);
  const combinedDonor = [dFirst, dLast]
    .filter((part) => part && !isPlaceholderName(part))
    .join(" ")
    .trim();
  if (combinedDonor) return combinedDonor;

  for (const candidate of [d.display_name, d.full_name, d.name]) {
    const cleaned = cleanText(candidate);
    if (cleaned && !isPlaceholderName(cleaned)) return cleaned;
  }

  const rFirst = cleanText(r?.donor_first_name ?? r?.first_name);
  const rLast = cleanText(r?.donor_last_name ?? r?.last_name);
  const combinedRow = [rFirst, rLast]
    .filter((part) => part && !isPlaceholderName(part))
    .join(" ")
    .trim();
  if (combinedRow) return combinedRow;

  for (const candidate of [
    d.username,
    d.email,
    d.user_email,
    r?.donor_email,
    r?.email,
  ]) {
    const cleaned = cleanText(candidate);
    if (cleaned) return cleaned;
  }

  return isAnonymousFlag(r) ? "Anonymous" : "Guest";
}

/* -------------------------------------------------------------------------- */
/*       Pre-Grouped WP & D1 Payload Parser + Raw Donations Fallback          */
/* -------------------------------------------------------------------------- */

function hasPreGroupedSections(payload: any): boolean {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return false;
  }
  return Boolean(
    payload.metrics ||
      Array.isArray(payload.revenue_breakdown) ||
      Array.isArray(payload["revenue-breakdown"]) ||
      Array.isArray(payload.revenue_chart) ||
      Array.isArray(payload["revenue-chart"])
  );
}

function parsePreGroupedPayload(
  payload: Record<string, any>,
  isAdmin: boolean
): NormalizedAnalyticsView {
  const m = payload.metrics ?? {};
  const rawRevenueChart: any[] =
    payload.revenue_chart ?? payload["revenue-chart"] ?? [];
  const rawBreakdown: any[] =
    payload.revenue_breakdown ?? payload["revenue-breakdown"] ?? [];
  const rawDonorOverTime: any[] =
    payload.donor_over_time ?? payload["donor-over-time"] ?? [];
  const rawTopCampaigns: any[] =
    payload.top_campaigns ?? payload["top-campaigns"] ?? [];
  const rawTopDonors: any[] =
    payload.top_donors ?? payload["top-donors"] ?? [];
  const rawRecent: any[] =
    payload.recent_contributions ?? payload["recent-contributions"] ?? [];

  // 1. Metrics (Total Donation + Net Donation + Average Donation + Total Donors)
  const totalDonation = metricNumber(m.total_donation);
  const netExactStr =
    typeof m?.net_donation?.exact === "string"
      ? m.net_donation.exact.trim()
      : "";
  const netAmountNum = metricNumber(m.net_donation);
  const netMicro5 = netExactStr
    ? dollarsToMicro5(netExactStr)
    : dollarsToMicro5(netAmountNum);
  const averageDonation = metricNumber(m.average_donation);
  const totalDonors = Math.round(metricNumber(m.total_donors));
  const totalDonationsCount = Math.round(metricNumber(m.total_donations));

  // 2. Revenue Chart
  const revenueChart: RevenuePointView[] = (
    Array.isArray(rawRevenueChart) ? rawRevenueChart : []
  ).map((pt: any) => ({
    label: String(pt?.date ?? pt?.label ?? ""),
    grossValue: Number(pt?.revenue ?? 0) || 0,
    netValue:
      pt?.net_revenue !== undefined && pt?.net_revenue !== null
        ? Number(pt.net_revenue) || 0
        : null,
  }));

  // 3. Donor Over Time (`first_time_total`, `recurring_total`)
  const donorOverTime: DonorOverTimePointView[] = (
    Array.isArray(rawDonorOverTime) ? rawDonorOverTime : []
  ).map((pt: any) => {
    const firstTime = Number(pt?.first_time_total ?? 0) || 0;
    const recurring = Number(pt?.recurring_total ?? 0) || 0;
    const explicitTotal =
      pt?.total !== undefined ? Number(pt.total) || 0 : firstTime + recurring;
    return {
      label: String(pt?.date ?? pt?.label ?? ""),
      firstTime,
      recurring,
      total: explicitTotal,
    };
  });

  // 4. Top Campaigns (Only campaigns with completed donations > 0)
  const topCampaigns: TopCampaignItemView[] = (
    Array.isArray(rawTopCampaigns) ? rawTopCampaigns : []
  )
    .map((c: any) => {
      const goal = Number(c?.goal_amount ?? c?.goal ?? 0) || 0;
      const hasGoal =
        c?.has_goal === undefined || c?.has_goal === null
          ? goal > 0
          : isTruthyFlag(c.has_goal);
      const grossRaised = Number(c?.fund_raised ?? c?.total ?? 0) || 0;
      const netExact =
        typeof c?.net_raised_exact === "string"
          ? c.net_raised_exact.trim()
          : "";
      const netRaisedMicro5 = netExact
        ? dollarsToMicro5(netExact)
        : c?.net_raised !== undefined && c?.net_raised !== null
          ? dollarsToMicro5(c.net_raised)
          : null;

      return {
        id: String(c?.id ?? ""),
        title: cleanText(c?.title) || `Campaign #${c?.id ?? ""}`,
        hasGoal,
        goal,
        grossRaised,
        netRaisedMicro5,
        donorsCount: Number(c?.number_of_contributors ?? c?.donors ?? 0) || 0,
        donationsCount:
          Number(c?.number_of_contributions ?? c?.donations ?? 0) || 0,
      };
    })
    .filter((c) => c.donationsCount > 0);

  // 5. Top Donors
  const topDonors: TopDonorItemView[] = (
    Array.isArray(rawTopDonors) ? rawTopDonors : []
  ).map((d: any, idx: number) => {
    const firstName = cleanText(d?.first_name);
    const lastName = cleanText(d?.last_name);
    const combined = [firstName, lastName].filter(Boolean).join(" ").trim();
    const name = combined || cleanText(d?.display_name ?? d?.name) || "Guest";
    const isAnonName = name.toLowerCase() === "anonymous";
    const email = !isAdmin && isAnonName ? "" : cleanText(d?.email);
    const grossTotal = Number(d?.total_contributions ?? d?.total ?? 0) || 0;
    const netExact =
      typeof d?.net_contributions_exact === "string"
        ? d.net_contributions_exact.trim()
        : "";
    const netTotalMicro5 = netExact
      ? dollarsToMicro5(netExact)
      : d?.net_contributions !== undefined && d?.net_contributions !== null
        ? dollarsToMicro5(d.net_contributions)
        : null;

    return {
      key: `${d?.id || email || name}-${idx}`,
      name,
      email,
      grossTotal,
      netTotalMicro5,
      count: Number(d?.number_of_contributions ?? d?.count ?? 0) || 0,
    };
  });

  // 6. Recent Contributions (Strictly completed donations)
  const recentDonations: RecentContributionItemView[] = (
    Array.isArray(rawRecent) ? rawRecent : []
  )
    .filter(isCompletedDonation)
    .slice(0, 6)
    .map((r: any, idx: number) => {
      const cid = campaignIdOf(r);
      const campTitle =
        campaignTitleOf(r) || (cid > 0 ? `Campaign #${cid}` : "Campaign");
      const net = resolveDonationNet(r);

      return {
        key: donationId(r) || `recent-${idx}`,
        donorName: resolveDonorName(r, isAdmin),
        campaignTitle: campTitle,
        dateLabel: formatDateLabel(donationDateRaw(r)),
        grossAmount: micro5ToNumber(donationAmountMicro5(r)),
        netAmountMicro5: net.micro5,
        hasExactNet: net.hasExact,
        status: "completed",
      };
    });

  // 7. Revenue Breakdown (Pre-grouped server intervals, newest period first)
  const mappedBreakdown: BreakdownRowView[] = (
    Array.isArray(rawBreakdown) ? rawBreakdown : []
  ).map((row: any) => {
    const netExact =
      typeof row?.net_payout_exact === "string"
        ? row.net_payout_exact.trim()
        : typeof row?.net_donation_exact === "string"
          ? row.net_donation_exact.trim()
          : "";
    const netPayoutNum =
      Number(row?.net_payout ?? row?.net_donation ?? 0) || 0;
    const netPayoutMicro5 = netExact
      ? dollarsToMicro5(netExact)
      : dollarsToMicro5(netPayoutNum);

    return {
      date: String(row?.date ?? ""),
      donors: Number(row?.number_of_contributors ?? row?.donors ?? 0) || 0,
      totalContributions:
        Number(row?.total_contributions ?? row?.total_donation ?? 0) || 0,
      netPayout: netExact ? micro5ToNumber(netPayoutMicro5) : netPayoutNum,
      netPayoutMicro5,
      hasExactNet: Boolean(netExact),
    };
  });

  return {
    metrics: {
      totalDonation,
      netDonation: Boolean(netExactStr)
        ? micro5ToNumber(netMicro5)
        : netAmountNum,
      netDonationMicro5: netMicro5,
      hasExactNet: Boolean(netExactStr),
      averageDonation,
      totalDonors,
      totalDonationsCount,
    },
    revenueChart,
    donorOverTime,
    topCampaigns,
    topDonors,
    recentDonations,
    revenueBreakdown: [...mappedBreakdown].reverse(),
  };
}

/* -------------------------------------------------------------------------- */
/*     Client-Side Fallback Builder (Matches WP/D1 Buckets & Union-Find)      */
/* -------------------------------------------------------------------------- */

function buildClientWpBuckets(
  startYmd: string,
  endYmd: string,
  padShortRanges: boolean
): ClientIntervalBucket[] {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(startYmd) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(endYmd)
  ) {
    return [];
  }

  const [sy, sm, sd] = startYmd.split("-").map(Number);
  const [ey, em, ed] = endYmd.split("-").map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start > end
  ) {
    return [];
  }

  const diffDays = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  const actualStart = new Date(start);
  const actualEnd = new Date(end);

  if (padShortRanges) {
    if (diffDays === 0) {
      actualStart.setUTCDate(start.getUTCDate() - 5);
      actualEnd.setUTCDate(start.getUTCDate() + 6);
    } else if (diffDays > 0 && diffDays <= 12) {
      const pad = 12 - diffDays;
      const padStart = Math.floor(pad / 2);
      const padEnd = pad - padStart;
      actualStart.setUTCDate(start.getUTCDate() - padStart);
      actualEnd.setUTCDate(end.getUTCDate() + padEnd);
    }
  }

  const adjustedDiff = Math.round(
    (actualEnd.getTime() - actualStart.getTime()) / 86_400_000
  );
  const floorYmd = actualStart.toISOString().slice(0, 10);
  const ceilYmd = actualEnd.toISOString().slice(0, 10);
  const sameYear = actualStart.getUTCFullYear() === actualEnd.getUTCFullYear();
  const buckets: ClientIntervalBucket[] = [];

  const fmtMonthDay = (dt: Date) =>
    dt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });

  const fmtMonthYear = (dt: Date) =>
    dt.toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });

  if (adjustedDiff <= 12) {
    for (
      let d = new Date(actualStart);
      d <= actualEnd;
      d.setUTCDate(d.getUTCDate() + 1)
    ) {
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString(
        "en-US",
        !padShortRanges && adjustedDiff === 0
          ? { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }
          : sameYear
            ? { month: "short", day: "numeric", timeZone: "UTC" }
            : {
                month: "short",
                day: "numeric",
                year: "2-digit",
                timeZone: "UTC",
              }
      );
      buckets.push({
        label,
        donorOverTimeLabel: label,
        startKey: key,
        endKey: key,
      });
    }
  } else if (adjustedDiff <= 95) {
    const chunkSize = Math.ceil(adjustedDiff / 12);
    const compactSameMonth = adjustedDiff <= 35;

    for (
      let d = new Date(actualStart);
      d <= actualEnd;
      d.setUTCDate(d.getUTCDate() + chunkSize)
    ) {
      const chunkEnd = new Date(d);
      chunkEnd.setUTCDate(chunkEnd.getUTCDate() + chunkSize - 1);
      if (chunkEnd > actualEnd) chunkEnd.setTime(actualEnd.getTime());

      const l1 = fmtMonthDay(d);
      const l2 = fmtMonthDay(chunkEnd);
      let label = l1;
      if (l1 !== l2) {
        const m1 = l1.split(" ")[0];
        const m2 = l2.split(" ")[0];
        label =
          compactSameMonth && m1 === m2
            ? `${l1} - ${l2.split(" ")[1]}`
            : `${l1} - ${l2}`;
      }

      buckets.push({
        label,
        donorOverTimeLabel: l2,
        startKey: d.toISOString().slice(0, 10),
        endKey: chunkEnd.toISOString().slice(0, 10),
      });
    }
  } else if (adjustedDiff <= 366) {
    let current = new Date(
      Date.UTC(actualStart.getUTCFullYear(), actualStart.getUTCMonth(), 1)
    );
    while (current <= actualEnd) {
      const label = fmtMonthYear(current);
      const monthEnd = new Date(
        Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 0)
      );
      const sKey = current.toISOString().slice(0, 10);
      const eKey = monthEnd.toISOString().slice(0, 10);
      buckets.push({
        label,
        donorOverTimeLabel: label,
        startKey: sKey < floorYmd ? floorYmd : sKey,
        endKey: eKey > ceilYmd ? ceilYmd : eKey,
      });
      current = new Date(
        Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1)
      );
    }
  } else {
    let y = actualStart.getUTCFullYear();
    let q = Math.floor(actualStart.getUTCMonth() / 3) + 1;
    const endY = actualEnd.getUTCFullYear();
    const endQ = Math.floor(actualEnd.getUTCMonth() / 3) + 1;

    while (y < endY || (y === endY && q <= endQ)) {
      const qStartDate = new Date(Date.UTC(y, (q - 1) * 3, 1));
      const qEndDate = new Date(Date.UTC(y, q * 3, 0));
      const qStart = qStartDate.toISOString().slice(0, 10);
      const qEnd = qEndDate.toISOString().slice(0, 10);
      const startMonthLbl = fmtMonthYear(qStartDate);
      const endMonthLbl = fmtMonthYear(qEndDate);

      buckets.push({
        label: `${startMonthLbl} - ${endMonthLbl}`,
        donorOverTimeLabel: endMonthLbl,
        startKey: qStart < floorYmd ? floorYmd : qStart,
        endKey: qEnd > ceilYmd ? ceilYmd : qEnd,
      });
      q += 1;
      if (q > 4) {
        q = 1;
        y += 1;
      }
    }
  }

  return buckets;
}

function extractClientDonorTokens(r: any): string[] {
  const donorObj = parseJsonObj(r?.donor);
  const userObj = parseJsonObj(r?.user);
  const dBilling = parseJsonObj(donorObj?.billing_address);
  const rBilling = parseJsonObj(r?.billing_address);

  const tokens: string[] = [];
  const seen = new Set<string>();

  const opaqueKey =
    typeof r?.donor_key === "string" ? r.donor_key.trim() : "";
  if (opaqueKey) {
    const tok = `key:${opaqueKey}`;
    seen.add(tok);
    tokens.push(tok);
  }

  for (const cand of [
    r?.donor_id,
    donorObj?.id,
    donorObj?.ID,
    donorObj?.donor_id,
    donorObj?.user_id,
    userObj?.id,
    userObj?.ID,
    userObj?.user_id,
  ]) {
    const id = parsePositiveInt(cand);
    if (id !== null) {
      const tok = `id:${id}`;
      if (!seen.has(tok)) {
        seen.add(tok);
        tokens.push(tok);
      }
    }
  }

  for (const cand of [
    donorObj?.email,
    donorObj?.user_email,
    donorObj?.donor_email,
    donorObj?.billing_email,
    dBilling?.email,
    userObj?.email,
    userObj?.user_email,
    r?.donor_email,
    r?.email,
    r?.user_email,
    r?.billing_email,
    rBilling?.email,
    r?.joined_donor_email,
    r?.joined_user_email,
  ]) {
    const em = normalizeValidEmail(cand);
    if (em !== null) {
      const tok = `email:${em}`;
      if (!seen.has(tok)) {
        seen.add(tok);
        tokens.push(tok);
      }
    }
  }

  return tokens;
}

function buildClientDonorResolver(completedRows: any[]) {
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

  const rank = (tok: string) =>
    tok.startsWith("id:") ? 0 : tok.startsWith("key:") ? 1 : 2;

  const union = (a: string, b: string) => {
    const rA = find(a);
    const rB = find(b);
    if (rA === rB) return;
    const kA = rank(rA);
    const kB = rank(rB);
    if (kA < kB || (kA === kB && rA < rB)) {
      parent.set(rB, rA);
    } else {
      parent.set(rA, rB);
    }
  };

  for (const row of completedRows) {
    const tokens = extractClientDonorTokens(row);
    for (let i = 0; i < tokens.length; i += 1) {
      if (!parent.has(tokens[i])) parent.set(tokens[i], tokens[i]);
      if (i > 0) union(tokens[0], tokens[i]);
    }
  }

  return (row: any, fallbackIdx: number): string => {
    const tokens = extractClientDonorTokens(row);
    if (tokens.length > 0) {
      const primary = tokens[0];
      return parent.has(primary) ? find(primary) : primary;
    }
    return `anon-donation:${donationId(row) || fallbackIdx}`;
  };
}

function buildAnalyticsViewFromRaw(params: {
  campaigns: any[];
  donations: any[];
  isAdmin: boolean;
  isAllDates: boolean;
  startDate: string;
  endDate: string;
}): NormalizedAnalyticsView {
  const { campaigns, donations, isAdmin, isAllDates, startDate, endDate } =
    params;

  const campaignMap = new Map<
    number,
    { title: string; goal: number; hasGoal: boolean }
  >();
  for (const c of campaigns) {
    const cid = parsePositiveInt(c?.id ?? c?.ID ?? c?.campaign_id) ?? 0;
    if (cid <= 0) continue;
    const st = String(c?.status ?? "").trim().toLowerCase();
    if (EXCLUDED_STATUS_SET.has(st)) continue;
    const goal = num(c, "goal_amount", "goal", "target_amount");
    const hasGoal =
      c?.has_goal === undefined || c?.has_goal === null
        ? goal > 0
        : isTruthyFlag(c.has_goal);
    campaignMap.set(cid, {
      title: cleanText(first(c, "title", "name")) || `Campaign #${cid}`,
      goal,
      hasGoal,
    });
  }

  const seenIds = new Set<string>();
  const allCompleted: any[] = [];

  for (let i = 0; i < donations.length; i += 1) {
    const r = donations[i];
    if (!isCompletedDonation(r)) continue;
    const cid = campaignIdOf(r);
    if (cid <= 0) continue;
    if (campaignMap.size > 0 && !campaignMap.has(cid)) continue;

    const key = donationId(r) || `idx-${i}`;
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    allCompleted.push(r);
  }

  const resolveKey = buildClientDonorResolver(allCompleted);
  const hasDateFilter = !isAllDates && Boolean(startDate || endDate);

  const inRange = allCompleted.filter((r) => {
    if (!hasDateFilter) return true;
    const ymd = extractYmd(donationDateRaw(r));
    if (!ymd) return false;
    if (startDate && ymd < startDate) return false;
    if (endDate && ymd > endDate) return false;
    return true;
  });

  // 1. Metrics
  let grossMicro5 = 0;
  let netMicro5 = 0;
  const periodDonors = new Set<string>();

  for (let i = 0; i < inRange.length; i += 1) {
    const r = inRange[i];
    grossMicro5 += donationAmountMicro5(r);
    netMicro5 += resolveDonationNet(r).micro5;
    periodDonors.add(resolveKey(r, i));
  }

  const totalDonation = micro5ToNumber(grossMicro5);
  const netDonation = micro5ToNumber(netMicro5);
  const averageDonation =
    inRange.length > 0
      ? micro5ToNumber(Math.trunc(grossMicro5 / inRange.length))
      : 0;

  // Date bounds for interval charts & breakdown
  const todayYmd = formatDateParam(new Date());
  let earliestYmd: string | null = null;
  let latestYmd: string | null = null;
  for (const r of allCompleted) {
    const ymd = extractYmd(donationDateRaw(r));
    if (!ymd) continue;
    if (!earliestYmd || ymd < earliestYmd) earliestYmd = ymd;
    if (!latestYmd || ymd > latestYmd) latestYmd = ymd;
  }

  const defaultYearStart = `${new Date().getFullYear()}-01-01`;
  const effectiveStart =
    (!isAllDates && startDate) || earliestYmd || defaultYearStart;
  const effectiveEnd =
    (!isAllDates && endDate) ||
    (latestYmd && latestYmd > todayYmd ? latestYmd : todayYmd);
  const safeStart =
    effectiveStart <= effectiveEnd ? effectiveStart : defaultYearStart;

  const chartBuckets = buildClientWpBuckets(safeStart, effectiveEnd, true);
  const tableBuckets = buildClientWpBuckets(safeStart, effectiveEnd, false);

  // 2. Revenue Chart
  const chartGross = new Array<number>(chartBuckets.length).fill(0);
  const chartNet = new Array<number>(chartBuckets.length).fill(0);
  for (const r of allCompleted) {
    const ymd = extractYmd(donationDateRaw(r));
    if (!ymd) continue;
    const idx = chartBuckets.findIndex(
      (b) => ymd >= b.startKey && ymd <= b.endKey
    );
    if (idx !== -1) {
      chartGross[idx] += donationAmountMicro5(r);
      chartNet[idx] += resolveDonationNet(r).micro5;
    }
  }
  const revenueChart: RevenuePointView[] = chartBuckets.map((b, idx) => ({
    label: b.label,
    grossValue: micro5ToNumber(chartGross[idx]),
    netValue: micro5ToNumber(chartNet[idx]),
  }));

  // 3. Donor Over Time
  const chrono = [...allCompleted]
    .map((r, idx) => ({
      ymd: extractYmd(donationDateRaw(r)),
      key: resolveKey(r, idx),
    }))
    .filter((x): x is { ymd: string; key: string } => Boolean(x.ymd))
    .sort((a, b) => a.ymd.localeCompare(b.ymd));

  const cumulative = new Map<string, number>();
  let cursor = 0;
  const donorOverTime: DonorOverTimePointView[] = chartBuckets.map((b) => {
    while (cursor < chrono.length && chrono[cursor].ymd < b.startKey) {
      const k = chrono[cursor].key;
      cumulative.set(k, (cumulative.get(k) || 0) + 1);
      cursor += 1;
    }
    const active = new Set<string>();
    while (cursor < chrono.length && chrono[cursor].ymd <= b.endKey) {
      const k = chrono[cursor].key;
      cumulative.set(k, (cumulative.get(k) || 0) + 1);
      active.add(k);
      cursor += 1;
    }
    let firstTime = 0;
    let recurring = 0;
    for (const k of active) {
      if ((cumulative.get(k) || 0) <= 1) firstTime += 1;
      else recurring += 1;
    }
    return {
      label: b.donorOverTimeLabel,
      firstTime,
      recurring,
      total: firstTime + recurring,
    };
  });

  // 4. Top Campaigns
  const byCamp = new Map<
    number,
    { grossMicro5: number; netMicro5: number; count: number; donors: Set<string> }
  >();
  for (let i = 0; i < inRange.length; i += 1) {
    const r = inRange[i];
    const cid = campaignIdOf(r);
    let entry = byCamp.get(cid);
    if (!entry) {
      entry = { grossMicro5: 0, netMicro5: 0, count: 0, donors: new Set() };
      byCamp.set(cid, entry);
    }
    entry.grossMicro5 += donationAmountMicro5(r);
    entry.netMicro5 += resolveDonationNet(r).micro5;
    entry.count += 1;
    entry.donors.add(resolveKey(r, i));
  }

  const topCampaigns: TopCampaignItemView[] = Array.from(byCamp.entries())
    .filter(([, s]) => s.count > 0)
    .sort((a, b) => {
      const diff = isAdmin
        ? b[1].grossMicro5 - a[1].grossMicro5
        : b[1].netMicro5 - a[1].netMicro5;
      return diff !== 0
        ? diff
        : b[1].count - a[1].count || b[1].donors.size - a[1].donors.size;
    })
    .slice(0, 5)
    .map(([cid, s]) => {
      const meta = campaignMap.get(cid);
      const goal = meta?.goal ?? 0;
      return {
        id: String(cid),
        title: meta?.title || `Campaign #${cid}`,
        hasGoal: meta?.hasGoal ?? goal > 0,
        goal,
        grossRaised: micro5ToNumber(s.grossMicro5),
        netRaisedMicro5: s.netMicro5,
        donorsCount: s.donors.size,
        donationsCount: s.count,
      };
    });

  // 5. Top Donors (Privacy-safe anonymous separation for non-admins)
  const donorGroups = new Map<
    string,
    {
      name: string;
      email: string;
      grossMicro5: number;
      netMicro5: number;
      count: number;
    }
  >();
  for (let i = 0; i < inRange.length; i += 1) {
    const r = inRange[i];
    const baseKey = resolveKey(r, i);
    const maskAnon = !isAdmin && isAnonymousFlag(r);
    const groupKey = maskAnon ? `anon:${baseKey}` : `pub:${baseKey}`;
    const name = resolveDonorName(r, isAdmin);
    const parsedD = parseJsonObj(r?.donor);
    const email = maskAnon
      ? ""
      : normalizeValidEmail(
          parsedD?.email ?? parsedD?.user_email ?? r?.donor_email ?? r?.email
        ) || "";

    const cur = donorGroups.get(groupKey);
    if (!cur) {
      donorGroups.set(groupKey, {
        name,
        email,
        grossMicro5: donationAmountMicro5(r),
        netMicro5: resolveDonationNet(r).micro5,
        count: 1,
      });
    } else {
      cur.grossMicro5 += donationAmountMicro5(r);
      cur.netMicro5 += resolveDonationNet(r).micro5;
      cur.count += 1;
      if (isPlaceholderName(cur.name) && !isPlaceholderName(name)) {
        cur.name = name;
      }
      if (!cur.email && email) cur.email = email;
    }
  }

  const topDonors: TopDonorItemView[] = Array.from(donorGroups.entries())
    .sort((a, b) => {
      const diff = isAdmin
        ? b[1].grossMicro5 - a[1].grossMicro5
        : b[1].netMicro5 - a[1].netMicro5;
      return diff !== 0 ? diff : b[1].count - a[1].count;
    })
    .slice(0, 5)
    .map(([key, item]) => ({
      key,
      name: item.name,
      email: item.email,
      grossTotal: micro5ToNumber(item.grossMicro5),
      netTotalMicro5: item.netMicro5,
      count: item.count,
    }));

  // 6. Recent Donations
  const recentDonations: RecentContributionItemView[] = [...inRange]
    .sort((a, b) => {
      const tA = new Date(donationDateRaw(a)).getTime() || 0;
      const tB = new Date(donationDateRaw(b)).getTime() || 0;
      return tB - tA || Number(donationId(b) || 0) - Number(donationId(a) || 0);
    })
    .slice(0, 6)
    .map((r, idx) => {
      const cid = campaignIdOf(r);
      const net = resolveDonationNet(r);
      return {
        key: donationId(r) || `recent-${idx}`,
        donorName: resolveDonorName(r, isAdmin),
        campaignTitle:
          campaignMap.get(cid)?.title ||
          campaignTitleOf(r) ||
          `Campaign #${cid}`,
        dateLabel: formatDateLabel(donationDateRaw(r)),
        grossAmount: micro5ToNumber(donationAmountMicro5(r)),
        netAmountMicro5: net.micro5,
        hasExactNet: true,
        status: "completed",
      };
    });

  // 7. Revenue Breakdown
  const bdGroups = tableBuckets.map((b) => ({
    date: b.label,
    donors: new Set<string>(),
    grossMicro5: 0,
    netMicro5: 0,
  }));
  for (let i = 0; i < inRange.length; i += 1) {
    const r = inRange[i];
    const ymd = extractYmd(donationDateRaw(r));
    if (!ymd) continue;
    const idx = tableBuckets.findIndex(
      (b) => ymd >= b.startKey && ymd <= b.endKey
    );
    if (idx === -1) continue;
    bdGroups[idx].donors.add(resolveKey(r, i));
    bdGroups[idx].grossMicro5 += donationAmountMicro5(r);
    bdGroups[idx].netMicro5 += resolveDonationNet(r).micro5;
  }

  const revenueBreakdown: BreakdownRowView[] = [...bdGroups]
    .reverse()
    .map((g) => ({
      date: g.date,
      donors: g.donors.size,
      totalContributions: micro5ToNumber(g.grossMicro5),
      netPayout: micro5ToNumber(g.netMicro5),
      netPayoutMicro5: g.netMicro5,
      hasExactNet: true,
    }));

  return {
    metrics: {
      totalDonation,
      netDonation,
      netDonationMicro5: netMicro5,
      hasExactNet: true,
      averageDonation,
      totalDonors: periodDonors.size,
      totalDonationsCount: inRange.length,
    },
    revenueChart,
    donorOverTime,
    topCampaigns,
    topDonors,
    recentDonations,
    revenueBreakdown,
  };
}

/* -------------------------------------------------------------------------- */
/*              D1-Edge + Native WordPress Fallback Fetchers                  */
/* -------------------------------------------------------------------------- */

async function fetchFundraiserRoleAnalytics(
  userId: number,
  isAllDates: boolean,
  rangeStart: string,
  rangeEnd: string
): Promise<NormalizedAnalyticsView> {
  const token = localStorage.getItem("access_token") || "";
  const headers = { Authorization: "Bearer " + token };

  // 1. Primary Fast Path: `/api/dashboard/analytics?type=role-analytics` (D1 + Server WP Fallback)
  try {
    const qs = new URLSearchParams({ type: "role-analytics" });
    if (isAllDates) {
      qs.set("all_dates", "1");
    } else {
      if (rangeStart) qs.set("start_date", rangeStart);
      if (rangeEnd) qs.set("end_date", rangeEnd);
    }

    const res = await fetch(`/api/dashboard/analytics?${qs.toString()}`, {
      headers,
      cache: "no-store",
    });
    const json: any = await res.json().catch(() => null);
    const data = res.ok && json?.data ? json.data : null;

    if (data && hasPreGroupedSections(data)) {
      return parsePreGroupedPayload(data, false);
    }
  } catch {
    // Fall through to secondary endpoint fallback
  }

  // 2. Secondary Fallback: `/api/dashboard/fundraiser-donations` + `/api/dashboard/campaigns`
  const [dr, cr] = await Promise.all([
    fetch("/api/dashboard/fundraiser-donations", {
      headers,
      cache: "no-store",
    }),
    fetch("/api/dashboard/campaigns", {
      headers,
      cache: "no-store",
    }),
  ]);

  const [dj, cj]: [any, any] = await Promise.all([
    dr.json().catch(() => null),
    cr.json().catch(() => null),
  ]);

  if (!dr.ok) {
    throw new Error(dj?.message || "Unable to load fundraiser donations.");
  }
  if (!cr.ok) {
    throw new Error(cj?.message || "Unable to load fundraiser campaigns.");
  }

  const strictCampaigns = rowsFromPayload(cj).filter((c: any) =>
    isStrictFundraiserCampaign(c, userId)
  );

  return buildAnalyticsViewFromRaw({
    campaigns: strictCampaigns,
    donations: rowsFromPayload(dj),
    isAdmin: false,
    isAllDates,
    startDate: rangeStart,
    endDate: rangeEnd,
  });
}

async function fetchAdminRoleAnalytics(
  isAllDates: boolean,
  rangeStart: string,
  rangeEnd: string
): Promise<NormalizedAnalyticsView> {
  const token = localStorage.getItem("access_token") || "";
  const headers = { Authorization: "Bearer " + token };

  // 1. Primary Fast Path: Single D1 Batched `/api/admin/growfund/analytics?type=role-analytics`
  try {
    const qs = new URLSearchParams({ type: "role-analytics" });
    if (isAllDates) {
      qs.set("all_dates", "1");
    } else {
      if (rangeStart) qs.set("start_date", rangeStart);
      if (rangeEnd) qs.set("end_date", rangeEnd);
    }

    const res = await fetch(
      `/api/admin/growfund/analytics?${qs.toString()}`,
      { headers, cache: "no-store" }
    );
    const json: any = await res.json().catch(() => null);
    const data = res.ok && json?.data ? json.data : null;

    if (data && hasPreGroupedSections(data)) {
      return parsePreGroupedPayload(data, true);
    }

    if (
      data &&
      Array.isArray(data.campaigns) &&
      Array.isArray(data.donations)
    ) {
      return buildAnalyticsViewFromRaw({
        campaigns: data.campaigns,
        donations: data.donations,
        isAdmin: true,
        isAllDates,
        startDate: rangeStart,
        endDate: rangeEnd,
      });
    }
  } catch {
    // Fall through to 7 native WP analytics types
  }

  // 2. Native WordPress 7-Type Parallel Fallback (Zero custom query params!)
  const fbStart = !isAllDates && rangeStart ? rangeStart : "2020-01-01";
  const fbEnd =
    !isAllDates && rangeEnd ? rangeEnd : formatDateParam(new Date());

  const wpTypes = [
    "metrics",
    "revenue-chart",
    "revenue-breakdown",
    "donor-over-time",
    "top-campaigns",
    "top-donors",
    "recent-contributions",
  ] as const;

  const responses = await Promise.all(
    wpTypes.map(async (t) => {
      const qs = new URLSearchParams({
        type: t,
        start_date: fbStart,
        end_date: fbEnd,
      });
      const r = await fetch(`/api/admin/growfund/analytics?${qs.toString()}`, {
        headers,
        cache: "no-store",
      });
      const j: any = await r.json().catch(() => null);
      if (!r.ok && t === "metrics") {
        throw new Error(j?.message || "Unable to load analytics.");
      }
      return j?.data ?? null;
    })
  );

  return parsePreGroupedPayload(
    {
      metrics: responses[0] ?? {},
      revenue_chart: responses[1] ?? [],
      revenue_breakdown: responses[2] ?? [],
      donor_over_time: responses[3] ?? [],
      top_campaigns: responses[4] ?? [],
      top_donors: responses[5] ?? [],
      recent_contributions: responses[6] ?? [],
    },
    true
  );
}

/* -------------------------------------------------------------------------- */
/*                             RoleAnalytics UI                               */
/* -------------------------------------------------------------------------- */

export default function RoleAnalytics() {
  const [role, setRole] = useState<DashboardRole>("guest");
  const [currentUserId, setCurrentUserId] = useState<number>(0);
  const [roleReady, setRoleReady] = useState(false);

  const [range, setRange] = useState<DateRangeKey>("this_year");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedCustomRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  useEffect(() => {
    const syncAuth = () => {
      const saved = savedDashboardUser();
      setRole(dashboardRole(saved));
      setCurrentUserId(
        Number(saved?.id ?? saved?.ID ?? saved?.user_id ?? 0) || 0
      );
      setRoleReady(true);
    };
    syncAuth();
    window.addEventListener("hiilbox-auth-changed", syncAuth);
    return () => window.removeEventListener("hiilbox-auth-changed", syncAuth);
  }, []);

  const activeRange = useMemo(() => {
    if (range === "custom") {
      if (startDate && endDate) {
        const next =
          startDate <= endDate
            ? { start: startDate, end: endDate }
            : { start: endDate, end: startDate };
        lastCommittedCustomRef.current = next;
        return { mode: "custom" as DateRangeKey, ...next };
      }
      return {
        mode: "custom" as DateRangeKey,
        ...lastCommittedCustomRef.current,
      };
    }

    if (range === "all") {
      return { mode: "all" as DateRangeKey, start: "", end: "" };
    }

    const bounds = getDateRange(range);
    return {
      mode: range,
      start: bounds.start ? formatDateParam(bounds.start) : "",
      end: bounds.end ? formatDateParam(bounds.end) : "",
    };
  }, [range, startDate, endDate]);

  const swrKey = useMemo(() => {
    if (!roleReady) return null;
    if (role === "fundraiser" && currentUserId > 0) {
      return [
        "role_analytics_fundraiser",
        currentUserId,
        activeRange.mode,
        activeRange.start,
        activeRange.end,
      ] as const;
    }
    if (role === "admin") {
      return [
        "role_analytics_admin",
        0,
        activeRange.mode,
        activeRange.start,
        activeRange.end,
      ] as const;
    }
    return null;
  }, [
    roleReady,
    role,
    currentUserId,
    activeRange.mode,
    activeRange.start,
    activeRange.end,
  ]);

  const {
    data: view,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR<NormalizedAnalyticsView>(
    swrKey,
    (keyParts) => {
      const kind = keyParts[0];
      const uid = Number(keyParts[1] || 0);
      const isAllDates = keyParts[2] === "all";
      const rStart = String(keyParts[3] || "");
      const rEnd = String(keyParts[4] || "");

      if (kind === "role_analytics_fundraiser") {
        return fetchFundraiserRoleAnalytics(uid, isAllDates, rStart, rEnd);
      }
      return fetchAdminRoleAnalytics(isAllDates, rStart, rEnd);
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const loading = !roleReady || (isLoading && !view);
  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load analytics."
    : "";

  const isFundraiser = role === "fundraiser";
  const isAdmin = role === "admin";

  const metrics: AnalyticsMetricsView = view?.metrics ?? {
    totalDonation: 0,
    netDonation: 0,
    netDonationMicro5: 0,
    hasExactNet: false,
    averageDonation: 0,
    totalDonors: 0,
    totalDonationsCount: 0,
  };
  const revenueChart = view?.revenueChart ?? [];
  const donorOverTime = view?.donorOverTime ?? [];
  const topCampaigns = view?.topCampaigns ?? [];
  const topDonors = view?.topDonors ?? [];
  const recentDonations = view?.recentDonations ?? [];
  const revenueBreakdown = view?.revenueBreakdown ?? [];

  const chartShowsNetForFundraiser =
    isFundraiser && revenueChart.some((pt) => pt.netValue !== null);

  if (roleReady && (role === "donor" || role === "guest")) {
    return (
      <div className="rounded-md border border-error/30 bg-lighterror px-4 py-3 text-sm text-error">
        Analytics are available to administrators and fundraisers.
      </div>
    );
  }

  const revenueOptions: any = {
    chart: {
      toolbar: { show: false },
      fontFamily: "inherit",
      zoom: { enabled: false },
    },
    stroke: { curve: "smooth", width: 3 },
    dataLabels: { enabled: false },
    grid: { borderColor: "rgba(120,130,140,.18)" },
    xaxis: {
      categories: revenueChart.map((x) => x.label),
      axisBorder: { show: false },
      axisTicks: { show: false },
      labels: { style: { colors: "#7c8798" } },
    },
    yaxis: {
      min: 0,
      labels: {
        formatter: (v: number) => formatMoney(v),
        style: { colors: "#7c8798" },
      },
    },
    tooltip: {
      y: {
        formatter: (v: number) =>
          chartShowsNetForFundraiser
            ? formatMicro5Money(dollarsToMicro5(v))
            : formatMoney(v),
      },
    },
    colors: ["#2f915c"],
    fill: {
      type: "gradient",
      gradient: { opacityFrom: 0.18, opacityTo: 0.02 },
    },
  };

  const donorOptions: any = {
    chart: {
      toolbar: { show: false },
      fontFamily: "inherit",
      zoom: { enabled: false },
    },
    stroke: { curve: "smooth", width: 2 },
    dataLabels: { enabled: false },
    grid: { borderColor: "rgba(120,130,140,.16)" },
    xaxis: {
      categories: donorOverTime.map((x) => x.label),
      tickAmount: 4,
      labels: { hideOverlappingLabels: true, style: { colors: "#7c8798" } },
    },
    yaxis: {
      min: 0,
      forceNiceScale: true,
      labels: {
        formatter: (v: number) => String(Math.round(v)),
        style: { colors: "#7c8798" },
      },
    },
    tooltip: {
      y: {
        formatter: (v: number) => {
          const rounded = Math.round(v);
          return String(rounded) + " donor" + (rounded === 1 ? "" : "s");
        },
      },
    },
    legend: {
      show: true,
      position: "top",
      horizontalAlign: "right",
      fontSize: "12px",
    },
    colors: ["#9b63ff", "#13deb9"],
    fill: {
      type: "gradient",
      gradient: { opacityFrom: 0.2, opacityTo: 0.02 },
    },
  };

  // Both Fundraiser and Admin show Total Donation (gross) + Net Donation (net)
  const cards = [
    {
      label: "Total Donation",
      value: formatMoney(metrics.totalDonation),
      bg: "bg-[#e6f5fc]",
      icon: "solar:hand-money-line-duotone",
    },
    {
      label: "Net Donation",
      value: metrics.hasExactNet
        ? formatMicro5Money(metrics.netDonationMicro5)
        : formatMoney(metrics.netDonation),
      bg: "bg-[#e7f7ef]",
      icon: "solar:wallet-money-line-duotone",
    },
    {
      label: "Average Donation",
      value: formatMoney(metrics.averageDonation),
      bg: "bg-[#f3eafd]",
      icon: "solar:chart-2-line-duotone",
    },
    {
      label: "Total Donors",
      value: metrics.totalDonors.toLocaleString(),
      bg: "bg-[#fff4c9]",
      icon: "solar:users-group-rounded-line-duotone",
    },
  ];

  const pctWidth = (pct: number) => String(pct) + "%";

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-2xl font-semibold text-dark dark:text-white">
              Overview
            </h2>
            {isValidating && !loading && (
              <span className="text-xs text-primary animate-pulse">
                Syncing...
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-darklink">
            {isFundraiser
              ? "Performance data from completed donations to campaigns where you are listed as a fundraiser."
              : "System-wide performance across all campaigns and fundraisers."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <DatePresetSelect
            value={range}
            onChange={setRange}
            startDate={startDate}
            endDate={endDate}
            onStartDateChange={setStartDate}
            onEndDateChange={setEndDate}
            className="bg-white dark:bg-darkgray"
          />
          <button
            type="button"
            disabled={isValidating}
            onClick={() => void mutate()}
            className="inline-flex items-center gap-1.5 rounded-md border border-ld bg-white px-3 py-2 text-sm font-medium text-dark hover:bg-lightgray disabled:opacity-50 dark:bg-darkgray dark:text-white"
          >
            <Icon
              icon="solar:refresh-line-duotone"
              className={isValidating && !loading ? "animate-spin" : ""}
              height={18}
            />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-md bg-lighterror px-4 py-3 text-sm text-error">
          {error}
        </div>
      )}

      <div className="grid grid-cols-12 gap-6">
        {cards.map((c) => (
          <div
            key={c.label}
            className={
              "col-span-12 rounded-2xl p-6 sm:col-span-6 xl:col-span-3 " +
              c.bg +
              " dark:bg-darkgray"
            }
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-base text-darklink">{c.label}</p>
                <h3 className="mt-3 text-3xl font-medium tabular-nums text-dark dark:text-white">
                  {loading ? "…" : c.value}
                </h3>
              </div>
              <Icon icon={c.icon} height={28} className="text-darklink" />
            </div>
          </div>
        ))}
      </div>

      <CardBox>
        <h5 className="card-title">
          {chartShowsNetForFundraiser
            ? "Net Revenue for Period"
            : "Revenue for Period"}
        </h5>
        <div className="mt-4 min-h-[330px]">
          {loading ? (
            <div className="flex h-[330px] items-center justify-center text-sm text-darklink">
              Loading revenue…
            </div>
          ) : (
            <Chart
              options={revenueOptions}
              series={[
                {
                  name: chartShowsNetForFundraiser ? "Net Revenue" : "Revenue",
                  data: revenueChart.map((x) =>
                    chartShowsNetForFundraiser && x.netValue !== null
                      ? x.netValue
                      : x.grossValue
                  ),
                },
              ]}
              type="area"
              height={330}
            />
          )}
        </div>
      </CardBox>

      <div className="grid grid-cols-12 gap-7">
        <CardBox className="col-span-12 lg:col-span-8">
          <div className="flex items-center justify-between">
            <h5 className="card-title">Top Campaigns</h5>
            <Link
              href="/dashboard/campaigns"
              className="flex items-center gap-2 text-sm font-semibold text-dark hover:text-primary dark:text-white"
            >
              <Icon icon="solar:document-text-line-duotone" height={19} /> See
              All Campaigns
            </Link>
          </div>
          <div className="mt-6 space-y-6">
            {topCampaigns.length ? (
              topCampaigns.map((c) => {
                const pct =
                  c.hasGoal && c.goal > 0
                    ? Math.min(100, (c.grossRaised / c.goal) * 100)
                    : 0;

                return (
                  <div key={c.id}>
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/dashboard/campaigns/${c.id}/overview`}
                          className="font-medium text-dark hover:text-primary dark:text-white"
                        >
                          {c.title}
                        </Link>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: pctWidth(pct) }}
                          />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-darklink">
                          <strong className="font-medium tabular-nums text-dark dark:text-white">
                            {formatMoney(c.grossRaised)}
                          </strong>
                          {c.hasGoal && c.goal > 0 && (
                            <span>of {formatMoney(c.goal)}</span>
                          )}
                          {isFundraiser && c.netRaisedMicro5 !== null && (
                            <>
                              <span>•</span>
                              <span className="tabular-nums text-success font-medium">
                                Net {formatMicro5Money(c.netRaisedMicro5)}
                              </span>
                            </>
                          )}
                          <span>•</span>
                          <span className="tabular-nums">
                            {c.donorsCount.toLocaleString()} Donor
                            {c.donorsCount === 1 ? "" : "s"}
                          </span>
                          <span>•</span>
                          <span className="tabular-nums">
                            {c.donationsCount.toLocaleString()} Donation
                            {c.donationsCount === 1 ? "" : "s"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="py-12 text-center text-sm text-darklink">
                No campaign donations in this period.
              </p>
            )}
          </div>
        </CardBox>

        <CardBox className="col-span-12 lg:col-span-4">
          <h5 className="card-title">Donor Over Time</h5>
          <div className="mt-4 min-h-[300px]">
            {loading ? (
              <div className="flex h-[300px] items-center justify-center text-sm text-darklink">
                Loading donors…
              </div>
            ) : (
              <Chart
                options={donorOptions}
                series={[
                  {
                    name: "First-time",
                    data: donorOverTime.map((x) => x.firstTime),
                  },
                  {
                    name: "Recurring",
                    data: donorOverTime.map((x) => x.recurring),
                  },
                ]}
                type="area"
                height={300}
              />
            )}
          </div>
        </CardBox>
      </div>

      <div className="grid grid-cols-12 gap-7">
        <CardBox className="col-span-12 lg:col-span-6">
          <h5 className="card-title">Top Donors</h5>
          <div className="mt-5 divide-y divide-ld">
            {topDonors.length ? (
              topDonors.map((d) => (
                <div
                  key={d.key}
                  className="flex items-center justify-between gap-4 py-4 first:pt-0"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-dark dark:text-white">
                      {d.name}
                    </p>
                    <p className="mt-1 truncate text-sm text-darklink">
                      {d.count.toLocaleString()} donation
                      {d.count === 1 ? "" : "s"}
                      {d.email ? " · " + d.email : ""}
                    </p>
                  </div>
                  <span className="rounded-md bg-lightprimary px-3 py-1.5 text-sm font-semibold tabular-nums text-primary">
                    {isFundraiser && d.netTotalMicro5 !== null
                      ? formatMicro5Money(d.netTotalMicro5)
                      : formatMoney(d.grossTotal)}
                  </span>
                </div>
              ))
            ) : (
              <p className="py-10 text-center text-sm text-darklink">
                No donors in this period.
              </p>
            )}
          </div>
        </CardBox>

        <CardBox className="col-span-12 lg:col-span-6">
          <h5 className="card-title">Recent Donations</h5>
          <div className="mt-5 divide-y divide-ld">
            {recentDonations.length ? (
              recentDonations.map((r) => {
                const singleAmountText =
                  isFundraiser && r.hasExactNet
                    ? formatMicro5Money(r.netAmountMicro5)
                    : formatMoney(r.grossAmount);

                return (
                  <div
                    key={r.key}
                    className="flex items-start justify-between gap-4 py-4 first:pt-0"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lightprimary text-primary">
                          <Icon
                            icon="solar:user-rounded-line-duotone"
                            height={18}
                          />
                        </span>
                        <p className="truncate font-medium text-dark dark:text-white">
                          {r.donorName}
                        </p>
                      </div>
                      <p className="mt-1 truncate text-sm text-darklink">
                        {r.campaignTitle} · {r.dateLabel}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="rounded-md bg-lightsuccess px-2.5 py-1 text-sm font-semibold tabular-nums text-success">
                        {singleAmountText}
                      </span>
                      {r.status && (
                        <p className="mt-2 text-xs capitalize text-darklink">
                          {r.status}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="py-10 text-center text-sm text-darklink">
                No recent donations in this period.
              </p>
            )}
          </div>
        </CardBox>
      </div>

      <CardBox>
        <div className="flex items-center gap-2">
          <h5 className="card-title">Revenue Breakdown</h5>
          <span title="Net Donations = Total Donations - Processing Fees (Gateway Fee + Platform Fee)">
            <Icon
              icon="solar:info-circle-line-duotone"
              height={18}
              className="text-darklink"
            />
          </span>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[800px] text-left">
            <thead>
              <tr className="border-b border-ld">
                <th className="px-3 py-4 font-medium text-darklink">Date</th>
                <th className="px-3 py-4 font-medium text-darklink">Donors</th>
                <th className="px-3 py-4 font-medium text-darklink">
                  Total Donations
                </th>
                <th className="px-3 py-4 font-medium text-darklink">
                  Net Donations
                </th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-8 text-center text-darklink"
                  >
                    Loading revenue breakdown...
                  </td>
                </tr>
              ) : revenueBreakdown.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-8 text-center text-darklink"
                  >
                    No revenue data available for this period.
                  </td>
                </tr>
              ) : (
                revenueBreakdown.map((row, index) => (
                  <tr
                    key={`${row.date}-${index}`}
                    className={
                      index % 2 === 1 ? "bg-lightgray dark:bg-darkgray" : ""
                    }
                  >
                    <td className="px-3 py-5">{row.date}</td>
                    <td className="px-3 py-5 tabular-nums">
                      {row.donors.toLocaleString()}
                    </td>
                    <td className="px-3 py-5 tabular-nums">
                      {formatMoney(row.totalContributions)}
                    </td>
                    <td className="px-3 py-5 font-medium tabular-nums text-success">
                      {row.hasExactNet
                        ? formatMicro5Money(row.netPayoutMicro5)
                        : formatMoney(row.netPayout)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </CardBox>
    </div>
  );
}