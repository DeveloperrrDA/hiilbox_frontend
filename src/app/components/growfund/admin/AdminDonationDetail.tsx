"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import CardBox from "@/app/components/shared/CardBox";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@iconify/react";
import useSWR from "swr";
import { adminApi, dataFrom, fmtDate, money, rowsFrom } from "./adminApi";
import { campaignImage as campaignImageUrl } from "@/lib/dashboard/campaignMedia";

const USD_SIGN = String.fromCharCode(36);

const COMPLETED_STATUS_SET = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const GATEWAY_LABELS: Record<string, string> = {
  zes_pay: "Waafi",
  edahab_pay: "eDahab",
  premier_wallet_pay: "Premier Wallet",
  card_pay: "Credit / Debit Card",
  sifalo: "Credit / Debit Card (Sifalo)",
  sifalo_pay: "Credit / Debit Card (Sifalo)",
  shalo: "Credit / Debit Card",
  shalo_pay: "Credit / Debit Card",
  bacs: "Bank / Offline",
  cheque: "Check Payment",
  cod: "Cash on Delivery",
  manual: "Manual / Offline",
  offline: "Offline Payment",
};

function deepValue(input: any, keys: string[]): any {
  if (!input || typeof input !== "object") return undefined;
  for (const key of keys) {
    if (input[key] !== undefined && input[key] !== null && input[key] !== "") {
      return input[key];
    }
  }
  for (const value of Object.values(input)) {
    if (value && typeof value === "object") {
      const found = deepValue(value, keys);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function parseJsonValue(value: any): any {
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

function isTruthyFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return (
      normalized === "1" ||
      normalized === "true" ||
      normalized === "yes" ||
      normalized === "verified"
    );
  }
  return false;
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
    lower === "—"
  );
}

function resolveAdminDonorName(
  donorObj: Record<string, any>,
  donation: Record<string, any>
): string {
  const dFirst = cleanText(donorObj?.first_name);
  const dLast = cleanText(donorObj?.last_name);
  const combinedDonor = [dFirst, dLast]
    .filter((part) => part && !isPlaceholderName(part))
    .join(" ")
    .trim();

  if (combinedDonor) return combinedDonor;

  for (const candidate of [
    donorObj?.display_name,
    donorObj?.full_name,
    donorObj?.name,
  ]) {
    const cleaned = cleanText(candidate);
    if (cleaned && !isPlaceholderName(cleaned)) return cleaned;
  }

  const rFirst = cleanText(donation?.donor_first_name ?? donation?.first_name);
  const rLast = cleanText(donation?.donor_last_name ?? donation?.last_name);
  const combinedRow = [rFirst, rLast]
    .filter((part) => part && !isPlaceholderName(part))
    .join(" ")
    .trim();

  if (combinedRow) return combinedRow;

  for (const candidate of [
    donation?.donor_name,
    donation?.full_name,
    donation?.display_name,
  ]) {
    const cleaned = cleanText(candidate);
    if (cleaned && !isPlaceholderName(cleaned)) return cleaned;
  }

  for (const candidate of [
    donorObj?.username,
    donorObj?.email,
    donorObj?.user_email,
    donation?.donor_email,
    donation?.email,
  ]) {
    const cleaned = cleanText(candidate);
    if (cleaned) return cleaned;
  }

  return isTruthyFlag(donation?.is_anonymous) ? "Anonymous" : "Guest";
}

function formatBillingAddress(raw: any): string {
  const parsed = parseJsonValue(raw);
  if (!parsed) return "";

  if (typeof parsed === "string") {
    return parsed.trim();
  }

  if (typeof parsed === "object") {
    const addr = parsed as Record<string, unknown>;
    const orderedKeys = [
      "address_1",
      "address1",
      "address",
      "street",
      "address_2",
      "address2",
      "city",
      "state",
      "region",
      "province",
      "postcode",
      "postal_code",
      "zip",
      "country",
    ];

    const parts: string[] = [];
    const seen = new Set<string>();

    for (const key of orderedKeys) {
      const val = addr[key];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        parts.push(String(val).trim());
      }
      seen.add(key);
    }

    for (const [key, val] of Object.entries(addr)) {
      if (seen.has(key)) continue;
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        parts.push(String(val).trim());
      }
    }

    return parts.join(", ");
  }

  return "";
}

