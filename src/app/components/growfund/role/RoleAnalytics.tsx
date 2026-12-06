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

const PAID_STATUS_SET = new Set([
  "paid",
  "completed",
  "complete",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_PAYMENT_SET = new Set([
  "pending",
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

interface IntervalBucket {
  label: string;
  startMs: number;
  endMs: number;
}

interface BreakdownItem {
  date: string;
  donors: number;
  totalDonation: number;
  netDonationMicro5: number;
}

interface AnalyticsBundle {
  campaigns: any[];
  donations: any[];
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
/*                     Dynamic Interval Bucket Builder                        */
/* -------------------------------------------------------------------------- */

function buildIntervalBuckets(
  startDateStr: string,
  endDateStr: string,
  options?: { padShortRanges?: boolean }
): IntervalBucket[] {
  const padShortRanges = options?.padShortRanges ?? true;
  const start = new Date(startDateStr + "T00:00:00");
  const end = new Date(endDateStr + "T00:00:00");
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

  if (padShortRanges) {
    if (diffDays === 0) {
      actualStart.setDate(start.getDate() - 5);
      actualEnd.setDate(start.getDate() + 6);
    } else if (diffDays > 0 && diffDays <= 12) {
      const pad = 12 - diffDays;
      const padStart = Math.floor(pad / 2);
      const padEnd = pad - padStart;
      actualStart.setDate(start.getDate() - padStart);
      actualEnd.setDate(end.getDate() + padEnd);
    }
  }

  const adjustedDiff = Math.round(
    (actualEnd.getTime() - actualStart.getTime()) / (1000 * 60 * 60 * 24)
  );
  const floorMs = new Date(actualStart).setHours(0, 0, 0, 0);
  const ceilMs = new Date(actualEnd).setHours(23, 59, 59, 999);
  const sameYear = actualStart.getFullYear() === actualEnd.getFullYear();
  const buckets: IntervalBucket[] = [];

  if (adjustedDiff <= 12) {
    for (
      let d = new Date(actualStart);
      d <= actualEnd;
      d.setDate(d.getDate() + 1)
    ) {
      const lbl = d.toLocaleDateString(
        "en-US",
        !padShortRanges && adjustedDiff === 0
          ? { month: "short", day: "numeric", year: "numeric" }
          : sameYear
            ? { month: "short", day: "numeric" }
            : { month: "short", day: "numeric", year: "2-digit" }
      );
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
        startMs: Math.max(currentMonth.getTime(), floorMs),
        endMs: Math.min(nextMonth.getTime() - 1, ceilMs),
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
      const rawStartMs = new Date(y, (q - 1) * 3, 1).getTime();
      const rawEndMs = new Date(y, q * 3, 0, 23, 59, 59, 999).getTime();
      buckets.push({
        label: lbl,
        startMs: Math.max(rawStartMs, floorMs),
        endMs: Math.min(rawEndMs, ceilMs),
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

/* -------------------------------------------------------------------------- */
/*                         Data & Identity Helpers                            */
/* -------------------------------------------------------------------------- */

function parseJsonObj(raw: any): Record<string, any> | null {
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
  return typeof raw === "object" && !Array.isArray(raw) ? raw : null;
}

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
    lower === "unknown donor" ||
    lower === "—"
  );
}

function isAnonymousFlag(r: any): boolean {
  const v = r?.is_anonymous ?? r?.anonymous;
  return (
    v === true ||
    v === 1 ||
    String(v ?? "").trim().toLowerCase() === "true" ||
    String(v ?? "").trim() === "1"
  );
}

function rows(v: any): any[] {
  if (Array.isArray(v)) return v;
  if (Array.isArray(v?.data?.results)) return v.data.results;
  if (Array.isArray(v?.data)) return v.data;
  if (Array.isArray(v?.data?.data)) return v.data.data;
  if (Array.isArray(v?.donations)) return v.donations;
  if (Array.isArray(v?.donors)) return v.donors;
  if (Array.isArray(v?.campaigns)) return v.campaigns;
  if (Array.isArray(v?.paginated?.results)) return v.paginated.results;
  if (Array.isArray(v?.results)) return v.results;
  return [];
}

function totalFromMeta(v: any, fallbackCount: number): number {
  const candidates = [
    v?.data?.total,
    v?.total,
    v?.data?.pagination?.total,
    v?.pagination?.total,
    v?.paginated?.total,
    v?.data?.data?.total,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return fallbackCount;
}

function isD1Response(res: Response, json: any): boolean {
  const sourceHeader = String(res.headers.get("X-Hiilbox-Source") ?? "")
    .trim()
    .toLowerCase();
  if (sourceHeader === "d1-edge") return true;
  return Boolean(
    json &&
      typeof json === "object" &&
      json.pagination &&
      json.paginated &&
      Array.isArray(json.data)
  );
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

function donationId(r: any): string {
  return String(first(r, "id", "donation_id", "uid") ?? "").trim();
}

function donationAmountMicro5(r: any): number {
  return dollarsToMicro5(
    first(r, "amount", "donation_amount", "total", "gross_amount", "order_total")
  );
}

function donationAmount(r: any): number {
  return micro5ToNumber(donationAmountMicro5(r));
}

/**
 * Computes exact 5-decimal net amount (`amount - gateway_fee - platform_fee`)
 * directly from minor-unit fees whenever fee columns exist so 2-decimal `net_amount`
 * fields from legacy endpoints never round away fractional cent fees.
 */
function donationNetMicro5(r: any): number {
  const hasFeeFields =
    (r?.gateway_fee !== undefined && r?.gateway_fee !== null) ||
    (r?.processing_fee !== undefined && r?.processing_fee !== null) ||
    (r?.platform_fee !== undefined && r?.platform_fee !== null);

  if (hasFeeFields) {
    const grossMicro5 = donationAmountMicro5(r);
    const gatewayRaw =
      r?.gateway_fee !== undefined &&
      r?.gateway_fee !== null &&
      Number(r.gateway_fee) !== 0
        ? r.gateway_fee
        : r?.processing_fee ?? r?.payment_gateway_fee ?? 0;
    const gatewayMicro5 = centsToMicro5(gatewayRaw);
    const platformMicro5 = centsToMicro5(r?.platform_fee ?? 0);
    return Math.max(0, grossMicro5 - gatewayMicro5 - platformMicro5);
  }

  const direct = first(
    r,
    "net_amount",
    "amount_after_fees",
    "net",
    "net_donation"
  );
  if (direct !== undefined && direct !== null && String(direct).trim() !== "") {
    return dollarsToMicro5(direct);
  }

  return donationAmountMicro5(r);
}

function donationStatus(r: any): string {
  const raw = String(first(r, "status", "donation_status") ?? "")
    .trim()
    .toLowerCase();
  if (raw) return raw;
  return String(first(r, "payment_status", "order_status") ?? "")
    .trim()
    .toLowerCase();
}

function isSuccessful(r: any): boolean {
  const rawStatus = String(first(r, "status", "donation_status") ?? "")
    .trim()
    .toLowerCase();
  const payStatus = String(first(r, "payment_status", "order_status") ?? "")
    .trim()
    .toLowerCase();

  if (EXCLUDED_STATUS_SET.has(rawStatus) || EXCLUDED_STATUS_SET.has(payStatus)) {
    return false;
  }
  if (payStatus && NON_COMPLETED_PAYMENT_SET.has(payStatus)) {
    return false;
  }
  if (payStatus) {
    return PAID_STATUS_SET.has(payStatus);
  }
  return PAID_STATUS_SET.has(rawStatus);
}

function donationDate(r: any): Date | null {
  const raw = first(
    r,
    "created_at",
    "date_created",
    "date",
    "created",
    "paid_at",
    "completed_at"
  );
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  if (str.length === 10 && str[4] === "-" && str[7] === "-") {
    const localDay = new Date(str + "T00:00:00");
    return Number.isNaN(localDay.getTime()) ? null : localDay;
  }
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const d = new Date(normalized);
  return !Number.isNaN(d.getTime()) ? d : null;
}

function campaignId(r: any): number {
  const parsedCamp = parseJsonObj(r?.campaign);
  const raw = r?.campaign_id ?? parsedCamp?.id ?? r?.campaign?.id ?? r?.fund_id ?? 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function campaignTitle(r: any): string {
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

function extractEntityId(raw: any): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  if (typeof raw === "number" || typeof raw === "string") {
    const trimmed = String(raw).trim();
    if (trimmed.startsWith("{")) {
      const parsed = parseJsonObj(trimmed);
      const pid = Number(parsed?.id ?? parsed?.ID ?? parsed?.user_id ?? 0);
      return Number.isFinite(pid) && pid > 0 ? pid : 0;
    }
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  if (typeof raw === "object") {
    const n = Number(raw?.id ?? raw?.ID ?? raw?.user_id ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  return 0;
}

function isListedAsFundraiser(campaign: any, userId: number): boolean {
  if (!campaign || !userId) return false;
  const st = String(campaign?.status ?? "").trim().toLowerCase();
  if (EXCLUDED_STATUS_SET.has(st)) return false;

  const ownerIds = [
    extractEntityId(campaign?.fundraiser),
    extractEntityId(campaign?.fundraiser_id),
    extractEntityId(campaign?.author),
    extractEntityId(campaign?.author_id),
    extractEntityId(campaign?.creator),
    extractEntityId(campaign?.creator_id),
    extractEntityId(campaign?.user_id),
    extractEntityId(campaign?.created_by),
    extractEntityId(campaign?.owner_id),
  ].filter((n) => n > 0);

  return ownerIds.includes(userId);
}

function extractDonorId(r: any): number {
  const d = parseJsonObj(r?.donor) ?? parseJsonObj(r?.user) ?? {};
  const n = Number(
    d?.id ?? d?.ID ?? d?.user_id ?? r?.donor_id ?? r?.user_id ?? 0
  );
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function extractRawDonorEmail(r: any): string {
  const d = parseJsonObj(r?.donor) ?? parseJsonObj(r?.user) ?? {};
  return cleanText(
    d?.email ??
      d?.user_email ??
      r?.donor_email ??
      r?.email ??
      r?.user_email ??
      ""
  ).toLowerCase();
}

/**
 * Role-aware donor name resolution:
 * - Fundraiser mode: returns `"Anonymous"` whenever `is_anonymous` is true.
 * - Admin mode: ALWAYS reveals `first_name` + `last_name` from `r.donor` (even if `is_anonymous` is true).
 */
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
    r?.donor_name,
    r?.full_name,
    r?.display_name,
    r?.name,
  ]) {
    const cleaned = cleanText(candidate);
    if (cleaned && !isPlaceholderName(cleaned)) return cleaned;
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
    if (cleaned) return cleaned;
  }

  return isAnonymousFlag(r) ? "Anonymous" : "Guest";
}

function resolveDonorEmailForRole(r: any, isAdmin: boolean): string {
  if (!isAdmin && isAnonymousFlag(r)) {
    return "";
  }
  return extractRawDonorEmail(r);
}

function buildEmailToIdMap(list: any[], isAdmin: boolean): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < list.length; i += 1) {
    const r = list[i];
    if (!isAdmin && isAnonymousFlag(r)) continue;
    const id = extractDonorId(r);
    const email = extractRawDonorEmail(r);
    if (id > 0 && email && !map.has(email)) {
      map.set(email, id);
    }
  }
  return map;
}

function resolveDonorKey(
  r: any,
  fallbackIndex: number,
  isAdmin: boolean,
  emailToId: Map<string, number>
): string {
  if (!isAdmin && isAnonymousFlag(r)) {
    return "anon:" + (donationId(r) || String(fallbackIndex));
  }

  const directId = extractDonorId(r);
  const email = extractRawDonorEmail(r);
  const resolvedId = directId > 0 ? directId : email ? emailToId.get(email) ?? 0 : 0;

  if (resolvedId > 0) {
    return "id:" + String(resolvedId);
  }
  if (email) {
    return "email:" + email;
  }
  return "guest:" + (donationId(r) || String(fallbackIndex));
}

function campaignName(c: any): string {
  const title = cleanText(first(c, "title", "name", "post_title"));
  if (title) return title;
  const id = first(c, "id", "ID", "campaign_id");
  return id ? "Campaign #" + String(id) : "Campaign";
}

function campaignGoal(c: any): number {
  return num(c, "goal_amount", "goal", "target_amount", "funding_goal");
}

function formatDate(d: Date | null): string {
  if (!d) return "—";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function bucketSeries(
  allPaidDonations: any[],
  buckets: IntervalBucket[],
  mode: "revenue" | "donors",
  useNetAmount: boolean,
  isAdmin: boolean,
  emailToId: Map<string, number>
) {
  if (buckets.length === 0) return [];

  const totalsMicro5ByIdx = new Array<number>(buckets.length).fill(0);
  const setsByIdx = buckets.map(() => new Set<string>());

  for (let idx = 0; idx < allPaidDonations.length; idx += 1) {
    const r = allPaidDonations[idx];
    const dt = donationDate(r);
    if (!dt) continue;
    const ts = dt.getTime();
    const bIdx = buckets.findIndex((b) => ts >= b.startMs && ts <= b.endMs);
    if (bIdx === -1) continue;

    if (mode === "revenue") {
      totalsMicro5ByIdx[bIdx] += useNetAmount
        ? donationNetMicro5(r)
        : donationAmountMicro5(r);
    } else {
      setsByIdx[bIdx].add(resolveDonorKey(r, idx, isAdmin, emailToId));
    }
  }

  return buckets.map((b, idx) => ({
    label: b.label,
    value:
      mode === "revenue"
        ? micro5ToNumber(totalsMicro5ByIdx[idx])
        : setsByIdx[idx].size,
  }));
}

function resolveRangeBounds(
  range: DateRangeKey,
  customStart: string,
  customEnd: string
): { startMs: number | null; endMs: number | null } {
  if (range === "custom") {
    const startMs = customStart
      ? new Date(customStart + "T00:00:00.000").getTime()
      : null;
    const endMs = customEnd
      ? new Date(customEnd + "T23:59:59.999").getTime()
      : null;
    if (startMs !== null && endMs !== null && startMs > endMs) {
      return { startMs: endMs, endMs: startMs };
    }
    return { startMs, endMs };
  }

  if (range === "all") {
    return { startMs: null, endMs: null };
  }

  const preset = getDateRange(range);
  const startMs = preset.start
    ? new Date(
        preset.start.getFullYear(),
        preset.start.getMonth(),
        preset.start.getDate(),
        0,
        0,
        0,
        0
      ).getTime()
    : null;
  const endMs = preset.end
    ? new Date(
        preset.end.getFullYear(),
        preset.end.getMonth(),
        preset.end.getDate(),
        23,
        59,
        59,
        999
      ).getTime()
    : null;

  return { startMs, endMs };
}

function dedupePaidDonations(rawList: any[], allowedIds?: Set<number>): any[] {
  const seenIds = new Set<string>();
  const seenFallback = new Set<string>();
  const result: any[] = [];

  for (let idx = 0; idx < rawList.length; idx += 1) {
    const d = rawList[idx];
    if (allowedIds) {
      const cid = campaignId(d);
      if (!cid || !allowedIds.has(cid)) continue;
    }
    if (!isSuccessful(d)) continue;

    const idKey = donationId(d);
    if (idKey) {
      if (seenIds.has(idKey)) continue;
      seenIds.add(idKey);
      result.push(d);
      continue;
    }

    const fbKey =
      String(campaignId(d)) +
      "|" +
      String(donationDate(d)?.getTime() ?? 0) +
      "|" +
      String(donationAmountMicro5(d)) +
      "|" +
      String(idx);
    if (seenFallback.has(fbKey)) continue;
    seenFallback.add(fbKey);
    result.push(d);
  }

  return result;
}

function mergeCampaigns(sources: any[][]): any[] {
  const byId = new Map<string, any>();

  for (let sIdx = 0; sIdx < sources.length; sIdx += 1) {
    const list = sources[sIdx];
    for (let idx = 0; idx < list.length; idx += 1) {
      const c = list[idx];
      const st = String(c?.status ?? "").trim().toLowerCase();
      if (EXCLUDED_STATUS_SET.has(st)) continue;

      const idNum = Number(c?.id ?? c?.ID ?? c?.campaign_id ?? 0);
      const key =
        idNum > 0
          ? "id:" + String(idNum)
          : "row:" + String(sIdx) + ":" + String(idx);
      const existing = byId.get(key);
      if (!existing) {
        byId.set(key, c);
      } else {
        byId.set(key, {
          ...existing,
          ...c,
          title: cleanText(c?.title) || cleanText(existing?.title),
          goal_amount:
            Number(c?.goal_amount ?? 0) > 0
              ? c.goal_amount
              : existing?.goal_amount,
          fundraiser: c?.fundraiser ?? existing?.fundraiser,
          author: c?.author ?? existing?.author,
        });
      }
    }
  }

  return Array.from(byId.values());
}

function hasCompleteDonationMetadata(donationList: any[]): boolean {
  if (donationList.length === 0) return true;
  return donationList.some(
    (d: any) =>
      d?.campaign_id !== undefined ||
      d?.campaign !== undefined ||
      d?.donor !== undefined ||
      d?.donor_id !== undefined
  );
}

/* -------------------------------------------------------------------------- */
/*              Fast D1 Batched Endpoint + WP Fallback Fetchers               */
/* -------------------------------------------------------------------------- */

async function fetchPaginatedEndpoint(
  urlPath: string,
  headers: Record<string, string>,
  perPage = 1000
): Promise<{ list: any[]; fromD1: boolean }> {
  const allRows: any[] = [];
  let currentPage = 1;
  let detectedD1 = false;

  while (true) {
    const sep = urlPath.includes("?") ? "&" : "?";
    const fullUrl =
      urlPath +
      sep +
      "page=" +
      String(currentPage) +
      "&per_page=" +
      String(perPage);

    const res = await fetch(fullUrl, { headers, cache: "no-store" });
    const json: any = await res.json().catch(() => null);

    if (!res.ok || !json) {
      if (currentPage === 1) {
        throw new Error(json?.message || "Unable to load analytics data.");
      }
      break;
    }

    if (currentPage === 1) {
      detectedD1 = isD1Response(res, json);
    }

    const pageRows = rows(json);
    allRows.push(...pageRows);

    const expectedTotal = totalFromMeta(json, allRows.length);
    const hasMore =
      json?.data?.has_more === true ||
      json?.has_more === true ||
      (expectedTotal > 0 && allRows.length < expectedTotal);

    if (pageRows.length === 0) break;
    if (!hasMore && pageRows.length < perPage) break;

    currentPage += 1;
    if (currentPage > 500) break;
  }

  return { list: allRows, fromD1: detectedD1 };
}

async function fetchFundraiserAnalyticsBundle(
  userId: number
): Promise<AnalyticsBundle> {
  const token = localStorage.getItem("access_token") || "";
  const headers = { Authorization: "Bearer " + token };

  // Never filter `/api/dashboard/campaigns` by donation dates so older campaigns remain included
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
    throw new Error(dj?.message || "Unable to load donations.");
  }
  if (!cr.ok) {
    throw new Error(cj?.message || "Unable to load campaigns.");
  }

  const fundraiserCampaigns = rows(cj).filter((c: any) =>
    isListedAsFundraiser(c, userId)
  );
  const allowedCampaignIds = new Set<number>(
    fundraiserCampaigns
      .map((c: any) => Number(c?.id ?? c?.ID ?? 0))
      .filter((cid) => cid > 0)
  );

  return {
    campaigns: fundraiserCampaigns,
    donations: dedupePaidDonations(rows(dj), allowedCampaignIds),
  };
}

async function fetchAdminAnalyticsBundle(
  isAllDates: boolean,
  rangeStart: string,
  rangeEnd: string,
  fetchStart: string,
  fetchEnd: string
): Promise<AnalyticsBundle> {
  const token = localStorage.getItem("access_token") || "";
  const headers = { Authorization: "Bearer " + token };

  // 1. Primary Fast Path: Single D1 batched `type=role-analytics` request
  try {
    const fastQs = new URLSearchParams({ type: "role-analytics" });
    if (isAllDates) {
      fastQs.set("all_dates", "1");
    } else {
      if (rangeStart) fastQs.set("start_date", rangeStart);
      if (rangeEnd) fastQs.set("end_date", rangeEnd);
      if (fetchStart) fastQs.set("fetch_start", fetchStart);
      if (fetchEnd) fastQs.set("fetch_end", fetchEnd);
    }

    const fastRes = await fetch(
      "/api/admin/growfund/analytics?" + fastQs.toString(),
      { headers, cache: "no-store" }
    );
    const fastJson: any = await fastRes.json().catch(() => null);
    const fastPayload =
      fastRes.ok && fastJson?.data && typeof fastJson.data === "object"
        ? fastJson.data
        : null;

    if (
      fastPayload &&
      Array.isArray(fastPayload.campaigns) &&
      Array.isArray(fastPayload.donations) &&
      hasCompleteDonationMetadata(fastPayload.donations)
    ) {
      return {
        campaigns: mergeCampaigns([fastPayload.campaigns]),
        donations: dedupePaidDonations(fastPayload.donations),
      };
    }
  } catch {
    // Fall through to secondary D1 / WordPress fallback
  }

  // 2. Secondary Path: `dashboard-overview` (when updated with campaign_id + donor) + full campaigns list
  const campFirstPromise = fetchPaginatedEndpoint(
    "/api/admin/growfund/campaigns?status=all",
    headers,
    1000
  ).catch(() => ({ list: [] as any[], fromD1: false }));

  try {
    const ovQs = new URLSearchParams({ type: "dashboard-overview" });
    if (!isAllDates) {
      if (rangeStart) ovQs.set("start_date", rangeStart);
      if (rangeEnd) ovQs.set("end_date", rangeEnd);
      if (fetchStart) ovQs.set("fetch_start", fetchStart);
      if (fetchEnd) ovQs.set("fetch_end", fetchEnd);
    } else {
      ovQs.set("start_date", "2000-01-01");
      ovQs.set("end_date", formatDateParam(new Date()));
      ovQs.set("fetch_start", "2000-01-01");
      ovQs.set("fetch_end", formatDateParam(new Date()));
    }

    const [ovRes, campFirst] = await Promise.all([
      fetch("/api/admin/growfund/analytics?" + ovQs.toString(), {
        headers,
        cache: "no-store",
      }),
      campFirstPromise,
    ]);

    const ovJson: any = await ovRes.json().catch(() => null);
    const ovPayload =
      ovRes.ok && ovJson?.data && typeof ovJson.data === "object"
        ? ovJson.data
        : null;

    if (
      ovPayload &&
      Array.isArray(ovPayload.donations) &&
      hasCompleteDonationMetadata(ovPayload.donations)
    ) {
      return {
        campaigns: mergeCampaigns([
          campFirst.list,
          Array.isArray(ovPayload.top_campaigns) ? ovPayload.top_campaigns : [],
          Array.isArray(ovPayload.campaigns) ? ovPayload.campaigns : [],
        ]),
        donations: dedupePaidDonations(ovPayload.donations),
      };
    }
  } catch {
    // Fall through to WordPress paginated fallback
  }

  // 3. Automatic WordPress / Paginated Fallback
  const campFirst = await campFirstPromise;
  let extraCampRows: any[] = [];

  if (!campFirst.fromD1) {
    const extraStatuses = ["pending", "rejected", "draft"];
    const extraResults = await Promise.allSettled(
      extraStatuses.map((st) =>
        fetchPaginatedEndpoint(
          "/api/admin/growfund/campaigns?status=" + st,
          headers,
          500
        )
      )
    );
    for (const r of extraResults) {
      if (r.status === "fulfilled") {
        extraCampRows = extraCampRows.concat(r.value.list);
      }
    }
  }

  const donQs = new URLSearchParams({
    status: "completed,complete,paid,approved,success,successful",
    orderby: "id",
    order: "desc",
    include_summary: "0",
  });
  if (!isAllDates) {
    if (fetchStart) donQs.set("start_date", fetchStart);
    if (fetchEnd) donQs.set("end_date", fetchEnd);
  }

  const donFirst = await fetchPaginatedEndpoint(
    "/api/admin/growfund/donations/paginated?" + donQs.toString(),
    headers,
    1000
  );

  return {
    campaigns: mergeCampaigns([campFirst.list, extraCampRows]),
    donations: dedupePaidDonations(donFirst.list),
  };
}

export default function RoleAnalytics() {
  const [role, setRole] = useState<DashboardRole>("guest");
  const [range, setRange] = useState<DateRangeKey>("this_year");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedCustomRef = useRef<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  useEffect(() => {
    setRole(dashboardRole(savedDashboardUser()));
  }, []);

  const currentUser = savedDashboardUser();
  const currentUserId = Number(
    currentUser?.id ?? currentUser?.ID ?? currentUser?.user_id ?? 0
  );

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
      return { mode: "custom" as DateRangeKey, ...lastCommittedCustomRef.current };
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

  // Compute padded fetch window so short presets (e.g. Today / Last 7 days) populate context chart points
  const fetchWindow = useMemo(() => {
    if (activeRange.mode === "all" || !activeRange.start || !activeRange.end) {
      return { fetchStart: "", fetchEnd: "" };
    }
    const padded = buildIntervalBuckets(activeRange.start, activeRange.end, {
      padShortRanges: true,
    });
    if (padded.length === 0) {
      return { fetchStart: activeRange.start, fetchEnd: activeRange.end };
    }
    return {
      fetchStart: formatDateParam(new Date(padded[0].startMs)),
      fetchEnd: formatDateParam(new Date(padded[padded.length - 1].endMs)),
    };
  }, [activeRange.mode, activeRange.start, activeRange.end]);

  // Fundraiser fetches once and filters client-side in 0ms; Admin fetches lean D1 batch per window
  const swrKey = useMemo(() => {
    if (role === "fundraiser") {
      return ["role_analytics_fundraiser", currentUserId] as const;
    }
    if (role === "admin") {
      return [
        "role_analytics_admin",
        activeRange.mode === "all" ? "all" : "range",
        activeRange.start,
        activeRange.end,
        fetchWindow.fetchStart,
        fetchWindow.fetchEnd,
      ] as const;
    }
    return null;
  }, [
    role,
    currentUserId,
    activeRange.mode,
    activeRange.start,
    activeRange.end,
    fetchWindow.fetchStart,
    fetchWindow.fetchEnd,
  ]);

  const {
    data: bundle,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR<AnalyticsBundle>(
    swrKey,
    (keyParts) => {
      if (keyParts[0] === "role_analytics_fundraiser") {
        return fetchFundraiserAnalyticsBundle(Number(keyParts[1] || 0));
      }
      return fetchAdminAnalyticsBundle(
        keyParts[1] === "all",
        String(keyParts[2] || ""),
        String(keyParts[3] || ""),
        String(keyParts[4] || ""),
        String(keyParts[5] || "")
      );
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const donations = bundle?.donations ?? [];
  const campaigns = bundle?.campaigns ?? [];
  const loading = isLoading;
  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load analytics."
    : "";

  const isFundraiser = role === "fundraiser";
  const isAdmin = role === "admin";

  // Lookup map of all non-trashed campaigns by ID (includes campaigns started in any year)
  const campaignLookup = useMemo(() => {
    const map = new Map<number, { title: string; goal: number }>();
    for (let i = 0; i < campaigns.length; i += 1) {
      const c = campaigns[i];
      const cid = Number(c?.id ?? c?.ID ?? c?.campaign_id ?? 0);
      if (cid > 0) {
        map.set(cid, {
          title: campaignName(c),
          goal: campaignGoal(c),
        });
      }
    }
    return map;
  }, [campaigns]);

  const allPaidDonations = useMemo(
    () => donations.filter((r) => isSuccessful(r) && Boolean(donationDate(r))),
    [donations]
  );

  const emailToId = useMemo(
    () => buildEmailToIdMap(allPaidDonations, isAdmin),
    [allPaidDonations, isAdmin]
  );

  // Paid donations strictly within the selected date bounds
  const successful = useMemo(() => {
    const { startMs, endMs } = resolveRangeBounds(
      activeRange.mode,
      activeRange.start,
      activeRange.end
    );

    return allPaidDonations.filter((r) => {
      const d = donationDate(r);
      if (!d) return false;
      const ts = d.getTime();
      if (startMs !== null && ts < startMs) return false;
      if (endMs !== null && ts > endMs) return false;
      return true;
    });
  }, [allPaidDonations, activeRange.mode, activeRange.start, activeRange.end]);

  // 1. Summary Cards
  const stats = useMemo(() => {
    let grossMicro5 = 0;
    let netMicro5 = 0;
    const periodDonors = new Set<string>();

    for (let idx = 0; idx < successful.length; idx += 1) {
      const r = successful[idx];
      grossMicro5 += donationAmountMicro5(r);
      netMicro5 += donationNetMicro5(r);
      periodDonors.add(resolveDonorKey(r, idx, isAdmin, emailToId));
    }

    const total = micro5ToNumber(grossMicro5);
    const net = micro5ToNumber(netMicro5);
    const donationCount = successful.length;

    const averageMicro5 =
      donationCount > 0
        ? Math.trunc((isFundraiser ? netMicro5 : grossMicro5) / donationCount)
        : 0;
    const average =
      donationCount > 0
        ? (isFundraiser ? net : total) / donationCount
        : 0;

    return {
      total,
      net,
      netMicro5,
      average,
      averageMicro5,
      donors: periodDonors.size,
    };
  }, [successful, isFundraiser, isAdmin, emailToId]);

  const intervalBounds = useMemo(() => {
    const todayStr = formatDateParam(new Date());

    if (activeRange.start && activeRange.end) {
      return { start: activeRange.start, end: activeRange.end };
    }

    const dates = allPaidDonations
      .map(donationDate)
      .filter((d): d is Date => d !== null)
      .sort((a, b) => a.getTime() - b.getTime());

    if (dates.length > 0) {
      const earliestStr = formatDateParam(dates[0]);
      const latestStr = formatDateParam(dates[dates.length - 1]);
      return earliestStr <= latestStr
        ? { start: earliestStr, end: latestStr }
        : { start: earliestStr, end: todayStr };
    }

    const fallbackYearStart = String(new Date().getFullYear()) + "-01-01";
    return { start: fallbackYearStart, end: todayStr };
  }, [allPaidDonations, activeRange.start, activeRange.end]);

  const chartBuckets = useMemo(
    () =>
      buildIntervalBuckets(intervalBounds.start, intervalBounds.end, {
        padShortRanges: true,
      }),
    [intervalBounds.start, intervalBounds.end]
  );

  const breakdownBuckets = useMemo(
    () =>
      buildIntervalBuckets(intervalBounds.start, intervalBounds.end, {
        padShortRanges: false,
      }),
    [intervalBounds.start, intervalBounds.end]
  );

  // 2. Revenue & Donor Trend Charts
  const revenue = useMemo(
    () =>
      bucketSeries(
        allPaidDonations,
        chartBuckets,
        "revenue",
        isFundraiser,
        isAdmin,
        emailToId
      ),
    [allPaidDonations, chartBuckets, isFundraiser, isAdmin, emailToId]
  );

  const donorTrend = useMemo(
    () =>
      bucketSeries(
        allPaidDonations,
        chartBuckets,
        "donors",
        isFundraiser,
        isAdmin,
        emailToId
      ),
    [allPaidDonations, chartBuckets, isFundraiser, isAdmin, emailToId]
  );

  // 3. Revenue Breakdown Table
  const revenueBreakdown: BreakdownItem[] = useMemo(() => {
    if (breakdownBuckets.length === 0) return [];

    const groups = breakdownBuckets.map((b) => ({
      date: b.label,
      donors: new Set<string>(),
      totalMicro5: 0,
      netMicro5: 0,
    }));

    for (let dIdx = 0; dIdx < successful.length; dIdx += 1) {
      const donation = successful[dIdx];
      const dt = donationDate(donation);
      if (!dt) continue;
      const ts = dt.getTime();
      const idx = breakdownBuckets.findIndex(
        (b) => ts >= b.startMs && ts <= b.endMs
      );
      if (idx === -1) continue;

      const current = groups[idx];
      current.donors.add(resolveDonorKey(donation, dIdx, isAdmin, emailToId));
      current.totalMicro5 += isFundraiser
        ? donationNetMicro5(donation)
        : donationAmountMicro5(donation);
      current.netMicro5 += donationNetMicro5(donation);
    }

    return [...groups].reverse().map((row) => ({
      date: row.date,
      donors: row.donors.size,
      totalDonation: micro5ToNumber(row.totalMicro5),
      netDonationMicro5: row.netMicro5,
    }));
  }, [successful, breakdownBuckets, isFundraiser, isAdmin, emailToId]);

  // 4. Top Campaigns (Only campaigns with >= 1 paid donation in the selected period)
  const topCampaigns = useMemo(() => {
    const map = new Map<
      number,
      {
        id: number;
        title: string;
        totalMicro5: number;
        count: number;
        donors: Set<string>;
        goal: number;
      }
    >();

    for (let idx = 0; idx < successful.length; idx += 1) {
      const r = successful[idx];
      const cid = campaignId(r);
      if (!cid) continue;

      let entry = map.get(cid);
      if (!entry) {
        const meta = campaignLookup.get(cid);
        const fallbackGoal = num(
          r,
          "campaign_goal",
          "campaign.goal_amount",
          "campaign.goal"
        );
        entry = {
          id: cid,
          title:
            meta?.title ||
            campaignTitle(r) ||
            "Campaign #" + String(cid),
          totalMicro5: 0,
          count: 0,
          donors: new Set<string>(),
          goal: meta?.goal && meta.goal > 0 ? meta.goal : fallbackGoal,
        };
      }

      entry.totalMicro5 += isFundraiser
        ? donationNetMicro5(r)
        : donationAmountMicro5(r);
      entry.count += 1;
      entry.donors.add(resolveDonorKey(r, idx, isAdmin, emailToId));
      map.set(cid, entry);
    }

    return Array.from(map.values())
      .filter((item) => item.count > 0)
      .sort(
        (a, b) =>
          b.totalMicro5 - a.totalMicro5 ||
          b.count - a.count ||
          b.donors.size - a.donors.size
      )
      .slice(0, 5)
      .map(({ totalMicro5, ...rest }) => ({
        ...rest,
        totalMicro5,
        total: micro5ToNumber(totalMicro5),
      }));
  }, [successful, campaignLookup, isFundraiser, isAdmin, emailToId]);

  // 5. Top Donors (Admin sees real donor names even if anonymous; Fundraiser sees "Anonymous")
  const topDonors = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        email: string;
        totalMicro5: number;
        count: number;
      }
    >();

    for (let idx = 0; idx < successful.length; idx += 1) {
      const r = successful[idx];
      const key = resolveDonorKey(r, idx, isAdmin, emailToId);
      const resolvedName = resolveDonorName(r, isAdmin);
      const resolvedEmail = resolveDonorEmailForRole(r, isAdmin);

      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          name: resolvedName,
          email: resolvedEmail,
          totalMicro5: isFundraiser
            ? donationNetMicro5(r)
            : donationAmountMicro5(r),
          count: 1,
        });
      } else {
        if (isPlaceholderName(existing.name) && !isPlaceholderName(resolvedName)) {
          existing.name = resolvedName;
        }
        if (!existing.email && resolvedEmail) {
          existing.email = resolvedEmail;
        }
        existing.totalMicro5 += isFundraiser
          ? donationNetMicro5(r)
          : donationAmountMicro5(r);
        existing.count += 1;
      }
    }

    return Array.from(map.values())
      .sort(
        (a, b) =>
          b.totalMicro5 - a.totalMicro5 || b.count - a.count
      )
      .slice(0, 5)
      .map(({ totalMicro5, ...rest }) => ({
        ...rest,
        totalMicro5,
        total: micro5ToNumber(totalMicro5),
      }));
  }, [successful, isFundraiser, isAdmin, emailToId]);

  // 6. Recent Donations (Latest 6 in selected period)
  const recent = useMemo(
    () =>
      [...successful]
        .sort(
          (a, b) =>
            (donationDate(b)?.getTime() || 0) -
              (donationDate(a)?.getTime() || 0) ||
            Number(donationId(b) || 0) - Number(donationId(a) || 0)
        )
        .slice(0, 6),
    [successful]
  );

  if (role === "donor" || role === "guest") {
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
      categories: revenue.map((x) => x.label),
      axisBorder: { show: false },
      axisTicks: { show: false },
      labels: { style: { colors: "#7c8798" } },
    },
    yaxis: {
      min: 0,
      labels: {
        formatter: (v: number) =>
          isFundraiser ? formatMicro5Money(dollarsToMicro5(v)) : formatMoney(v),
        style: { colors: "#7c8798" },
      },
    },
    tooltip: {
      y: {
        formatter: (v: number) =>
          isFundraiser ? formatMicro5Money(dollarsToMicro5(v)) : formatMoney(v),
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
      categories: donorTrend.map((x) => x.label),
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
    colors: ["#9b63ff"],
    fill: {
      type: "gradient",
      gradient: { opacityFrom: 0.2, opacityTo: 0.02 },
    },
  };

  const cards = [
    {
      label: isFundraiser ? "Total Net Donation" : "Total Donation",
      value: isFundraiser
        ? formatMicro5Money(stats.netMicro5)
        : formatMoney(stats.total),
      bg: "bg-[#e6f5fc]",
      icon: "solar:hand-money-line-duotone",
    },
    {
      label: "Net Donation",
      value: formatMicro5Money(stats.netMicro5),
      bg: "bg-[#e7f7ef]",
      icon: "solar:wallet-money-line-duotone",
    },
    {
      label: isFundraiser ? "Average Net Donation" : "Average Donation",
      value: isFundraiser
        ? formatMicro5Money(stats.averageMicro5)
        : formatMoney(stats.average),
      bg: "bg-[#f3eafd]",
      icon: "solar:chart-2-line-duotone",
    },
    {
      label: "Total Donors",
      value: String(stats.donors),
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
              ? "Net performance data from donations to campaigns where you are listed as a fundraiser."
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
          {isFundraiser ? "Net Revenue for Period" : "Revenue for Period"}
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
                  name: isFundraiser ? "Net Revenue" : "Revenue",
                  data: revenue.map((x) => Number(x.value)),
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
                  c.goal > 0 ? Math.min(100, (c.total / c.goal) * 100) : 0;
                return (
                  <div key={c.id}>
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={
                            "/dashboard/campaigns/" + String(c.id) + "/overview"
                          }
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
                            {isFundraiser
                              ? formatMicro5Money(c.totalMicro5)
                              : formatMoney(c.total)}
                          </strong>
                          {c.goal > 0 && <span>of {formatMoney(c.goal)}</span>}
                          <span>•</span>
                          <span>
                            {c.donors.size} Donor{c.donors.size === 1 ? "" : "s"}
                          </span>
                          <span>•</span>
                          <span>
                            {c.count} Donation{c.count === 1 ? "" : "s"}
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
                  { name: "Donors", data: donorTrend.map((x) => x.value) },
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
                      {d.count} donation{d.count === 1 ? "" : "s"}
                      {d.email ? " · " + d.email : ""}
                    </p>
                  </div>
                  <span className="rounded-md bg-lightprimary px-3 py-1.5 text-sm font-semibold tabular-nums text-primary">
                    {isFundraiser
                      ? formatMicro5Money(d.totalMicro5)
                      : formatMoney(d.total)}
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
            {recent.length ? (
              recent.map((r, rIdx) => {
                const singleAmountText = isFundraiser
                  ? formatMicro5Money(donationNetMicro5(r))
                  : formatMoney(donationAmount(r));
                const cid = campaignId(r);
                const metaCamp = cid > 0 ? campaignLookup.get(cid) : undefined;
                const campLabel =
                  metaCamp?.title ||
                  campaignTitle(r) ||
                  (cid > 0 ? "Campaign #" + String(cid) : "Campaign");
                const displayDonorName = resolveDonorName(r, isAdmin);

                return (
                  <div
                    key={donationId(r) || "recent-" + String(rIdx)}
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
                          {displayDonorName}
                        </p>
                      </div>
                      <p className="mt-1 truncate text-sm text-darklink">
                        {campLabel} · {formatDate(donationDate(r))}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="rounded-md bg-lightsuccess px-2.5 py-1 text-sm font-semibold tabular-nums text-success">
                        {singleAmountText}
                      </span>
                      {donationStatus(r) && (
                        <p className="mt-2 text-xs capitalize text-darklink">
                          {donationStatus(r)}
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
          <Icon
            icon="solar:info-circle-line-duotone"
            height={18}
            className="text-darklink"
          />
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[800px] text-left">
            <thead>
              <tr className="border-b border-ld">
                <th className="px-3 py-4 font-medium text-darklink">Date</th>
                <th className="px-3 py-4 font-medium text-darklink">Donors</th>
                <th className="px-3 py-4 font-medium text-darklink">
                  {isFundraiser ? "Net Donation" : "Total Donation"}
                </th>
                <th className="px-3 py-4 font-medium text-darklink">
                  Net Donation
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
                    key={row.date + "-" + String(index)}
                    className={
                      index % 2 === 1 ? "bg-lightgray dark:bg-darkgray" : ""
                    }
                  >
                    <td className="px-3 py-5">{row.date}</td>
                    <td className="px-3 py-5 tabular-nums">
                      {row.donors.toLocaleString()}
                    </td>
                    <td className="px-3 py-5 tabular-nums">
                      {isFundraiser
                        ? formatMicro5Money(row.netDonationMicro5)
                        : formatMoney(row.totalDonation)}
                    </td>
                    <td className="px-3 py-5 tabular-nums">
                      {formatMicro5Money(row.netDonationMicro5)}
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