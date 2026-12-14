"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import CardBox from "@/app/components/shared/CardBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import DatePresetSelect from "@/app/components/growfund/shared/DatePresetSelect";
import {
  formatDateParam,
  getDateRange,
  type DateRangeKey,
} from "@/lib/dashboard/dateRanges";
import { dashboardRole, savedDashboardUser } from "@/lib/dashboard/roles";

type AnyRecord = Record<string, any>;

interface ChartBucket {
  label: string;
  startMs: number;
  endMs: number;
}

interface BreakdownRow {
  date: string;
  donors: number;
  totalDonation: number;
  processingFeesMicro5: number;
  netDonationMicro5: number;
}

const Chart = dynamic(() => import("react-apexcharts"), { ssr: false });

const COMPLETED_STATUSES = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_STATUSES = new Set([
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
 * Shared dynamic interval builder for both the Revenue for Period chart and
 * the Revenue Breakdown table.
 */
function buildIntervalBuckets(
  startDate: string,
  endDate: string,
  options?: { padShortRanges?: boolean }
): ChartBucket[] {
  const padShortRanges = options?.padShortRanges ?? true;
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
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
  const buckets: ChartBucket[] = [];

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
        lbl = m1 === m2 ? `${l1} - ${l2.split(" ")[1]}` : `${l1} - ${l2}`;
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
        label: l1 === l2 ? l1 : `${l1} - ${l2}`,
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
      const lbl = `Q${q} ${y}`;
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

function unwrapPayload(value: any, entityKey?: string): AnyRecord {
  let current = value;

  for (
    let i = 0;
    i < 4 &&
    current &&
    typeof current === "object" &&
    !Array.isArray(current);
    i++
  ) {
    if (
      entityKey &&
      current[entityKey] &&
      typeof current[entityKey] === "object"
    ) {
      return current[entityKey];
    }

    if (
      current.data &&
      typeof current.data === "object" &&
      !Array.isArray(current.data)
    ) {
      current = current.data;
      continue;
    }

    break;
  }

  if (
    entityKey &&
    current?.[entityKey] &&
    typeof current[entityKey] === "object"
  ) {
    return current[entityKey];
  }

  return current && typeof current === "object" ? current : {};
}

function rowsFromPayload(value: any): any[] {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];

  for (const key of [
    "data",
    "items",
    "results",
    "rows",
    "records",
    "donations",
  ]) {
    const rows = rowsFromPayload(value[key]);
    if (rows.length) return rows;
  }

  return [];
}

function findByKeys(input: any, keys: string[]): any {
  if (!input || typeof input !== "object") return undefined;
  for (const key of keys) {
    if (
      Object.prototype.hasOwnProperty.call(input, key) &&
      input[key] !== null &&
      input[key] !== ""
    ) {
      return input[key];
    }
  }
  for (const value of Object.values(input)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const found = findByKeys(value, keys);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function numberFrom(data: AnyRecord, keys: string[]) {
  const value = findByKeys(data, keys);
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function textFrom(data: AnyRecord, keys: string[]) {
  const value = findByKeys(data, keys);
  return value === undefined || value === null ? "" : String(value);
}

function formatMoney(value: number, currency = "USD") {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `$${value.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
}

/* -------------------------------------------------------------------------- */
/*       5-Decimal Exact Financial Helpers (10^-5 Units, No Rounding Up)      */
/* -------------------------------------------------------------------------- */

function decimalToScaledInt(value: unknown, decimals: number): number {
  if (value === null || value === undefined || value === "") return 0;

  let str: string;
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/^[-+]/, "");
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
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

  const [wholePart = "0", fracPart = ""] = str.split(".");
  const scaledFrac = fracPart.slice(0, decimals).padEnd(decimals, "0");
  return Number(wholePart) * Math.pow(10, decimals) + Number(scaledFrac);
}

function dollarsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 5);
}

function centsToMicro5(value: unknown): number {
  return decimalToScaledInt(value, 3);
}

function getCurrencyPrefix(rawCurrency?: string): string {
  const trimmed = String(rawCurrency ?? "$").trim();
  if (
    !trimmed ||
    trimmed === "$" ||
    trimmed.toUpperCase() === "USD" ||
    trimmed.toUpperCase() === "US$"
  ) {
    return "$";
  }
  if (/^[A-Z]{3}$/i.test(trimmed)) {
    try {
      const parts = new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: trimmed.toUpperCase(),
      }).formatToParts(0);
      const sym = parts.find((p) => p.type === "currency")?.value;
      if (sym) {
        return /^[A-Z]{2,3}$/i.test(sym) ? `${sym} ` : sym;
      }
    } catch {
      return `${trimmed.toUpperCase()} `;
    }
  }
  return trimmed;
}

function formatMicro5(micro5: number, rawCurrency?: string): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return `${getCurrencyPrefix(rawCurrency)}${whole.toLocaleString("en-US")}.${frac}`;
}

function micro5ToExactNumber(micro5: number): number {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return Number(`${whole}.${frac}`);
}

function rowAmountMicro5(row: any): number {
  return dollarsToMicro5(
    row?.amount ??
      row?.donation_amount ??
      row?.total ??
      row?.gross_amount ??
      row?.order_total ??
      0
  );
}

function rowGatewayFeeMicro5(row: any): number {
  return centsToMicro5(row?.gateway_fee);
}

function rowPlatformFeeMicro5(row: any): number {
  return centsToMicro5(row?.platform_fee);
}

function rowProcessingFeesMicro5(row: any): number {
  return rowGatewayFeeMicro5(row) + rowPlatformFeeMicro5(row);
}

function extractRawMetricValue(metric: any): unknown {
  if (metric === null || metric === undefined) return undefined;
  if (typeof metric === "number" || typeof metric === "string") return metric;
  if (typeof metric === "object") {
    return (
      metric.value ??
      metric.amount ??
      metric.total ??
      metric.count ??
      metric.current ??
      metric.total_amount ??
      metric.donation_amount
    );
  }
  return undefined;
}

/* -------------------------------------------------------------------------- */
/*     Completed Donation Filter & Donor ID + Email Union-Find Deduplicator   */
/* -------------------------------------------------------------------------- */

function parseJsonRecord(raw: unknown): AnyRecord | null {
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
    ? (current as AnyRecord)
    : null;
}

function parsePositiveDonorId(raw: unknown): number | null {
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

  const tokens: string[] = [];
  const seen = new Set<string>();

  const opaqueDonorKey =
    typeof donation?.donor_key === "string" ? donation.donor_key.trim() : "";
  if (opaqueDonorKey) {
    const keyToken = `key:${opaqueDonorKey}`;
    seen.add(keyToken);
    tokens.push(keyToken);
  }

  for (const candidate of idCandidates) {
    const parsedId = parsePositiveDonorId(candidate);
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

/**
 * Links donor IDs and donor emails across all completed donations of the campaign
 * so a donor who contributed both while logged in (`donor_id > 0`) and as a guest
 * (`donor_id = 0` with the same email) resolves to a single canonical donor key.
 */
function buildCampaignDonorResolver(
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

  const union = (a: string, b: string) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;
    // Prefer positive `id:` roots deterministically when merging an ID and an email
    if (rootA.startsWith("id:") && !rootB.startsWith("id:")) {
      parent.set(rootB, rootA);
    } else if (rootB.startsWith("id:") && !rootA.startsWith("id:")) {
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

    const parsedId = parsePositiveDonorId(
      row?.id ?? row?.ID ?? row?.donation_id
    );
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

function isCompletedDonation(row: any): boolean {
  if (!row || typeof row !== "object") return false;
  if (row?.is_trashed === true || row?.is_deleted === true) return false;

  const rawStatus = String(row?.status ?? row?.donation_status ?? "")
    .trim()
    .toLowerCase();
  const paymentStatus = String(
    row?.payment_status ?? row?.order_status ?? ""
  )
    .trim()
    .toLowerCase();

  if (rawStatus) {
    if (NON_COMPLETED_STATUSES.has(rawStatus)) return false;
    if (COMPLETED_STATUSES.has(rawStatus)) return true;
  }

  if (paymentStatus) {
    if (NON_COMPLETED_STATUSES.has(paymentStatus)) return false;
    if (COMPLETED_STATUSES.has(paymentStatus)) return true;
  }

  return false;
}

function parseRawDate(raw: unknown): Date | null {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(`${str}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function donationDate(row: any): Date | null {
  return parseRawDate(
    row?.created_at ??
      row?.date_created ??
      row?.date ??
      row?.created ??
      row?.paid_at ??
      row?.completed_at
  );
}

async function fetchDonationsFromEndpoint(
  baseDonationPath: string,
  campaignId: string,
  headers: Record<string, string>
): Promise<{ rows: any[]; ok: boolean }> {
  const requestedPerPage = 200;
  const buildUrl = (pageNum: number) =>
    `${baseDonationPath}?page=${pageNum}&per_page=${requestedPerPage}&campaign_id=${encodeURIComponent(
      campaignId
    )}&orderby=id&order=desc&include_summary=0`;

  const firstRes = await fetch(buildUrl(1), { headers, cache: "no-store" });
  if (!firstRes.ok) return { rows: [], ok: false };

  const firstJson: any = await firstRes.json().catch(() => null);
  if (!firstJson) return { rows: [], ok: false };

  let allRows = rowsFromPayload(firstJson);
  const meta =
    firstJson?.pagination ??
    firstJson?.paginated ??
    firstJson?.data ??
    firstJson;

  const total = Number(meta?.total ?? firstJson?.total ?? allRows.length);
  const effectivePageSize = Math.max(1, allRows.length);
  const totalPages = Math.max(
    1,
    Number(
      meta?.total_pages ??
        meta?.last_page ??
        (Number.isFinite(total) && total > allRows.length
          ? Math.ceil(total / effectivePageSize)
          : 1)
    )
  );

  if (totalPages > 1 && allRows.length > 0) {
    const maxPages = Math.min(totalPages, 100);
    const pagePromises: Promise<any>[] = [];
    for (let p = 2; p <= maxPages; p += 1) {
      pagePromises.push(
        fetch(buildUrl(p), { headers, cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      );
    }
    const extraPages = await Promise.all(pagePromises);
    for (const pageJson of extraPages) {
      if (pageJson) {
        allRows = allRows.concat(rowsFromPayload(pageJson));
      }
    }
  }

  return { rows: dedupeDonationRows(allRows), ok: true };
}

async function fetchAllCampaignDonations(
  isAdmin: boolean,
  campaignId: string,
  headers: Record<string, string>
): Promise<{ rows: any[]; ok: boolean }> {
  const candidatePaths = isAdmin
    ? ["/api/admin/growfund/donations/paginated"]
    : [
        "/api/dashboard/growfund/donations/paginated",
        "/api/dashboard/donations/paginated",
      ];

  for (const path of candidatePaths) {
    const result = await fetchDonationsFromEndpoint(path, campaignId, headers);
    if (result.ok) return result;
  }

  return { rows: [], ok: false };
}

export default function CampaignOverview({ id }: { id: string }) {
  const [updatedNotice, setUpdatedNotice] = useState(false);

  // DatePresetSelect state (`startDate` and `endDate` are exclusively for custom calendar range)
  const [dateRange, setDateRange] = useState<DateRangeKey>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const lastCommittedDatesRef = useRef<{
    mode: DateRangeKey;
    start: string;
    end: string;
  }>({
    mode: "all",
    start: "",
    end: "",
  });

  useEffect(() => {
    if (sessionStorage.getItem("growfund_campaign_updated") === id) {
      setUpdatedNotice(true);
      sessionStorage.removeItem("growfund_campaign_updated");
    }
  }, [id]);

  // Wait until BOTH custom dates are selected on the calendar before committing
  const activeFilter = useMemo(() => {
    if (dateRange === "all") {
      const next = { mode: "all" as DateRangeKey, start: "", end: "" };
      lastCommittedDatesRef.current = next;
      return next;
    }

    if (dateRange === "custom") {
      if (startDate && endDate) {
        const [orderedStart, orderedEnd] =
          startDate <= endDate ? [startDate, endDate] : [endDate, startDate];
        const next = {
          mode: "custom" as DateRangeKey,
          start: orderedStart,
          end: orderedEnd,
        };
        lastCommittedDatesRef.current = next;
        return next;
      }
      return lastCommittedDatesRef.current;
    }

    const range = getDateRange(dateRange);
    const next = {
      mode: dateRange,
      start: range.start ? formatDateParam(range.start) : "",
      end: range.end ? formatDateParam(range.end) : "",
    };
    lastCommittedDatesRef.current = next;
    return next;
  }, [dateRange, startDate, endDate]);

  const swrKey = useMemo(
    () =>
      [
        "campaign_overview",
        id,
        activeFilter.mode,
        activeFilter.start,
        activeFilter.end,
      ] as const,
    [id, activeFilter.mode, activeFilter.start, activeFilter.end]
  );

  const {
    data: bundle,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR(
    swrKey,
    async ([, campaignId, mode, filterStart, filterEnd]) => {
      const token = localStorage.getItem("access_token") || "";
      if (!token) {
        throw new Error("Please sign in to view campaign analytics.");
      }

      const headers = { Authorization: `Bearer ${token}` };
      const isAdmin = dashboardRole(savedDashboardUser()) === "admin";

      const qs = new URLSearchParams();
      if (mode === "all") {
        qs.set("all_dates", "1");
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        qs.set("start_date", "2020-01-01");
        qs.set("end_date", formatDateParam(tomorrow));
      } else {
        if (filterStart) qs.set("start_date", filterStart);
        if (filterEnd) qs.set("end_date", filterEnd);
      }

      const queryString = qs.toString();
      const overviewUrl = isAdmin
        ? `/api/admin/growfund/campaigns/${campaignId}/overview${
            queryString ? `?${queryString}` : ""
          }`
        : `/api/dashboard/campaigns/${campaignId}/overview${
            queryString ? `?${queryString}` : ""
          }`;

      // 1. Primary Request: D1 Batched Campaign Overview
      const overviewResponse = await fetch(overviewUrl, {
        headers,
        cache: "no-store",
      });
      const overviewJson: any = await overviewResponse.json().catch(() => null);
      const unwrappedOverview = overviewResponse.ok
        ? unwrapPayload(overviewJson)
        : null;

      if (
        unwrappedOverview &&
        unwrappedOverview.campaign &&
        typeof unwrappedOverview.campaign === "object" &&
        Array.isArray(unwrappedOverview.donation_rows)
      ) {
        return {
          overview: unwrappedOverview,
          campaign: unwrappedOverview.campaign as AnyRecord,
          donationRows: dedupeDonationRows(
            unwrappedOverview.donation_rows as any[]
          ),
          hasDonationRows: true,
        };
      }

      // 2. Automatic WordPress / Secondary Fallback
      const campaignUrl = isAdmin
        ? `/api/admin/growfund/campaigns/${campaignId}`
        : `/api/dashboard/campaigns/${campaignId}`;

      const [campaignResponse, donationFetch] = await Promise.all([
        fetch(campaignUrl, { headers, cache: "no-store" }),
        fetchAllCampaignDonations(isAdmin, campaignId, headers).catch(() => ({
          rows: [] as any[],
          ok: false,
        })),
      ]);

      const campaignJson: any = await campaignResponse.json().catch(() => null);

      if (!overviewResponse.ok && !campaignResponse.ok) {
        throw new Error(
          overviewJson?.message ||
            campaignJson?.message ||
            "Unable to load campaign overview."
        );
      }

      const resolvedCampaign = campaignResponse.ok
        ? unwrapPayload(campaignJson, "campaign")
        : {};

      return {
        overview: unwrappedOverview ?? {},
        campaign: resolvedCampaign,
        donationRows: donationFetch.rows,
        hasDonationRows: donationFetch.ok,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const data: AnyRecord = bundle?.overview ?? {};
  const campaign: AnyRecord = bundle?.campaign ?? {};
  const donationRows: any[] = bundle?.donationRows ?? [];
  const hasDonationRows = Boolean(bundle?.hasDonationRows);
  const loading = isLoading;
  const error = swrError
    ? swrError instanceof Error
      ? swrError.message
      : "Unable to load campaign overview."
    : "";

  const currency =
    textFrom(data, ["currency", "currency_code"]) ||
    textFrom(campaign, ["currency", "currency_code"]) ||
    "USD";
  const metrics = data?.metrics ?? {};

  const metricNumber = (metric: any): number => {
    const raw = extractRawMetricValue(metric);
    if (raw === undefined || raw === null) return 0;
    const parsed =
      typeof raw === "number"
        ? raw
        : Number(String(raw).replace(/[^0-9.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
  };

  // Strictly completed donations across the campaign (do not drop rows lacking dates in "All dates")
  const allCompletedDonations = useMemo(
    () => dedupeDonationRows(donationRows).filter(isCompletedDonation),
    [donationRows]
  );

  // Build campaign-wide `(donor_id <-> email)` Union-Find resolver across all completed donations
  const resolveDonorKey = useMemo(
    () => buildCampaignDonorResolver(allCompletedDonations),
    [allCompletedDonations]
  );

  // Completed donations within the selected date bounds (drives KPIs + Breakdown table)
  const completedDonationsForRange = useMemo(() => {
    const startBound = activeFilter.start
      ? new Date(`${activeFilter.start}T00:00:00`)
      : null;
    const endBound = activeFilter.end
      ? new Date(`${activeFilter.end}T23:59:59.999`)
      : null;

    if (!startBound && !endBound) {
      return allCompletedDonations;
    }

    return allCompletedDonations.filter((donation: any) => {
      const date = donationDate(donation);
      if (!date) return false;
      if (startBound && date < startBound) return false;
      if (endBound && date > endBound) return false;
      return true;
    });
  }, [allCompletedDonations, activeFilter.start, activeFilter.end]);

  // Period-wide combined totals in exact 10^-5 micro5 units (no rounding up)
  const rangeTotals = useMemo(() => {
    let amountsTotalMicro5 = 0;
    let processingFeesMicro5 = 0;
    const donorSet = new Set<string>();

    completedDonationsForRange.forEach((donation: any, idx: number) => {
      amountsTotalMicro5 += rowAmountMicro5(donation);
      processingFeesMicro5 += rowProcessingFeesMicro5(donation);
      donorSet.add(resolveDonorKey(donation, idx));
    });

    const netDonationMicro5 = Math.max(
      0,
      amountsTotalMicro5 - processingFeesMicro5
    );

    return {
      grossDollars: micro5ToExactNumber(amountsTotalMicro5),
      amountsTotalMicro5,
      processingFeesMicro5,
      netDonationMicro5,
      uniqueDonors: donorSet.size,
    };
  }, [completedDonationsForRange, resolveDonorKey]);

  const donations = hasDonationRows
    ? completedDonationsForRange.length
    : numberFrom(data, [
        "donations",
        "donation_count",
        "total_donations",
        "number_of_donations",
        "contributions",
        "contribution_count",
      ]);

  const totalDonation = hasDonationRows
    ? rangeTotals.grossDollars
    : metricNumber(metrics.total_donation) ||
      numberFrom(data, [
        "total_donation",
        "total_donations_amount",
        "gross_donation",
        "gross_amount",
        "raised_amount",
        "fund_raised",
        "total_raised",
        "raised",
        "amount_raised",
      ]);

  const netDonationMicro5 = hasDonationRows
    ? rangeTotals.netDonationMicro5
    : dollarsToMicro5(
        extractRawMetricValue(metrics.net_donation) ??
          findByKeys(data, [
            "net_donation_exact",
            "net_donation",
            "net_amount",
          ]) ??
          0
      );

  const totalDonors = hasDonationRows
    ? rangeTotals.uniqueDonors
    : metricNumber(metrics.total_donors) ||
      numberFrom(data, [
        "total_donors",
        "donors",
        "donor_count",
        "unique_donors",
        "contributors",
        "number_of_contributors",
      ]);

  const averageDonation = hasDonationRows
    ? donations > 0
      ? totalDonation / donations
      : 0
    : metricNumber(metrics.average_donation) ||
      numberFrom(data, ["average_donation", "avg_donation", "average_amount"]) ||
      (donations > 0 ? totalDonation / donations : 0);

  const rangeStart =
    activeFilter.start || textFrom(data, ["start_date", "from_date"]);
  const rangeEnd =
    activeFilter.end || textFrom(data, ["end_date", "to_date"]);

  // Resolve exact period start & end so both the chart and Breakdown table share identical range anchors
  const intervalRangeBounds = useMemo(() => {
    const today = new Date();
    const todayYmd = formatDateParam(today);

    if (activeFilter.mode !== "all" && activeFilter.start && activeFilter.end) {
      return { start: activeFilter.start, end: activeFilter.end };
    }

    let earliestMs = Number.POSITIVE_INFINITY;
    let latestMs = today.getTime();

    for (const d of allCompletedDonations) {
      const dt = donationDate(d);
      if (dt) {
        const ms = dt.getTime();
        if (ms < earliestMs) earliestMs = ms;
        if (ms > latestMs) latestMs = ms;
      }
    }

    const rawCampaignStart =
      campaign?.start_date ?? campaign?.created_at ?? campaign?.date_created;
    const parsedCampaignStart = parseRawDate(rawCampaignStart);
    if (
      parsedCampaignStart &&
      parsedCampaignStart.getTime() <= today.getTime() &&
      parsedCampaignStart.getTime() < earliestMs
    ) {
      earliestMs = parsedCampaignStart.getTime();
    }

    const fallbackStart = formatDateParam(new Date(today.getFullYear(), 0, 1));
    const resolvedStart = Number.isFinite(earliestMs)
      ? formatDateParam(new Date(earliestMs))
      : textFrom(data, ["start_date", "from_date"]) || fallbackStart;
    const resolvedEnd = formatDateParam(new Date(latestMs)) || todayYmd;

    return resolvedStart <= resolvedEnd
      ? { start: resolvedStart, end: resolvedEnd }
      : { start: fallbackStart, end: todayYmd };
  }, [
    activeFilter.mode,
    activeFilter.start,
    activeFilter.end,
    allCompletedDonations,
    campaign,
    data,
  ]);

  // 1. Revenue for Period Chart
  const revenueRows = useMemo(() => {
    const buckets = buildIntervalBuckets(
      intervalRangeBounds.start,
      intervalRangeBounds.end,
      { padShortRanges: true }
    );
    if (buckets.length === 0) return [];

    if (hasDonationRows || allCompletedDonations.length > 0) {
      const totalsMicro5ByIdx = new Array<number>(buckets.length).fill(0);

      for (const donation of allCompletedDonations) {
        const dt = donationDate(donation);
        if (!dt) continue;
        const ts = dt.getTime();
        const idx = buckets.findIndex((b) => ts >= b.startMs && ts <= b.endMs);
        if (idx !== -1) {
          totalsMicro5ByIdx[idx] += rowAmountMicro5(donation);
        }
      }

      return buckets.map((b, idx) => ({
        date: b.label,
        revenue: micro5ToExactNumber(totalsMicro5ByIdx[idx]),
      }));
    }

    const serverRows = Array.isArray(data?.revenue_chart_data)
      ? data.revenue_chart_data
      : [];

    if (serverRows.length > 0) {
      const totalsMicro5ByIdx = new Array<number>(buckets.length).fill(0);
      let parsedAny = false;

      for (const row of serverRows) {
        const dt = parseRawDate(row?.date);
        if (!dt) continue;
        parsedAny = true;
        const ts = dt.getTime();
        const idx = buckets.findIndex((b) => ts >= b.startMs && ts <= b.endMs);
        if (idx !== -1) {
          totalsMicro5ByIdx[idx] += dollarsToMicro5(row?.revenue ?? 0);
        }
      }

      if (parsedAny) {
        return buckets.map((b, idx) => ({
          date: b.label,
          revenue: micro5ToExactNumber(totalsMicro5ByIdx[idx]),
        }));
      }

      return serverRows.map((row: any) => ({
        date: String(row?.date ?? ""),
        revenue: Number(row?.revenue ?? 0) || 0,
      }));
    }

    return buckets.map((b) => ({ date: b.label, revenue: 0 }));
  }, [
    intervalRangeBounds.start,
    intervalRangeBounds.end,
    hasDonationRows,
    allCompletedDonations,
    data,
  ]);

  // 2. Revenue Breakdown Table
  const revenueBreakdown: BreakdownRow[] = useMemo(() => {
    const buckets = buildIntervalBuckets(
      intervalRangeBounds.start,
      intervalRangeBounds.end,
      { padShortRanges: false }
    );
    if (buckets.length === 0) return [];

    if (hasDonationRows || completedDonationsForRange.length > 0) {
      const groups = buckets.map((b) => ({
        date: b.label,
        donors: new Set<string>(),
        amountsTotalMicro5: 0,
        processingFeesMicro5: 0,
      }));

      completedDonationsForRange.forEach((donation: any, dIdx: number) => {
        const dt = donationDate(donation);
        if (!dt) return;
        const ts = dt.getTime();
        const idx = buckets.findIndex((b) => ts >= b.startMs && ts <= b.endMs);
        if (idx === -1) return;

        const target = groups[idx];
        target.donors.add(resolveDonorKey(donation, dIdx));
        target.amountsTotalMicro5 += rowAmountMicro5(donation);
        target.processingFeesMicro5 += rowProcessingFeesMicro5(donation);
      });

      return [...groups].reverse().map((g) => {
        const netMicro5 = Math.max(
          0,
          g.amountsTotalMicro5 - g.processingFeesMicro5
        );
        return {
          date: g.date,
          donors: g.donors.size,
          totalDonation: micro5ToExactNumber(g.amountsTotalMicro5),
          processingFeesMicro5: g.processingFeesMicro5,
          netDonationMicro5: netMicro5,
        };
      });
    }

    if (
      Array.isArray(data?.revenue_breakdown) &&
      data.revenue_breakdown.length > 0
    ) {
      return data.revenue_breakdown.map((row: any) => ({
        date: String(row?.date ?? ""),
        donors: Number(row?.donors ?? 0) || 0,
        totalDonation: Number(row?.total_donation ?? 0) || 0,
        processingFeesMicro5: dollarsToMicro5(row?.processing_fees ?? 0),
        netDonationMicro5: dollarsToMicro5(
          row?.net_donation_exact ?? row?.net_donation ?? 0
        ),
      }));
    }

    const serverRows = Array.isArray(data?.revenue_chart_data)
      ? data.revenue_chart_data
      : [];

    if (serverRows.length > 0) {
      const totalsMicro5ByIdx = new Array<number>(buckets.length).fill(0);
      let parsedAny = false;

      for (const row of serverRows) {
        const dt = parseRawDate(row?.date);
        if (!dt) continue;
        parsedAny = true;
        const ts = dt.getTime();
        const idx = buckets.findIndex((b) => ts >= b.startMs && ts <= b.endMs);
        if (idx !== -1) {
          totalsMicro5ByIdx[idx] += dollarsToMicro5(row?.revenue ?? 0);
        }
      }

      if (parsedAny) {
        return buckets
          .map((b, idx) => {
            const grossMicro5 = totalsMicro5ByIdx[idx];
            return {
              date: b.label,
              donors: 0,
              totalDonation: micro5ToExactNumber(grossMicro5),
              processingFeesMicro5: 0,
              netDonationMicro5: grossMicro5,
            };
          })
          .reverse();
      }
    }

    return [];
  }, [
    intervalRangeBounds.start,
    intervalRangeBounds.end,
    hasDonationRows,
    completedDonationsForRange,
    resolveDonorKey,
    data,
  ]);

  const revenueChartOptions = useMemo(
    () => ({
      chart: {
        fontFamily: "inherit",
        foreColor: "#9ca3af",
        toolbar: { show: false },
        zoom: { enabled: false },
      },
      stroke: {
        width: 4,
        curve: "smooth" as const,
      },
      dataLabels: {
        enabled: false,
      },
      xaxis: {
        type: "category" as const,
        categories: revenueRows.map((row: { date: string }) => row.date),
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
      colors: ["#01A14B"],
      markers: {
        size: 5,
        strokeColors: "#fff",
        strokeWidth: 2,
        hover: { size: 7 },
      },
      yaxis: {
        min: 0,
        forceNiceScale: true,
        labels: {
          formatter: (value: number) => formatMoney(value, currency),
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
          formatter: (value: number) => formatMoney(value, currency),
        },
      },
      legend: {
        show: false,
      },
    }),
    [revenueRows, currency]
  );

  const revenueChartSeries = useMemo(
    () => [
      {
        name: "Revenue",
        data: revenueRows.map((row: { revenue: number }) => row.revenue),
      },
    ],
    [revenueRows]
  );

  const stats = [
    [
      "Total Donation",
      formatMoney(totalDonation, currency),
      "solar:wallet-money-line-duotone",
    ],
    [
      "Net Donation",
      formatMicro5(netDonationMicro5, currency),
      "solar:hand-money-line-duotone",
    ],
    [
      "Average Donation",
      formatMoney(averageDonation, currency),
      "solar:chart-square-line-duotone",
    ],
    [
      "Total Donors",
      totalDonors.toLocaleString(),
      "solar:users-group-rounded-line-duotone",
    ],
  ];

  return (
    <div className="space-y-6">
      {updatedNotice && (
        <div className="rounded-md border border-success/30 bg-lightsuccess px-4 py-3 text-sm text-success">
          Campaign changes were saved and submitted to GrowFund for review.
        </div>
      )}

      <CardBox>
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h5 className="card-title">
                {campaign.title || `Campaign #${id}`}
              </h5>
              {campaign.status && (
                <Badge variant="lightPrimary">{campaign.status}</Badge>
              )}
              {isValidating && !loading && (
                <span className="text-xs text-primary animate-pulse">
                  Syncing...
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-darklink">
              GrowFund campaign overview
              {activeFilter.mode === "all"
                ? " · All dates"
                : rangeStart || rangeEnd
                  ? ` · ${rangeStart || "…"} to ${rangeEnd || "…"}`
                  : ""}
              .
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <DatePresetSelect
              value={dateRange}
              onChange={setDateRange}
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={setStartDate}
              onEndDateChange={setEndDate}
            />
            <Button
              type="button"
              variant="outline"
              disabled={isValidating}
              onClick={() => void mutate()}
            >
              <Icon
                icon="solar:refresh-line-duotone"
                className={isValidating && !loading ? "animate-spin" : ""}
              />
              Refresh
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/dashboard/campaigns/${id}/edit`}>
                <Icon icon="solar:pen-2-line-duotone" /> Edit
              </Link>
            </Button>
          </div>
        </div>
        {error && (
          <div className="mt-5 rounded-md border border-error/30 bg-lighterror px-4 py-3 text-sm text-error">
            {error}
          </div>
        )}
      </CardBox>

      <div className="grid grid-cols-12 gap-6">
        {stats.map(([label, value, icon]) => (
          <CardBox
            key={String(label)}
            className="col-span-12 sm:col-span-6 xl:col-span-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-darklink">{label}</p>
                <h4 className="mt-2 text-2xl font-semibold tabular-nums">
                  {loading ? "…" : value}
                </h4>
              </div>
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lightprimary text-primary">
                <Icon icon={String(icon)} height={25} />
              </span>
            </div>
          </CardBox>
        ))}
      </div>

      {/* Revenue for Period */}
      <CardBox>
        <div className="flex items-center gap-2">
          <h5 className="card-title">Revenue for Period</h5>
          <Icon
            icon="solar:info-circle-line-duotone"
            height={18}
            className="text-darklink"
          />
        </div>

        <div className="mt-5 -ml-2">
          {loading ? (
            <div className="flex h-[330px] items-center justify-center text-darklink">
              Loading revenue data...
            </div>
          ) : revenueRows.length > 0 ? (
            <Chart
              type="area"
              height={330}
              width="100%"
              series={revenueChartSeries}
              options={revenueChartOptions as any}
            />
          ) : (
            <div className="flex h-[330px] items-center justify-center text-darklink">
              No revenue data available for this period.
            </div>
          )}
        </div>
      </CardBox>

      {/* Revenue Breakdown */}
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
                  Total Donation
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
                revenueBreakdown.map((row: BreakdownRow, index: number) => (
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
                      {formatMoney(row.totalDonation, currency)}
                    </td>
                    <td className="px-3 py-5 font-medium tabular-nums text-success">
                      {formatMicro5(row.netDonationMicro5, currency)}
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