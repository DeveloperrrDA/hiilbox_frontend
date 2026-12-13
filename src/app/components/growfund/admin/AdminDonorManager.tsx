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
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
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

const PLACEHOLDER_NAMES = new Set([
  "anonymous",
  "guest",
  "guest donor",
  "unknown",
  "—",
  "-",
]);

type DonorCardFilter =
  | "all"
  | "registered"
  | "guest"
  | "verified"
  | "not_verified";

const CARD_FILTER_LABELS: Record<DonorCardFilter, string> = {
  all: "All",
  registered: "Registered",
  guest: "Guest",
  verified: "Verified",
  not_verified: "Not Verified",
};

const STATUS_FILTER_LABELS: Record<string, string> = {
  all: "All statuses",
  active: "Active",
  trash: "Trash",
};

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

interface KnownDonorIdentity {
  ids: Set<number>;
  emails: Set<string>;
  phones: Set<string>;
}

function cleanText(val: unknown): string {
  if (val === null || val === undefined) return "";
  const trimmed = String(val).trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "null" || lower === "undefined") return "";
  return trimmed;
}

function isPlaceholderDonorName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return !lower || PLACEHOLDER_NAMES.has(lower);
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

function parseJsonValue(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return raw;
    }
  }
  return raw;
}

function parseJsonObject(raw: unknown): Record<string, any> | null {
  const parsed = parseJsonValue(raw);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    return parsed as Record<string, any>;
  }
  return null;
}

function normalizeEmailKey(raw: unknown): string {
  return cleanText(raw).toLowerCase();
}

/**
 * Normalizes phone numbers across local (`063...`), bare (`63...`), and
 * international (`+252 63...`) formats so guest and registered numbers match reliably.
 */
function normalizePhoneKey(raw: unknown): string {
  const digits = cleanText(raw).replace(/\D/g, "");
  if (digits.length < 6) return "";
  if (digits.startsWith("252") && digits.length >= 11) {
    return digits.slice(3).replace(/^0+/, "");
  }
  if (digits.startsWith("0") && digits.length >= 9) {
    return digits.slice(1);
  }
  return digits;
}

function isTrashedStatus(status: string) {
  return status === "trash" || status === "trashed";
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

function evaluateVerificationValue(val: unknown): boolean | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return Number.isFinite(val) ? val > 0 : undefined;

  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    if (!s || s === "null" || s === "undefined") return undefined;

    if (
      s === "0" ||
      s === "false" ||
      s === "no" ||
      s === "unverified" ||
      s === "not_verified" ||
      s === "not verified" ||
      s === "pending" ||
      s === "none" ||
      s.startsWith("0000-00-00")
    ) {
      return false;
    }

    if (
      s === "1" ||
      s === "true" ||
      s === "yes" ||
      s === "verified" ||
      s === "approved" ||
      s === "confirmed"
    ) {
      return true;
    }

    if (!Number.isNaN(parseLocalTimestamp(val))) {
      return true;
    }
  }

  return undefined;
}

const VERIFICATION_KEYS = [
  "is_verified",
  "email_verified",
  "is_email_verified",
  "verified_email",
  "email_verified_at",
  "verified_at",
  "account_verified",
  "donor_is_verified",
  "growfund_email_verified",
  "gf_email_verified",
  "verification_status",
  "verified",
] as const;

function checkMetaContainerForVerification(rawMeta: unknown): boolean | undefined {
  const parsed = parseJsonValue(rawMeta);
  if (!parsed || typeof parsed !== "object") return undefined;

  let sawExplicitFalse = false;

  if (Array.isArray(parsed)) {
    const wantedKeys = new Set<string>(VERIFICATION_KEYS);
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const key = String(
        (entry as any).meta_key ?? (entry as any).key ?? (entry as any).name ?? ""
      )
        .trim()
        .toLowerCase();
      if (!wantedKeys.has(key)) continue;
      const res = evaluateVerificationValue(
        (entry as any).meta_value ?? (entry as any).value
      );
      if (res === true) return true;
      if (res === false) sawExplicitFalse = true;
    }
    return sawExplicitFalse ? false : undefined;
  }

  const obj = parsed as Record<string, unknown>;
  for (const key of VERIFICATION_KEYS) {
    if (!(key in obj)) continue;
    const res = evaluateVerificationValue(obj[key]);
    if (res === true) return true;
    if (res === false) sawExplicitFalse = true;
  }

  return sawExplicitFalse ? false : undefined;
}

export function isDonorVerified(r: any): boolean {
  if (!r || typeof r !== "object") return false;

  const directSources = [
    r,
    parseJsonObject(r?.donor),
    parseJsonObject(r?.user),
    parseJsonObject(r?.profile),
    parseJsonObject(r?.data),
    parseJsonObject(r?.__overview?.donor),
    parseJsonObject(r?.__overview?.user),
    parseJsonObject(r?.__overview),
  ];

  for (const src of directSources) {
    if (!src) continue;
    for (const key of VERIFICATION_KEYS) {
      const evaluated = evaluateVerificationValue(src[key]);
      if (evaluated === true) return true;
    }
  }

  const metaContainers = [
    r?.meta,
    r?.donor_meta,
    r?.user_meta,
    r?.metadata,
    r?.donor?.meta,
    r?.user?.meta,
    r?.__overview?.meta,
  ];

  for (const meta of metaContainers) {
    if (checkMetaContainerForVerification(meta) === true) {
      return true;
    }
  }

  return false;
}

