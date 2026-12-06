"use client";

import { Icon } from "@iconify/react";
import { Badge } from "@/components/ui/badge";
import { campaignImage } from "@/lib/dashboard/campaignMedia";

const COMPLETED_SET = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_SET = new Set([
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

function parseJsonObj(raw: unknown): Record<string, any> | null {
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

function v(d: any, ...keys: string[]) {
  for (const k of keys) {
    const val = d?.[k];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return val;
    }
  }
  return undefined;
}

export function donationAmount(d: any): number {
  const n = Number(
    v(d, "amount", "donation_amount", "total", "gross_amount") ?? 0
  );
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function donationStatus(d: any): string {
  const raw = String(v(d, "status", "donation_status") ?? "")
    .trim()
    .toLowerCase();
  const pay = String(v(d, "payment_status", "order_status") ?? "")
    .trim()
    .toLowerCase();

  if (raw === "refunded" || pay === "refunded") return "Refunded";
  if (
    raw === "cancelled" ||
    raw === "canceled" ||
    pay === "cancelled" ||
    pay === "canceled"
  ) {
    return "Cancelled";
  }
  if (
    raw === "failed" ||
    raw === "declined" ||
    raw === "rejected" ||
    pay === "failed" ||
    pay === "declined" ||
    pay === "rejected"
  ) {
    return "Failed";
  }
  if (pay && NON_COMPLETED_SET.has(pay)) return "Pending";
  if ((raw && COMPLETED_SET.has(raw)) || (pay && COMPLETED_SET.has(pay))) {
    return "Completed";
  }
  if (raw === "pending" || raw === "processing" || raw === "unpaid") {
    return "Pending";
  }

  const fallback = raw || pay || "pending";
  return fallback.charAt(0).toUpperCase() + fallback.slice(1);
}

export function donationCampaign(d: any): string {
  const camp = parseJsonObj(d?.campaign) ?? d?.campaign;
  const cid = v(d, "campaign_id") ?? camp?.id;
  return String(
    camp?.title ||
      v(d, "campaign_title", "title") ||
      `Campaign #${cid || "—"}`
  );
}

export function donationImage(d: any): string {
  const viaHelper = campaignImage(d);
  if (viaHelper) return String(viaHelper);
  try {
    const camp = parseJsonObj(d?.campaign) ?? d?.campaign ?? {};
    let imgs = camp?.images;
    if (typeof imgs === "string" && imgs.trim().startsWith("[")) {
      imgs = JSON.parse(imgs);
    }
    if (Array.isArray(imgs) && imgs.length > 0) {
      const first = imgs[0];
      if (typeof first === "string") return first;
      return first?.sizes?.thumbnail?.url || first?.url || first?.src || "";
    }
  } catch {
    // Ignore malformed JSON
  }
  return "";
}

export function donationDate(d: any): string {
  const raw = v(d, "created_at", "date_created", "date", "created");
  if (!raw) return "—";
  const str = String(raw).trim();
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime())
    ? str
    : parsed.toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

function resolveFundraiserName(d: any): string {
  const f = parseJsonObj(d?.fundraiser) ?? d?.fundraiser;
  const camp = parseJsonObj(d?.campaign) ?? d?.campaign;
  const cf = parseJsonObj(camp?.fundraiser) ?? camp?.fundraiser;

  const fullFrom = (p: any) =>
    p && typeof p === "object"
      ? [p.first_name, p.last_name].filter(Boolean).join(" ").trim()
      : "";

  return String(
    f?.display_name ||
      fullFrom(f) ||
      f?.name ||
      d?.fundraiser_name ||
      camp?.fundraiser_name ||
      cf?.display_name ||
      fullFrom(cf) ||
      cf?.name ||
      "Fundraiser"
  );
}

export default function DonationDetailsModal({
  donation,
  onClose,
}: {
  donation: any;
  onClose: () => void;
}) {
  const status = donationStatus(donation);
  const amount = donationAmount(donation);
  const img = donationImage(donation);
  const isCompleted = status.toLowerCase() === "completed";
  const badgeVariant = isCompleted
    ? "lightSuccess"
    : ["failed", "cancelled"].includes(status.toLowerCase())
      ? "lightError"
      : "lightWarning";
  const amountFormatted = `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[520px] overflow-hidden rounded-xl bg-white shadow-2xl dark:bg-darkgray dark:text-white">
        <div className="flex items-center justify-between border-b border-ld px-5 py-4">
          <h3 className="flex items-center gap-2 font-semibold">
            <Icon icon="solar:hand-heart-line-duotone" className="text-xl text-primary" />
            Donation Details
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-ld p-2 text-darklink hover:text-dark dark:hover:text-white"
          >
            <Icon icon="solar:close-circle-linear" />
          </button>
        </div>

        <div className="space-y-4 bg-lightgray/40 p-5 dark:bg-dark/40">
          <div className="flex items-center justify-between text-xs text-darklink">
            <span>Created on {donationDate(donation)}</span>
            <Badge variant={badgeVariant as any}>{status}</Badge>
          </div>

          <div className="flex items-center gap-3 rounded-lg bg-white p-3 dark:bg-darkgray">
            {img ? (
              <img
                src={img}
                alt=""
                className="h-14 w-14 shrink-0 rounded-md object-cover"
              />
            ) : (
              <div className="h-14 w-14 shrink-0 rounded-md bg-lightgray dark:bg-gray-800" />
            )}
            <div className="min-w-0">
              <div className="truncate font-medium">
                {donationCampaign(donation)}
              </div>
              <div className="mt-1 truncate text-sm text-darklink">
                by {resolveFundraiserName(donation)}
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-white p-4 dark:bg-darkgray">
            <p className="text-sm text-darklink">Donation Amount</p>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {amountFormatted}
            </div>
          </div>

          <div className="rounded-lg bg-white p-4 dark:bg-darkgray">
            <div className="flex items-center justify-between">
              <b>Payment</b>
              <Badge variant={badgeVariant as any}>{status}</Badge>
            </div>
            <div className="mt-4 space-y-3 rounded-md border border-ld p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-darklink">Donation Amount</span>
                <span className="tabular-nums">{amountFormatted}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Total</span>
                <span className="tabular-nums">{amountFormatted}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}