function prettifyGatewayToken(token: string): string {
  const lower = token.toLowerCase();
  if (GATEWAY_LABELS[lower]) return GATEWAY_LABELS[lower];
  if (/^[a-z0-9]+(?:[_-][a-z0-9]+)+$/i.test(token)) {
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

function statusOf(row: any) {
  const rawStatus = String(row?.status ?? row?.donation_status ?? "")
    .trim()
    .toLowerCase();
  if (rawStatus === "trash" || rawStatus === "trashed") {
    return "trashed";
  }
  if (rawStatus) return rawStatus;
  const paymentStatus = String(row?.payment_status ?? "")
    .trim()
    .toLowerCase();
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
  return upper;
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

function activityTitle(activity: any) {
  const raw = deepValue(activity, [
    "title",
    "activity_title",
    "action",
    "event",
    "activity_type",
    "type",
  ]);

  if (!raw) return "Donation activity";

  const value = String(raw).replace(/[_-]+/g, " ").trim();
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function activityText(activity: any) {
  const text = deepValue(activity, [
    "description",
    "message",
    "content",
    "activity",
  ]);

  return text ? String(text) : "";
}

function activityDate(activity: any) {
  return deepValue(activity, [
    "created_at",
    "date_created",
    "created",
    "date",
    "timestamp",
  ]);
}

type Props = { donationId: number };

export default function AdminDonationDetail({ donationId }: Props) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState("");

  const {
    data: detailBundle,
    error: swrError,
    isLoading,
    mutate,
  } = useSWR(
    donationId > 0 ? (["admin_donation_detail", donationId] as const) : null,
    async ([, targetDonationId]) => {
      const detailResponse: any = await adminApi(
        "donations/" + String(targetDonationId)
      );
      const detail = dataFrom(detailResponse);
      const donationDetail = detail?.donation ?? detail ?? {};

      // Check if D1 batch already returned activities & joined campaign metadata
      const embeddedActivities: any[] | null = Array.isArray(
        detailResponse?.activities
      )
        ? detailResponse.activities
        : Array.isArray(detail?.activities)
          ? detail.activities
          : Array.isArray(donationDetail?.activities)
            ? donationDetail.activities
            : null;

      const parsedCampaign = parseJsonValue(donationDetail?.campaign);
      const embeddedCampaign =
        parsedCampaign && typeof parsedCampaign === "object"
          ? parsedCampaign
          : null;

      const campaignId = Number(
        embeddedCampaign?.id ?? donationDetail?.campaign_id ?? 0
      );

      const hasEmbeddedCampaignDetails = Boolean(
        embeddedCampaign &&
          (embeddedCampaign.goal_amount !== undefined ||
            embeddedCampaign.fund_raised !== undefined ||
            embeddedCampaign.start_date !== undefined)
      );

      // WordPress fallback: fetch separate activities/campaign only if not already hydrated by D1
      const [fallbackActivityRes, fallbackCampaignRes] = await Promise.all([
        embeddedActivities === null
          ? adminApi(
              "donation/activities?page=1&per_page=100&donation_id=" +
                String(targetDonationId)
            ).catch(() => null)
          : Promise.resolve(null),
        campaignId > 0 && !hasEmbeddedCampaignDetails
          ? adminApi("campaigns/" + String(campaignId)).catch(() => null)
          : Promise.resolve(null),
      ]);

      const resolvedActivities =
        embeddedActivities !== null
          ? embeddedActivities
          : fallbackActivityRes
            ? rowsFrom(fallbackActivityRes)
            : [];

      let resolvedCampaign = embeddedCampaign ?? {};
      if (fallbackCampaignRes) {
        const campaignData = dataFrom(fallbackCampaignRes);
        resolvedCampaign =
          campaignData?.campaign ?? campaignData ?? embeddedCampaign ?? {};
      }

      return {
        donation: donationDetail,
        campaign: resolvedCampaign,
        activities: resolvedActivities,
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
    }
  );

  const donation = detailBundle?.donation ?? {};
  const campaign = detailBundle?.campaign ?? {};
  const activities: any[] = detailBundle?.activities ?? [];
  const loading = isLoading;
  const error =
    actionError ||
    (swrError instanceof Error
      ? swrError.message
      : swrError
        ? "Unable to load donation details."
        : "");

  const status = statusOf(donation);
  const statusBadge = getDonationStatusBadge(status);
  const statusPillClasses =
    "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap " +
    statusBadge.className;

  const rawCurrency = String(
    donation?.currency_code ??
      donation?.currency ??
      donation?.currency_symbol ??
      "USD"
  )
    .trim()
    .toUpperCase();

  const currencySymbolMap: Record<string, string> = {
    [USD_SIGN]: "USD",
    ["US" + USD_SIGN]: "USD",
    "€": "EUR",
    "£": "GBP",
    KSH: "KES",
    KSHS: "KES",
  };

  const normalizedCurrency = currencySymbolMap[rawCurrency] ?? rawCurrency;
  const currency = isThreeLetterAlpha(normalizedCurrency)
    ? normalizedCurrency
    : "USD";

  const campaignTitle = String(
    campaign?.title ??
      donation?.campaign?.title ??
      donation?.campaign_title ??
      donation?.campaign_name ??
      (donation?.campaign_id
        ? "Campaign #" + String(donation.campaign_id)
        : "Campaign")
  );

  const campaignImage = campaignImageUrl(
    Object.keys(campaign).length ? campaign : donation
  );

  const fundraiserName = String(
    campaign?.fundraiser?.display_name ??
      campaign?.fundraiser?.name ??
      campaign?.author?.display_name ??
      campaign?.author?.name ??
      campaign?.fundraiser_name ??
      campaign?.author_name ??
      donation?.campaign?.fundraiser?.display_name ??
      donation?.campaign?.fundraiser?.name ??
      donation?.campaign?.author?.display_name ??
      donation?.campaign?.author?.name ??
      donation?.fundraiser_name ??
      donation?.creator_name ??
      donation?.author_name ??
      "—"
  );

  const campaignStartDate =
    campaign?.start_date ??
    campaign?.created_at ??
    campaign?.date_created ??
    donation?.campaign_start_date;

  const campaignGoal = Number(
    campaign?.goal_amount ??
      campaign?.goal ??
      campaign?.target_amount ??
      donation?.campaign?.goal_amount ??
      donation?.campaign_goal ??
      0
  );

  const campaignRaised = Number(
    campaign?.fund_raised ??
      campaign?.raised_amount ??
      campaign?.amount_raised ??
      campaign?.total_raised ??
      donation?.campaign?.fund_raised ??
      donation?.campaign?.raised_amount ??
      0
  );

  // =========================================================================
  // DONOR CARD RESOLUTION (Always shows `first_name` + `last_name` for Admin)
  // =========================================================================
  const parsedDonor = parseJsonValue(donation?.donor ?? donation?.user);
  const donorObj: Record<string, any> =
    parsedDonor && typeof parsedDonor === "object" ? parsedDonor : {};

  const resolvedDonorId = Number(
    donorObj?.id ??
      donorObj?.ID ??
      donorObj?.user_id ??
      donation?.donor_id ??
      donation?.user_id ??
      0
  );
  const isGuestDonor =
    !Number.isFinite(resolvedDonorId) || resolvedDonorId <= 0;
  const isAnonymous = isTruthyFlag(donation?.is_anonymous);

  const donorName = resolveAdminDonorName(donorObj, donation);

  const rawDonorEmail =
    donorObj?.email ??
    donorObj?.user_email ??
    donation?.donor_email ??
    donation?.email ??
    donation?.user_email ??
    "";
  const donorEmail = cleanText(rawDonorEmail) || "—";

  const rawDonorPhone =
    donorObj?.phone ?? donation?.donor_phone ?? donation?.phone ?? "";
  const donorPhone = cleanText(rawDonorPhone);

  const donorVerifiedCandidate =
    donorObj?.is_verified ??
    donorObj?.email_verified ??
    donorObj?.is_email_verified ??
    donorObj?.email_verified_at ??
    donorObj?.verified_email ??
    donation?.donor_is_verified ??
    donation?.email_verified ??
    donation?.is_email_verified ??
    donation?.email_verified_at ??
    donation?.verified_email ??
    false;

  const emailVerified =
    isTruthyFlag(donorVerifiedCandidate) ||
    (typeof donorVerifiedCandidate === "string" &&
      donorVerifiedCandidate.trim() !== "" &&
      donorVerifiedCandidate.trim().toLowerCase() !== "false" &&
      donorVerifiedCandidate.trim() !== "0");

  const formattedBillingAddress = formatBillingAddress(
    donorObj?.billing_address ??
      donorObj?.address ??
      donation?.billing_address ??
      donation?.address ??
      null
  );

  // =========================================================================
  // PAYMENT, ORIGINAL CURRENCY & TIMELINE FIELDS (5-Decimal Exact)
  // =========================================================================
  const paymentMethod = resolvePaymentMethod(donation);
  const transactionId = cleanText(donation?.transaction_id);

  const rawOriginalCurrency =
    cleanText(donation?.original_currency) ||
    cleanText(donation?.original_payment_currency) ||
    cleanText(donation?.order_currency) ||
    cleanText(donation?.payment_currency);

  const originalCurrencyDisplay = normalizeDisplayCurrency(
    rawOriginalCurrency,
    "—"
  );

  const originalDonationAmountDisplay = formatOriginalMajorAmount(
    donation?.original_donation_amount,
    rawOriginalCurrency
  );

  const originalTipAmountDisplay = formatOriginalMajorAmount(
    donation?.original_tip_amount,
    rawOriginalCurrency
  );

  const grossRaw = Number(
    donation?.amount ?? donation?.donation_amount ?? donation?.total ?? 0
  );
  const grossAmount = Number.isFinite(grossRaw) ? grossRaw : 0;

  const grossMicro5 = dollarsToMicro5(
    donation?.amount ?? donation?.donation_amount ?? donation?.total ?? 0
  );
  const gatewayFeeMicro5 = centsToMicro5(donation?.gateway_fee);
  const platformFeeMicro5 = centsToMicro5(donation?.platform_fee);
  const tipAmountMicro5 = centsToMicro5(donation?.tip_amount);
  const processingFeesMicro5 = gatewayFeeMicro5 + platformFeeMicro5;
  const netAmountMicro5 = Math.max(0, grossMicro5 - processingFeesMicro5);

  const createdAt =
    donation?.created_at ??
    donation?.date_created ??
    donation?.created_date ??
    donation?.date;
  const notes = donation?.notes ?? donation?.note;

  const timeline = useMemo(() => {
    if (activities.length) return activities;
    if (!donationId) return [];
    return [
      {
        id: "created-" + String(donationId),
        title: "Created donation",
        description: "Donation was created.",
        date: createdAt,
      },
    ];
  }, [activities, donationId, createdAt]);

  async function deleteDonation() {
    if (!confirm("Move this donation to trash?")) return;
    setDeleting(true);
    setActionError("");
    try {
      await adminApi("donation/" + String(donationId) + "/delete", {
        method: "POST",
        body: JSON.stringify({ is_permanent: false }),
      });
      await mutate();
      router.push("/dashboard/donations");
      router.refresh();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to delete donation."
      );
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <CardBox>
        <div className="py-16 text-center text-darklink">Loading donation…</div>
      </CardBox>
    );
  }

  const progressWidth =
    campaignGoal > 0
      ? String(Math.min(100, (campaignRaised / campaignGoal) * 100)) + "%"
      : "0%";

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push("/dashboard/donations")}
            aria-label="Back to donations"
          >
            <Icon icon="solar:arrow-left-linear" />
          </Button>
          <div>
            <h2 className="text-xl font-semibold">Donation #{donationId}</h2>
            <p className="text-sm text-darklink">
              Placed on {fmtDate(createdAt)}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          className="text-error"
          disabled={deleting}
          onClick={() => void deleteDonation()}
        >
          <Icon icon="solar:trash-bin-trash-line-duotone" />{" "}
          {deleting ? "Deleting…" : "Delete Donation"}
        </Button>
      </div>

      {error && (
        <div className="rounded-md bg-lighterror px-4 py-3 text-sm text-error">
          {error}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          <CardBox>
            <div className="flex gap-4">
              {campaignImage ? (
                <img
                  src={String(campaignImage)}
                  alt=""
                  className="h-28 w-28 shrink-0 rounded-md object-cover"
                />
              ) : (
                <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-md bg-lightgray">
                  <Icon
                    icon="solar:gallery-wide-line-duotone"
                    className="text-3xl text-darklink"
                  />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-semibold">{campaignTitle}</h3>
                <p className="mt-1 text-sm text-darklink">
                  by {fundraiserName} ·{" "}
                  {campaignStartDate
                    ? fmtDate(campaignStartDate)
                    : "Start date unavailable"}
                </p>
                {campaignGoal > 0 && (
                  <>
                    <div className="mt-4 h-2 overflow-hidden rounded-full bg-lightgray">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: progressWidth }}
                      />
                    </div>
                    <p className="mt-2 font-medium">
                      {money(campaignRaised, currency)} of{" "}
                      {money(campaignGoal, currency)}
                    </p>
                  </>
                )}
              </div>
            </div>
          </CardBox>

          <CardBox>
            <div className="mb-5 flex items-center justify-between">
              <h3 className="text-lg font-semibold">Payment</h3>
              <span className={statusPillClasses}>{statusBadge.label}</span>
            </div>

            <div className="rounded-md border border-ld">
              <div className="flex items-center justify-between border-b border-ld px-4 py-3">
                <span>Donation</span>
                <strong className="tabular-nums">
                  {money(grossAmount, currency)}
                </strong>
              </div>
              <div className="flex items-center justify-between border-b border-ld px-4 py-3">
                <span>Gateway Fee</span>
                <span className="tabular-nums">
                  {formatMicro5(gatewayFeeMicro5, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-ld px-4 py-3">
                <span>Platform Fee</span>
                <span className="tabular-nums">
                  {formatMicro5(platformFeeMicro5, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-ld px-4 py-3">
                <span>Tip Amount</span>
                <span className="tabular-nums">
                  {formatMicro5(tipAmountMicro5, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <strong>Net Amount</strong>
                <strong className="tabular-nums text-success">
                  {formatMicro5(netAmountMicro5, currency)}
                </strong>
              </div>
            </div>

            <h4 className="mb-2.5 mt-5 text-sm font-semibold text-darklink">
              Checkout &amp; Original Currency
            </h4>
            <div className="rounded-md border border-ld">
              <div className="flex items-center justify-between border-b border-ld px-4 py-3">
                <span>Payment Method</span>
                <span className="font-medium">{paymentMethod}</span>
              </div>
              <div className="flex items-center justify-between border-b border-ld px-4 py-3">
                <span>Transaction ID</span>
                <span className="tabular-nums">{transactionId || "—"}</span>
              </div>
              <div className="flex items-center justify-between border-b border-ld px-4 py-3">
                <span>Original Currency</span>
                <span className="font-medium uppercase">
                  {originalCurrencyDisplay}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-ld px-4 py-3">
                <span>Original Donation Amount</span>
                <strong className="tabular-nums">
                  {originalDonationAmountDisplay}
                </strong>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span>Original Tip Amount</span>
                <span className="tabular-nums">{originalTipAmountDisplay}</span>
              </div>
            </div>
          </CardBox>
        </div>

        <div className="space-y-5">
          <CardBox>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-semibold">Donor</h3>
              <div className="flex items-center gap-1.5">
                {isAnonymous && (
                  <Badge variant="lightWarning">Anonymous</Badge>
                )}
                <Badge
                  variant={isGuestDonor ? "lightSecondary" : "lightPrimary"}
                >
                  {isGuestDonor
                    ? "Guest"
                    : "Donor #" + String(resolvedDonorId)}
                </Badge>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-lightgray text-base font-medium">
                {donorName
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((x) => x[0]?.toUpperCase())
                  .join("") || "GD"}
              </div>
              <div className="min-w-0">
                <p className="truncate font-medium">{donorName}</p>
                <p className="text-xs text-darklink">
                  Donation #{donationId}
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-4 text-sm">
              <div className="flex flex-wrap items-center gap-2.5">
                <Icon
                  icon="solar:letter-line-duotone"
                  className="shrink-0 text-xl text-darklink"
                />
                <span className="break-all">{donorEmail}</span>
                <Badge variant={emailVerified ? "lightSuccess" : "lightWarning"}>
                  {emailVerified ? "Verified" : "Not verified"}
                </Badge>
              </div>

              {donorPhone && (
                <div className="flex items-center gap-2.5">
                  <Icon
                    icon="solar:phone-line-duotone"
                    className="shrink-0 text-xl text-darklink"
                  />
                  <span>{donorPhone}</span>
                </div>
              )}

              <div className="flex items-start gap-2.5">
                <Icon
                  icon="solar:map-point-line-duotone"
                  className="mt-0.5 shrink-0 text-xl text-darklink"
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-darklink">
                    Billing address
                  </p>
                  {formattedBillingAddress ? (
                    <p className="mt-0.5 text-dark dark:text-white">
                      {formattedBillingAddress}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-darklink">—</p>
                  )}
                </div>
              </div>
            </div>
          </CardBox>

          {notes && (
            <CardBox>
              <h3 className="mb-3 text-lg font-semibold">Notes</h3>
              <p className="whitespace-pre-wrap text-sm text-darklink">
                {String(notes)}
              </p>
            </CardBox>
          )}
        </div>
      </div>

      <CardBox>
        <h3 className="mb-4 text-xl font-semibold">Donation Activity</h3>
        {timeline.length > 0 ? (
          <div className="relative ml-4 border-l border-ld pl-8">
            {timeline.map((activity: any, index: number) => (
              <div
                key={String(activity?.id ?? activity?.activity_id ?? index)}
                className="relative pb-8 last:pb-1"
              >
                <span className="absolute -left-[43px] top-1 flex h-8 w-8 items-center justify-center rounded-md bg-white dark:bg-dark">
                  <span className="h-3 w-3 rounded-full bg-darklink" />
                </span>

                <p className="font-medium">{activityTitle(activity)}</p>

                {activityText(activity) && (
                  <p className="mt-1 text-sm text-darklink">
                    {activityText(activity)}
                  </p>
                )}

                {activityDate(activity) && (
                  <p className="mt-1 text-xs text-darklink">
                    {fmtDate(activityDate(activity))}
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-darklink">
            No activity has been recorded for this donation.
          </p>
        )}
      </CardBox>
    </div>
  );
}