export function isGuestDonorRow(r: any): boolean {
  if (!r || typeof r !== "object") return false;
  if (r.__is_guest === true || r.__synthesized_guest === true) return true;

  if (evaluateVerificationValue(r?.is_guest) === true) return true;
  if (evaluateVerificationValue(r?.is_registered) === false) return true;

  const donorType = String(
    r?.donor_type ?? r?.account_type ?? r?.user_type ?? r?.type ?? ""
  )
    .trim()
    .toLowerCase();

  if (
    donorType === "guest" ||
    donorType === "anonymous_guest" ||
    donorType === "unregistered"
  ) {
    return true;
  }

  if (
    r?.user_id !== undefined &&
    r?.user_id !== null &&
    String(r?.user_id).trim() !== "" &&
    Number(r.user_id) <= 0
  ) {
    return true;
  }

  return idOf(r) <= 0;
}

function resolveDonorDisplayName(r: any): string {
  const first = cleanText(r?.first_name);
  const last = cleanText(r?.last_name);
  const combined = [first, last]
    .filter((part) => part && !isPlaceholderDonorName(part))
    .join(" ")
    .trim();

  if (combined) return combined;

  const fromHelper = cleanText(nameOf(r));
  if (fromHelper && !isPlaceholderDonorName(fromHelper)) {
    return fromHelper;
  }

  for (const candidate of [
    r?.display_name,
    r?.full_name,
    r?.name,
    r?.username,
    r?.user_login,
  ]) {
    const cleaned = cleanText(candidate);
    if (cleaned && !isPlaceholderDonorName(cleaned)) {
      return cleaned;
    }
  }

  if (isGuestDonorRow(r)) {
    return "Guest Donor";
  }

  const id = idOf(r);
  return id > 0 ? "Donor #" + String(id) : "Donor";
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

async function fetchAllCompletedDonations(): Promise<any[]> {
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

function buildKnownDonorIdentity(rows: any[]): KnownDonorIdentity {
  const ids = new Set<number>();
  const emails = new Set<string>();
  const phones = new Set<string>();

  for (const row of rows) {
    const id = idOf(row);
    if (id > 0) ids.add(id);

    const email = normalizeEmailKey(row?.email ?? row?.user_email);
    if (email) emails.add(email);

    const phone = normalizePhoneKey(row?.phone ?? row?.billing_phone);
    if (phone) phones.add(phone);
  }

  return { ids, emails, phones };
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

    const emailCandidate = normalizeEmailKey(
      parsedDonor.email ??
        parsedDonor.user_email ??
        d?.donor_email ??
        d?.email ??
        d?.user_email
    );
    if (emailCandidate) {
      pushEmail(emailCandidate, item);
    }
  }

  return donorRows.map((donor: any) => {
    const dId = idOf(donor);
    const dEmail = normalizeEmailKey(donor?.email ?? donor?.user_email);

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

interface GuestAccumulatorBucket {
  bucketKey: string;
  firstName: string;
  lastName: string;
  displayName: string;
  email: string;
  normEmail: string;
  phone: string;
  normPhone: string;
  verified: boolean;
  currency: string;
  count: number;
  totalCents: number;
  earliestDateRaw: string;
  earliestTs: number;
  latest: ParsedCompletedDonation | null;
}

/**
 * Aggregates unique guest checkout donors (`donor_id <= 0` whose email and phone
 * do not belong to any registered/account donor) from completed donations.
 */
function aggregateUniqueGuestDonors(
  completedDonations: any[],
  knownIdentity: KnownDonorIdentity
): any[] {
  const seenDonationKeys = new Set<string>();
  const buckets = new Map<string, GuestAccumulatorBucket>();
  const emailToBucketKey = new Map<string, string>();
  const phoneToBucketKey = new Map<string, string>();
  const nameToBucketKey = new Map<string, string>();

  const mergeBuckets = (primaryKey: string, secondaryKey: string) => {
    if (primaryKey === secondaryKey) return primaryKey;
    const primary = buckets.get(primaryKey);
    const secondary = buckets.get(secondaryKey);
    if (!primary || !secondary) return primaryKey;

    primary.count += secondary.count;
    primary.totalCents += secondary.totalCents;
    primary.verified = primary.verified || secondary.verified;

    if (!primary.firstName && secondary.firstName) {
      primary.firstName = secondary.firstName;
    }
    if (!primary.lastName && secondary.lastName) {
      primary.lastName = secondary.lastName;
    }
    if (!primary.displayName && secondary.displayName) {
      primary.displayName = secondary.displayName;
    }
    if (!primary.email && secondary.email) {
      primary.email = secondary.email;
      primary.normEmail = secondary.normEmail;
    }
    if (!primary.phone && secondary.phone) {
      primary.phone = secondary.phone;
      primary.normPhone = secondary.normPhone;
    }

    if (
      secondary.earliestDateRaw &&
      (!primary.earliestDateRaw ||
        (secondary.earliestTs > 0 &&
          (primary.earliestTs === 0 ||
            secondary.earliestTs < primary.earliestTs)))
    ) {
      primary.earliestDateRaw = secondary.earliestDateRaw;
      primary.earliestTs = secondary.earliestTs;
    }

    if (
      secondary.latest &&
      (!primary.latest ||
        secondary.latest.ts > primary.latest.ts ||
        (secondary.latest.ts === primary.latest.ts &&
          secondary.latest.id > primary.latest.id))
    ) {
      primary.latest = secondary.latest;
      primary.currency = secondary.currency || primary.currency;
    }

    buckets.delete(secondaryKey);

    for (const [eKey, bKey] of emailToBucketKey.entries()) {
      if (bKey === secondaryKey) emailToBucketKey.set(eKey, primaryKey);
    }
    for (const [pKey, bKey] of phoneToBucketKey.entries()) {
      if (bKey === secondaryKey) phoneToBucketKey.set(pKey, primaryKey);
    }
    for (const [nKey, bKey] of nameToBucketKey.entries()) {
      if (bKey === secondaryKey) nameToBucketKey.set(nKey, primaryKey);
    }

    return primaryKey;
  };

  for (let i = 0; i < completedDonations.length; i += 1) {
    const d = completedDonations[i];
    if (!isCompletedDonationRow(d)) continue;

    const dId = Number(d?.id ?? d?.donation_id ?? 0);
    const dedupeKey =
      dId > 0
        ? "id:" + String(dId)
        : "uid:" + String(d?.uid ?? d?.transaction_id ?? i);

    if (seenDonationKeys.has(dedupeKey)) continue;
    seenDonationKeys.add(dedupeKey);

    const parsedDonor =
      parseJsonObject(d?.donor) ?? parseJsonObject(d?.user) ?? {};

    const colId = Number(d?.donor_id ?? d?.user_id ?? 0);
    const jsonId = Number(
      parsedDonor.id ?? parsedDonor.ID ?? parsedDonor.user_id ?? 0
    );
    const effectiveDonorId =
      Number.isFinite(colId) && colId > 0
        ? colId
        : Number.isFinite(jsonId) && jsonId > 0
          ? jsonId
          : 0;

    // Only aggregate guest checkouts where donor_id <= 0
    if (effectiveDonorId > 0) continue;

    const rawEmail = cleanText(
      parsedDonor.email ??
        parsedDonor.user_email ??
        d?.donor_email ??
        d?.email ??
        d?.user_email
    );
    const normEmail = rawEmail.toLowerCase();

    const rawPhone = cleanText(
      parsedDonor.phone ??
        parsedDonor.billing_phone ??
        d?.donor_phone ??
        d?.phone ??
        d?.wallet_number
    );
    const normPhone = normalizePhoneKey(rawPhone);

    // Exclude donations whose email or phone belongs to an existing registered/account donor
    if (normEmail && knownIdentity.emails.has(normEmail)) continue;
    if (normPhone && knownIdentity.phones.has(normPhone)) continue;

    const rawFirst = cleanText(
      parsedDonor.first_name ?? d?.donor_first_name ?? d?.first_name
    );
    const rawLast = cleanText(
      parsedDonor.last_name ?? d?.donor_last_name ?? d?.last_name
    );
    const firstName = isPlaceholderDonorName(rawFirst) ? "" : rawFirst;
    const lastName = isPlaceholderDonorName(rawLast) ? "" : rawLast;

    let displayName = [firstName, lastName].filter(Boolean).join(" ").trim();
    if (!displayName) {
      for (const candidate of [
        parsedDonor.display_name,
        parsedDonor.full_name,
        parsedDonor.name,
        d?.donor_name,
        d?.full_name,
      ]) {
        const cleaned = cleanText(candidate);
        if (cleaned && !isPlaceholderDonorName(cleaned)) {
          displayName = cleaned;
          break;
        }
      }
    }

    const normName = displayName.toLowerCase();

    const existingByEmail = normEmail
      ? emailToBucketKey.get(normEmail)
      : undefined;
    const existingByPhone = normPhone
      ? phoneToBucketKey.get(normPhone)
      : undefined;

    let targetKey = "";
    if (existingByEmail && existingByPhone) {
      targetKey = mergeBuckets(existingByEmail, existingByPhone);
    } else if (existingByEmail) {
      targetKey = existingByEmail;
    } else if (existingByPhone) {
      targetKey = existingByPhone;
    } else if (normEmail) {
      targetKey = "guest:email:" + normEmail;
    } else if (normPhone) {
      targetKey = "guest:phone:" + normPhone;
    } else if (normName) {
      targetKey = nameToBucketKey.get(normName) ?? "guest:name:" + normName;
      nameToBucketKey.set(normName, targetKey);
    } else {
      targetKey = "guest:anon:" + dedupeKey;
    }

    if (normEmail) emailToBucketKey.set(normEmail, targetKey);
    if (normPhone) phoneToBucketKey.set(normPhone, targetKey);

    const rawAmount = Number(
      d?.amount ?? d?.donation_amount ?? d?.total ?? d?.gross_amount ?? 0
    );
    const amountCents =
      Number.isFinite(rawAmount) && rawAmount > 0
        ? Math.round(rawAmount * 100)
        : 0;
    const amountDollars = Number((amountCents / 100).toFixed(2));
    const currency = String(d?.currency_code ?? d?.currency ?? USD_PREFIX);
    const dateRaw = String(
      d?.created_at ?? d?.date_created ?? d?.date ?? d?.paid_at ?? ""
    ).trim();
    const tsRaw = parseLocalTimestamp(dateRaw);
    const ts = Number.isNaN(tsRaw) ? 0 : tsRaw;

    const donationEntry: ParsedCompletedDonation = {
      dedupeKey,
      id: dId,
      amountCents,
      amountDollars,
      currency,
      dateRaw,
      ts,
    };

    const donationVerified =
      isDonorVerified(parsedDonor) ||
      evaluateVerificationValue(
        d?.donor_is_verified ??
          d?.email_verified ??
          d?.is_email_verified ??
          d?.email_verified_at ??
          d?.verified_email
      ) === true;

    let bucket = buckets.get(targetKey);
    if (!bucket) {
      bucket = {
        bucketKey: targetKey,
        firstName,
        lastName,
        displayName,
        email: rawEmail,
        normEmail,
        phone: rawPhone,
        normPhone,
        verified: donationVerified,
        currency,
        count: 1,
        totalCents: amountCents,
        earliestDateRaw: dateRaw,
        earliestTs: ts,
        latest: donationEntry,
      };
      buckets.set(targetKey, bucket);
    } else {
      bucket.count += 1;
      bucket.totalCents += amountCents;
      bucket.verified = bucket.verified || donationVerified;

      if (!bucket.email && rawEmail) {
        bucket.email = rawEmail;
        bucket.normEmail = normEmail;
      }
      if (!bucket.phone && rawPhone) {
        bucket.phone = rawPhone;
        bucket.normPhone = normPhone;
      }

      const isNewer =
        !bucket.latest ||
        donationEntry.ts > bucket.latest.ts ||
        (donationEntry.ts === bucket.latest.ts &&
          donationEntry.id > bucket.latest.id);

      if ((isNewer || !bucket.displayName) && displayName) {
        bucket.displayName = displayName;
        if (firstName) bucket.firstName = firstName;
        if (lastName) bucket.lastName = lastName;
      } else {
        if (!bucket.firstName && firstName) bucket.firstName = firstName;
        if (!bucket.lastName && lastName) bucket.lastName = lastName;
      }

      if (
        dateRaw &&
        (!bucket.earliestDateRaw ||
          (ts > 0 && (bucket.earliestTs === 0 || ts < bucket.earliestTs)))
      ) {
        bucket.earliestDateRaw = dateRaw;
        bucket.earliestTs = ts;
      }

      if (isNewer) {
        bucket.latest = donationEntry;
        bucket.currency = currency || bucket.currency;
      }
    }
  }

  const guestRows: any[] = [];
  let syntheticIdx = 1;

  for (const bucket of buckets.values()) {
    const combinedTotal = Number((bucket.totalCents / 100).toFixed(2));
    const latest = bucket.latest;
    const resolvedName =
      bucket.displayName ||
      [bucket.firstName, bucket.lastName].filter(Boolean).join(" ").trim() ||
      "Guest Donor";

    guestRows.push({
      id: -syntheticIdx,
      __row_key: bucket.bucketKey,
      __is_guest: true,
      __synthesized_guest: true,
      __latest_donation_id: latest?.id ?? 0,
      donor_type: "guest",
      is_guest: true,
      is_verified: bucket.verified,
      status: "active",
      first_name: bucket.firstName,
      last_name: bucket.lastName,
      display_name: resolvedName,
      name: resolvedName,
      email: bucket.email,
      phone: bucket.phone,
      currency: bucket.currency,
      joined_at: bucket.earliestDateRaw || latest?.dateRaw || null,
      created_at: bucket.earliestDateRaw || latest?.dateRaw || null,
      completed_combined_stats: true,
      number_of_contributions: bucket.count,
      donations_count: bucket.count,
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
    });

    syntheticIdx += 1;
  }

  return guestRows;
}

function guestMatchesSearch(guestRow: any, query: string): boolean {
  if (!query) return true;
  const qLower = query.trim().toLowerCase();
  if (!qLower) return true;

  const haystack = [
    guestRow?.first_name,
    guestRow?.last_name,
    guestRow?.display_name,
    guestRow?.email,
    guestRow?.phone,
    guestRow?.__latest_donation_id
      ? String(guestRow.__latest_donation_id)
      : "",
    "guest",
    "guest donor",
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (haystack.includes(qLower)) return true;

  const queryPhoneKey = normalizePhoneKey(query);
  const guestPhoneKey = normalizePhoneKey(guestRow?.phone);
  if (
    queryPhoneKey.length >= 4 &&
    guestPhoneKey &&
    guestPhoneKey.includes(queryPhoneKey)
  ) {
    return true;
  }

  return false;
}

function rowSortTimestamp(r: any): number {
  const createdTs = parseLocalTimestamp(createdDate(r));
  if (!Number.isNaN(createdTs) && createdTs > 0) return createdTs;
  const latest = latestDonation(r);
  const latestDateRaw =
    latest && typeof latest === "object"
      ? (latest.date ?? latest.created_at)
      : r?.latest_donation_date;
  const latestTs = parseLocalTimestamp(latestDateRaw);
  return !Number.isNaN(latestTs) && latestTs > 0 ? latestTs : 0;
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
  const [cardFilter, setCardFilter] = useState<DonorCardFilter>("all");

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

  // 1. Full Donor Directory (active + trash) cached once for instant tab switching & accurate guest exclusion
  const {
    data: directoryDataset,
    error: directoryError,
    isLoading: directoryLoading,
    isValidating: directoryValidating,
    mutate: mutateDirectory,
  } = useSWR(
    "admin_donors_full_directory",
    async () => {
      const [allResult, primaryTrash] = await Promise.all([
        fetchAllDonorPages(undefined, "", "", ""),
        fetchAllDonorPages("trash", "", "", "").catch(() => ({
          rows: [] as any[],
          isD1: false,
          hasCombinedStats: false,
        })),
      ]);

      let trashRows = primaryTrash.rows;
      if (!primaryTrash.isD1 && !allResult.isD1) {
        const secondaryTrash = await fetchAllDonorPages(
          "trashed",
          "",
          "",
          ""
        ).catch(() => ({
          rows: [] as any[],
          isD1: false,
          hasCombinedStats: false,
        }));
        trashRows = dedupeById([...trashRows, ...secondaryTrash.rows]);
      }

      const filteredTrashRows = trashRows.filter((r: any) =>
        isTrashedStatus(String(r?.status || r?.user_status || "").toLowerCase())
      );

      return {
        allRows: allResult.rows,
        trashRows: filteredTrashRows,
        isD1: allResult.isD1,
        hasCombinedStats: allResult.hasCombinedStats,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  // 2. Completed Donations cached for Unique Guest Donor aggregation & WP fallback stats
  const {
    data: completedDonations,
    isLoading: donationsLoading,
    isValidating: donationsValidating,
    mutate: mutateCompletedDonations,
  } = useSWR(
    "admin_donors_completed_donations",
    async () => fetchAllCompletedDonations(),
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  // 3. Server-Filtered Donors query (only runs when search or date filter is active)
  const hasServerQueryFilter = Boolean(
    debouncedSearch || queryDates.start || queryDates.end
  );
  const statusScope = status === "trash" ? "trash" : "all";

  const filteredSwrKey = useMemo(
    () =>
      hasServerQueryFilter
        ? ([
            "admin_donors_filtered",
            statusScope,
            debouncedSearch,
            queryDates.start,
            queryDates.end,
          ] as const)
        : null,
    [hasServerQueryFilter, statusScope, debouncedSearch, queryDates.start, queryDates.end]
  );

  const {
    data: filteredDataset,
    error: filteredSwrError,
    isLoading: filteredLoading,
    isValidating: filteredValidating,
    mutate: mutateFiltered,
  } = useSWR(
    filteredSwrKey,
    async ([, scope, currentSearch, currentStart, currentEnd]) => {
      if (scope === "trash") {
        const primaryTrash = await fetchAllDonorPages(
          "trash",
          currentSearch,
          currentStart,
          currentEnd
        );

        if (primaryTrash.isD1) {
          return {
            rows: primaryTrash.rows.filter((r: any) =>
              isTrashedStatus(
                String(r?.status || r?.user_status || "").toLowerCase()
              )
            ),
            isD1: true,
            hasCombinedStats: primaryTrash.hasCombinedStats,
          };
        }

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

        return {
          rows: dedupeById([
            ...primaryTrash.rows,
            ...secondaryTrash.rows,
          ]).filter((r: any) =>
            isTrashedStatus(
              String(r?.status || r?.user_status || "").toLowerCase()
            )
          ),
          isD1: false,
          hasCombinedStats: false,
        };
      }

      return fetchAllDonorPages(
        undefined,
        currentSearch,
        currentStart,
        currentEnd
      );
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const activeAccountDataset = useMemo(() => {
    if (hasServerQueryFilter) {
      return filteredDataset ?? null;
    }
    if (!directoryDataset) return null;
    return {
      rows:
        statusScope === "trash"
          ? directoryDataset.trashRows
          : directoryDataset.allRows,
      isD1: directoryDataset.isD1,
      hasCombinedStats: directoryDataset.hasCombinedStats,
    };
  }, [hasServerQueryFilter, filteredDataset, directoryDataset, statusScope]);

  const accountRowsWithStats = useMemo(() => {
    const rawRows = activeAccountDataset?.rows ?? [];
    if (rawRows.length === 0) return rawRows;
    if (activeAccountDataset?.hasCombinedStats) return rawRows;
    if (!Array.isArray(completedDonations)) return rawRows;
    return combineDonorCompletedStats(rawRows, completedDonations);
  }, [activeAccountDataset, completedDonations]);

  // Complete registered/account donor identity index across active + trashed records
  const knownDonorIdentity = useMemo(() => {
    const combinedKnown = [
      ...(directoryDataset?.allRows ?? []),
      ...(directoryDataset?.trashRows ?? []),
      ...accountRowsWithStats,
    ];
    return buildKnownDonorIdentity(combinedKnown);
  }, [directoryDataset, accountRowsWithStats]);

  // Unique Guest Checkout Donors synthesized from completed donations
  const allSynthesizedGuestRows = useMemo(() => {
    if (!Array.isArray(completedDonations) || completedDonations.length === 0) {
      return [];
    }
    return aggregateUniqueGuestDonors(completedDonations, knownDonorIdentity);
  }, [completedDonations, knownDonorIdentity]);

  const isD1Source = Boolean(activeAccountDataset?.isD1);

  // Base filtered pool (responds to search + status + date filters) -> powers all 5 KPI cards
  const filteredPoolRows: any[] = useMemo(() => {
    const accountStartMs =
      !isD1Source && queryDates.start
        ? new Date(queryDates.start + "T00:00:00").getTime()
        : null;
    const accountEndMs =
      !isD1Source && queryDates.end
        ? new Date(queryDates.end + "T23:59:59.999").getTime()
        : null;

    const filteredAccounts = accountRowsWithStats.filter((r: any) => {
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

      if (accountStartMs !== null || accountEndMs !== null) {
        const ts = parseLocalTimestamp(createdDate(r));
        if (Number.isNaN(ts)) return false;
        if (accountStartMs !== null && ts < accountStartMs) return false;
        if (accountEndMs !== null && ts > accountEndMs) return false;
      }

      return true;
    });

    // Synthesized guest donors from completed donations have "active" status
    if (status === "trash") {
      return filteredAccounts;
    }
    if (status !== "all" && status !== "active") {
      return filteredAccounts;
    }

    const guestStartMs = queryDates.start
      ? new Date(queryDates.start + "T00:00:00").getTime()
      : null;
    const guestEndMs = queryDates.end
      ? new Date(queryDates.end + "T23:59:59.999").getTime()
      : null;

    const filteredGuests = allSynthesizedGuestRows.filter((g: any) => {
      if (debouncedSearch && !guestMatchesSearch(g, debouncedSearch)) {
        return false;
      }

      if (guestStartMs !== null || guestEndMs !== null) {
        const ts = parseLocalTimestamp(createdDate(g));
        if (Number.isNaN(ts)) return false;
        if (guestStartMs !== null && ts < guestStartMs) return false;
        if (guestEndMs !== null && ts > guestEndMs) return false;
      }

      return true;
    });

    if (filteredGuests.length === 0) {
      return filteredAccounts;
    }

    return [...filteredAccounts, ...filteredGuests].sort((a, b) => {
      const diff = rowSortTimestamp(b) - rowSortTimestamp(a);
      if (diff !== 0) return diff;
      return idOf(b) - idOf(a);
    });
  }, [
    accountRowsWithStats,
    allSynthesizedGuestRows,
    status,
    debouncedSearch,
    isD1Source,
    queryDates.start,
    queryDates.end,
  ]);

  // Live recalculated counts for All, Registered, Guest, Verified, Not Verified
  const summaryCounts = useMemo(() => {
    let all = 0;
    let registered = 0;
    let guest = 0;
    let verified = 0;
    let notVerified = 0;

    for (const row of filteredPoolRows) {
      all += 1;
      if (isGuestDonorRow(row)) {
        guest += 1;
      } else {
        registered += 1;
      }

      if (isDonorVerified(row)) {
        verified += 1;
      } else {
        notVerified += 1;
      }
    }

    return { all, registered, guest, verified, notVerified };
  }, [filteredPoolRows]);

  // Apply one-click summary card filter on top of `filteredPoolRows`
  const visibleRows: any[] = useMemo(() => {
    if (cardFilter === "all") return filteredPoolRows;
    return filteredPoolRows.filter((row: any) => {
      if (cardFilter === "registered") return !isGuestDonorRow(row);
      if (cardFilter === "guest") return isGuestDonorRow(row);
      if (cardFilter === "verified") return isDonorVerified(row);
      if (cardFilter === "not_verified") return !isDonorVerified(row);
      return true;
    });
  }, [filteredPoolRows, cardFilter]);

  const accountInitialLoading = hasServerQueryFilter
    ? filteredLoading && !filteredDataset
    : directoryLoading && !directoryDataset;
  const guestInitialLoading =
    status !== "trash" && donationsLoading && !completedDonations;
  const cardsInitialLoading = accountInitialLoading || guestInitialLoading;
  const loading = accountInitialLoading || guestInitialLoading;
  const isValidating =
    directoryValidating || donationsValidating || filteredValidating;
  const swrError = hasServerQueryFilter ? filteredSwrError : directoryError;

  const displayError =
    actionError ||
    (swrError instanceof Error
      ? swrError.message
      : swrError
        ? "Unable to load donors."
        : "");

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / 10));
  const pageRows = useMemo(
    () => visibleRows.slice((page - 1) * 10, page * 10),
    [visibleRows, page]
  );

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
  }, [status, cardFilter, debouncedSearch, queryDates.start, queryDates.end]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const refreshDonors = useCallback(async () => {
    await Promise.all([
      mutateDirectory(),
      mutateCompletedDonations(),
      hasServerQueryFilter ? mutateFiltered() : Promise.resolve(),
    ]);
  }, [
    mutateDirectory,
    mutateCompletedDonations,
    mutateFiltered,
    hasServerQueryFilter,
  ]);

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

  function openCreateFromGuest(r: any) {
    setActionError("");
    const display = resolveDonorDisplayName(r);
    const nameParts =
      display !== "Guest Donor" ? display.split(/\s+/).filter(Boolean) : [];
    const firstName = cleanText(r?.first_name) || nameParts[0] || "";
    const lastName =
      cleanText(r?.last_name) || nameParts.slice(1).join(" ") || "";
    const email = cleanText(r?.email ?? r?.user_email);
    const phone = cleanText(r?.phone);
    const baseUsername = (
      email.includes("@")
        ? email.split("@")[0]
        : [firstName, lastName].filter(Boolean).join(".")
    )
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "");

    setForm({
      first_name: firstName,
      last_name: lastName,
      email,
      username: baseUsername,
      password: "",
      phone,
    });
    setOpen(true);
  }

  async function beginEdit(r: any) {
    const id = idOf(r);
    if (id <= 0) return;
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
    if (id <= 0) return;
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
    if (id <= 0) return;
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
    const validIds = selectedIds.filter((id) => id > 0);
    if (!validIds.length) return;
    const confirmMsg =
      "Move " +
      String(validIds.length) +
      " selected donor" +
      (validIds.length === 1 ? "" : "s") +
      " to trash?";
    if (actionType === "trash" && !confirm(confirmMsg)) {
      return;
    }

    setActionError("");
    try {
      const d: any = await adminApi("donors/bulk-action", {
        method: "POST",
        body: JSON.stringify({
          ids: validIds,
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

  const selectablePageIds = useMemo(
    () =>
      pageRows
        .filter((r: any) => !r?.__synthesized_guest && idOf(r) > 0)
        .map((r: any) => idOf(r)),
    [pageRows]
  );

  const allSelected =
    selectablePageIds.length > 0 &&
    selectablePageIds.every((id: number) => selectedIds.includes(id));

  function toggleSelected(id: number) {
    if (id <= 0) return;
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((selectedId) => selectedId !== id)
        : [...current, id]
    );
  }

  function toggleAllSelected() {
    setSelectedIds((current) => {
      if (allSelected) {
        return current.filter((id) => !selectablePageIds.includes(id));
      }
      return Array.from(new Set([...current, ...selectablePageIds]));
    });
  }

  const hasDateFilter = Boolean(dateRange !== "all" || startDate || endDate);
  const hasBaseFilters = Boolean(
    status !== "all" || search.trim() || hasDateFilter
  );

  const formatShare = (count: number) => {
    if (summaryCounts.all <= 0) return "0% of total";
    return `${Math.round((count / summaryCounts.all) * 100)}% of total`;
  };

  const summaryCards: Array<{
    key: DonorCardFilter;
    label: string;
    count: number;
    subtitle: string;
    icon: string;
    iconBoxClass: string;
    activeCardClass: string;
    spanClass?: string;
  }> = [
    {
      key: "all",
      label: "All",
      count: summaryCounts.all,
      subtitle: hasBaseFilters ? "Matching filters" : "Total donors",
      icon: "solar:users-group-rounded-bold-duotone",
      iconBoxClass: "bg-primary/10 text-primary dark:bg-primary/20",
      activeCardClass:
        "border-primary bg-primary/[0.04] ring-1 ring-primary/30 dark:bg-primary/10",
      spanClass: "col-span-2 sm:col-span-1",
    },
    {
      key: "registered",
      label: "Registered",
      count: summaryCounts.registered,
      subtitle: formatShare(summaryCounts.registered),
      icon: "solar:user-check-rounded-bold-duotone",
      iconBoxClass:
        "bg-sky-500/10 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400",
      activeCardClass:
        "border-sky-500 bg-sky-500/[0.04] ring-1 ring-sky-500/30 dark:bg-sky-500/10",
    },
    {
      key: "guest",
      label: "Guest",
      count: summaryCounts.guest,
      subtitle: formatShare(summaryCounts.guest),
      icon: "solar:user-hand-up-bold-duotone",
      iconBoxClass:
        "bg-purple-500/10 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400",
      activeCardClass:
        "border-purple-500 bg-purple-500/[0.04] ring-1 ring-purple-500/30 dark:bg-purple-500/10",
    },
    {
      key: "verified",
      label: "Verified",
      count: summaryCounts.verified,
      subtitle: formatShare(summaryCounts.verified),
      icon: "solar:shield-check-bold-duotone",
      iconBoxClass:
        "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400",
      activeCardClass:
        "border-emerald-500 bg-emerald-500/[0.04] ring-1 ring-emerald-500/30 dark:bg-emerald-500/10",
    },
    {
      key: "not_verified",
      label: "Not Verified",
      count: summaryCounts.notVerified,
      subtitle: formatShare(summaryCounts.notVerified),
      icon: "solar:shield-warning-bold-duotone",
      iconBoxClass:
        "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400",
      activeCardClass:
        "border-amber-500 bg-amber-500/[0.04] ring-1 ring-amber-500/30 dark:bg-amber-500/10",
    },
  ];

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
            Donor details, account &amp; verification status, completed
            donations, total given and latest donation.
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
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button onClick={() => setForm(blank)}>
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

      {/* Interactive Summary Cards (Recalculated Live with Search, Status & Date Filters) */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-5">
        {summaryCards.map((card) => {
          const isActive = cardFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              aria-pressed={isActive}
              onClick={() =>
                setCardFilter((current) =>
                  current === card.key && card.key !== "all" ? "all" : card.key
                )
              }
              className={`group flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all ${
                card.spanClass ?? ""
              } ${
                isActive
                  ? card.activeCardClass
                  : "border-ld bg-white/60 hover:border-primary/40 hover:bg-lightgray/40 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
              }`}
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-darklink">
                  {card.label}
                </p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-dark dark:text-white">
                  {cardsInitialLoading ? "…" : card.count.toLocaleString()}
                </p>
                <p className="mt-1 truncate text-xs text-darklink">
                  {cardsInitialLoading ? "Calculating…" : card.subtitle}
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

      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_180px_240px]">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search donors by name, email or phone"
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

      {(cardFilter !== "all" ||
        status !== "all" ||
        search.trim() ||
        hasDateFilter) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Active filters:</span>

          {cardFilter !== "all" && (
            <button
              type="button"
              onClick={() => setCardFilter("all")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Segment: {CARD_FILTER_LABELS[cardFilter]} ×
            </button>
          )}

          {status !== "all" && (
            <button
              type="button"
              onClick={() => setStatus("all")}
              className="rounded-full border border-ld px-3 py-1 text-xs hover:bg-lightgray"
            >
              Status: {STATUS_FILTER_LABELS[status] || status} ×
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
              setCardFilter("all");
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
              <TableHead className="w-[52px]">
                <Checkbox
                  checked={allSelected}
                  disabled={selectablePageIds.length === 0}
                  onCheckedChange={toggleAllSelected}
                  aria-label="Select all donors on this page"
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
              pageRows.map((r: any, idx: number) => {
                const id = idOf(r);
                const isSynthesizedGuest = Boolean(r?.__synthesized_guest);
                const guest = isGuestDonorRow(r);
                const verified = isDonorVerified(r);
                const st = String(
                  r.status || r.user_status || "active"
                ).toLowerCase();
                const latest = latestDonation(r);
                const rowCurrency = r.currency || USD_PREFIX;
                const latestDonationId = Number(r?.__latest_donation_id ?? 0);

                const donorLinkPath =
                  !isSynthesizedGuest && id > 0
                    ? "/dashboard/donors/" + String(id)
                    : latestDonationId > 0
                      ? "/dashboard/donations/" + String(latestDonationId)
                      : "";

                const displayName = resolveDonorDisplayName(r);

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

                const rowKey = String(r?.__row_key ?? (id !== 0 ? id : idx));

                return (
                  <TableRow key={rowKey}>
                    <TableCell>
                      <Checkbox
                        checked={!isSynthesizedGuest && selectedIds.includes(id)}
                        disabled={isSynthesizedGuest || id <= 0}
                        onCheckedChange={() => toggleSelected(id)}
                        aria-label={"Select donor " + displayName}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                            guest
                              ? "bg-purple-500/10 text-purple-600 dark:bg-purple-500/20 dark:text-purple-300"
                              : "bg-lightprimary text-primary"
                          }`}
                        >
                          <Icon
                            icon={
                              guest
                                ? "solar:user-hand-up-line-duotone"
                                : "solar:user-rounded-line-duotone"
                            }
                            height={18}
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {donorLinkPath ? (
                              <Link
                                href={donorLinkPath}
                                className="font-medium hover:text-primary"
                              >
                                {displayName}
                              </Link>
                            ) : (
                              <span className="font-medium">{displayName}</span>
                            )}

                            <Badge
                              variant={guest ? "lightSecondary" : "lightPrimary"}
                              className="px-2 py-0 text-[11px] leading-5"
                            >
                              {guest ? "Guest" : "Registered"}
                            </Badge>

                            <Badge
                              variant={
                                verified ? "lightSuccess" : "lightWarning"
                              }
                              className="px-2 py-0 text-[11px] leading-5"
                            >
                              {verified ? "Verified" : "Not verified"}
                            </Badge>

                            {isTrashedStatus(st) && (
                              <Badge
                                variant="lightError"
                                className="px-2 py-0 text-[11px] leading-5"
                              >
                                Trashed
                              </Badge>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-darklink">
                            {cleanText(r.email ?? r.user_email) || "—"}
                            {cleanText(r.phone)
                              ? " · " + cleanText(r.phone)
                              : ""}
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
                            disabled={!isSynthesizedGuest && busy === id}
                          >
                            <Icon icon="solar:menu-dots-bold" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          {isSynthesizedGuest ? (
                            <>
                              {latestDonationId > 0 && (
                                <DropdownMenuItem
                                  onClick={() =>
                                    router.push(
                                      "/dashboard/donations/" +
                                        String(latestDonationId)
                                    )
                                  }
                                >
                                  <Icon icon="solar:eye-line-duotone" /> View
                                  latest donation
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem
                                onClick={() => openCreateFromGuest(r)}
                              >
                                <Icon icon="solar:user-plus-rounded-line-duotone" />{" "}
                                Create donor account
                              </DropdownMenuItem>
                            </>
                          ) : (
                            <>
                              <DropdownMenuItem
                                onClick={() => void beginEdit(r)}
                              >
                                <Icon icon="solar:pen-2-line-duotone" /> Edit /
                                Update
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => router.push(donorLinkPath)}
                              >
                                <Icon icon="solar:eye-line-duotone" /> View
                                donor
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              {isTrashedStatus(st) ? (
                                <>
                                  <DropdownMenuItem
                                    onClick={() => void restore(r)}
                                  >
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
                            </>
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