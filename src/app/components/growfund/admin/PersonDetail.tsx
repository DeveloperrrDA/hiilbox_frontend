"use client";

import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import CardBox from "@/app/components/shared/CardBox";
import { adminApi, dataFrom, rowsFrom } from "./adminApi";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { dashboardRole, savedDashboardUser } from "@/lib/dashboard/roles";

const USD_SIGN = String.fromCharCode(36);

/* -------------------------------------------------------------------------- */
/*                              Activity Constants                            */
/* -------------------------------------------------------------------------- */

const ACTIVITY_TYPES = {
  TIMELINE: "timeline",
  CAMPAIGN_SUBMITTED_FOR_REVIEW: "campaign-submitted-for-review",
  CAMPAIGN_RE_SUBMITTED_FOR_REVIEW: "campaign-re-submitted-for-review",
  CAMPAIGN_DECLINED: "campaign-declined",
  CAMPAIGN_APPROVED_AND_PUBLISHED: "campaign-approved-and-published",
  CAMPAIGN_SET_DEADLINE: "campaign-set-deadline",
  CAMPAIGN_REMOVED_DEADLINE: "campaign-removed-deadline",
  CAMPAIGN_EXTENDED_DEADLINE: "campaign-extended-deadline",
  CAMPAIGN_MARKED_AS_COMPLETED: "campaign-marked-as-completed",
  CAMPAIGN_POST_UPDATE: "campaign-post-update",
  CAMPAIGN_GOAL_REACHED: "campaign-goal-reached",
  CAMPAIGN_COMMENT: "commented-on-the-campaign",
  DONATION_CREATION: "donation-created",
  DONATION_CANCELLED: "donation-cancelled",
  DONATION_FAILED: "donation-failed",
  DONATION_COMPLETED: "donation-completed",
} as const;

type ActivityTone = "success" | "primary" | "warning" | "error" | "neutral";

interface ActivityVisual {
  icon: string;
  tone: ActivityTone;
  badgeLabel: string;
  message: ReactNode;
}

const TONE_STYLES: Record<
  ActivityTone,
  { ring: string; badge: string; highlight: string }
> = {
  success: {
    ring: "bg-emerald-500/10 text-emerald-600 ring-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-400",
    badge:
      "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    highlight: "font-semibold text-emerald-600 dark:text-emerald-400",
  },
  primary: {
    ring: "bg-primary/10 text-primary ring-primary/20",
    badge: "bg-primary/10 text-primary",
    highlight: "font-semibold text-primary",
  },
  warning: {
    ring: "bg-amber-500/10 text-amber-600 ring-amber-500/20 dark:bg-amber-500/15 dark:text-amber-400",
    badge:
      "bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
    highlight: "font-semibold text-amber-600 dark:text-amber-400",
  },
  error: {
    ring: "bg-rose-500/10 text-rose-600 ring-rose-500/20 dark:bg-rose-500/15 dark:text-rose-400",
    badge:
      "bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    highlight: "font-semibold text-rose-600 dark:text-rose-400",
  },
  neutral: {
    ring: "bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:bg-slate-400/15 dark:text-slate-300",
    badge:
      "bg-slate-500/10 text-slate-700 dark:bg-slate-400/15 dark:text-slate-300",
    highlight: "font-semibold text-foreground",
  },
};

/* -------------------------------------------------------------------------- */
/*                      Currency & 5-Decimal Fee Helpers                      */
/* -------------------------------------------------------------------------- */

function formatUsd(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return (
    USD_SIGN +
    safe.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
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

function centsToMicro5(value: unknown): number {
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
  const fracPart = (parts[1] || "").slice(0, 3).padEnd(3, "0");
  return Number(wholePart) * 1000 + Number(fracPart);
}

function formatMicro5Usd(micro5: number): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return USD_SIGN + whole.toLocaleString("en-US") + "." + frac;
}

/* -------------------------------------------------------------------------- */
/*                    Campaign Status Icons & Text Styling                    */
/* -------------------------------------------------------------------------- */

function isTruthyFlag(value: unknown): boolean {
  return (
    value === true ||
    value === 1 ||
    String(value ?? "").trim().toLowerCase() === "true" ||
    String(value ?? "").trim() === "1"
  );
}

function effectiveCampaignStatus(campaign: any): string {
  const normalize = (val: unknown) => String(val ?? "").trim().toLowerCase();
  const primaryStatus =
    [
      campaign?.status,
      campaign?.campaign_status,
      campaign?.post_status,
      campaign?.campaign?.status,
    ]
      .map(normalize)
      .find(Boolean) || "unknown";

  if (primaryStatus === "trash" || primaryStatus === "trashed") {
    return "trashed";
  }

  if (
    ["pending", "review", "submitted", "awaiting_review", "inactive"].includes(
      primaryStatus
    )
  ) {
    return "pending";
  }

  if (["declined", "denied", "rejected"].includes(primaryStatus)) {
    return "declined";
  }

  if (["cancelled", "canceled"].includes(primaryStatus)) {
    return "cancelled";
  }

  if (primaryStatus === "draft") {
    return "draft";
  }

  const secondaryStatus = [
    campaign?.secondary_status,
    campaign?.campaign_secondary_status,
    campaign?.campaign?.secondary_status,
  ]
    .map(normalize)
    .find(Boolean);

  if (
    isTruthyFlag(campaign?.is_ended ?? campaign?.campaign?.is_ended) ||
    primaryStatus === "ended" ||
    secondaryStatus === "ended"
  ) {
    return "ended";
  }

  if (
    isTruthyFlag(campaign?.is_paused ?? campaign?.campaign?.is_paused) ||
    primaryStatus === "paused" ||
    primaryStatus === "pause" ||
    secondaryStatus === "paused"
  ) {
    return "paused";
  }

  if (
    isTruthyFlag(campaign?.is_hidden ?? campaign?.campaign?.is_hidden) ||
    primaryStatus === "hidden" ||
    secondaryStatus === "hidden"
  ) {
    return "hidden";
  }

  if (
    secondaryStatus &&
    !["", "none", "null", "default", "false", "0", "visible"].includes(
      secondaryStatus
    )
  ) {
    return secondaryStatus;
  }

  if (primaryStatus === "completed" || primaryStatus === "complete") {
    return "completed";
  }

  if (primaryStatus === "funded") {
    return "funded";
  }

  const hasGoalFlag =
    campaign?.has_goal === undefined || campaign?.has_goal === null
      ? true
      : isTruthyFlag(campaign?.has_goal);
  const goalAmount = Number(campaign?.goal_amount ?? campaign?.goal ?? 0);
  const raisedAmount = Number(
    campaign?.fund_raised ?? campaign?.raised_amount ?? 0
  );
  if (
    hasGoalFlag &&
    Number.isFinite(goalAmount) &&
    goalAmount > 0 &&
    Number.isFinite(raisedAmount) &&
    raisedAmount >= goalAmount
  ) {
    return "funded";
  }

  return primaryStatus;
}

function getCampaignStatusVisual(rawStatus: unknown): {
  label: string;
  icon: string;
  iconClassName: string;
} {
  const normalized = String(rawStatus ?? "")
    .trim()
    .toLowerCase();

  if (!normalized || normalized === "unknown" || normalized === "—") {
    return {
      label: "Unknown",
      icon: "solar:question-circle-outline",
      iconClassName: "text-[#64748b] dark:text-[#94a3b8] [.dark_&]:text-[#94a3b8]",
    };
  }

  const prettyLabel = normalized
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  // Published / Active / Approved: green check-circle-outline
  if (["published", "active", "approved"].includes(normalized)) {
    return {
      label: prettyLabel,
      icon: "solar:check-circle-outline",
      iconClassName: "text-[#16a34a] dark:text-[#4ade80] [.dark_&]:text-[#4ade80]",
    };
  }

  // Funded: green confetti-outline
  if (normalized === "funded") {
    return {
      label: "Funded",
      icon: "solar:confetti-outline",
      iconClassName: "text-[#16a34a] dark:text-[#4ade80] [.dark_&]:text-[#4ade80]",
    };
  }

  // Ended: red close-circle-outline
  if (normalized === "ended") {
    return {
      label: "Ended",
      icon: "solar:close-circle-outline",
      iconClassName: "text-[#dc2626] dark:text-[#f87171] [.dark_&]:text-[#f87171]",
    };
  }

  // Launched: blue rocket-outline
  if (normalized === "launched") {
    return {
      label: "Launched",
      icon: "solar:rocket-outline",
      iconClassName: "text-[#2563eb] dark:text-[#60a5fa] [.dark_&]:text-[#60a5fa]",
    };
  }

  // Completed: teal flag-2-outline
  if (normalized === "completed" || normalized === "complete") {
    return {
      label: "Completed",
      icon: "solar:flag-2-outline",
      iconClassName: "text-[#0d9488] dark:text-[#2dd4bf] [.dark_&]:text-[#2dd4bf]",
    };
  }

  // Pending / Review / Submitted: amber clock-circle-outline
  if (
    ["pending", "review", "submitted", "awaiting review", "awaiting_review", "inactive"].includes(
      normalized
    )
  ) {
    return {
      label: normalized === "inactive" ? "Pending" : prettyLabel,
      icon: "solar:clock-circle-outline",
      iconClassName: "text-[#d97706] dark:text-[#fbbf24] [.dark_&]:text-[#fbbf24]",
    };
  }

  // Paused: amber pause-circle-outline
  if (normalized === "paused" || normalized === "pause") {
    return {
      label: "Paused",
      icon: "solar:pause-circle-outline",
      iconClassName: "text-[#d97706] dark:text-[#fbbf24] [.dark_&]:text-[#fbbf24]",
    };
  }

  // Draft: slate grey document-text-outline
  if (normalized === "draft") {
    return {
      label: "Draft",
      icon: "solar:document-text-outline",
      iconClassName: "text-[#64748b] dark:text-[#94a3b8] [.dark_&]:text-[#94a3b8]",
    };
  }

  // Hidden: slate grey eye-closed-outline
  if (normalized === "hidden") {
    return {
      label: "Hidden",
      icon: "solar:eye-closed-outline",
      iconClassName: "text-[#64748b] dark:text-[#94a3b8] [.dark_&]:text-[#94a3b8]",
    };
  }

  // Declined / Denied / Rejected: red forbidden-circle-outline
  if (["declined", "denied", "rejected"].includes(normalized)) {
    return {
      label: "Declined",
      icon: "solar:forbidden-circle-outline",
      iconClassName: "text-[#dc2626] dark:text-[#f87171] [.dark_&]:text-[#f87171]",
    };
  }

  // Cancelled: red close-square-outline
  if (["cancelled", "canceled"].includes(normalized)) {
    return {
      label: "Cancelled",
      icon: "solar:close-square-outline",
      iconClassName: "text-[#dc2626] dark:text-[#f87171] [.dark_&]:text-[#f87171]",
    };
  }

  // Trashed: rose red trash-bin-trash-outline
  if (["trash", "trashed"].includes(normalized)) {
    return {
      label: "Trashed",
      icon: "solar:trash-bin-trash-outline",
      iconClassName: "text-[#e11d48] dark:text-[#fb7185] [.dark_&]:text-[#fb7185]",
    };
  }

  return {
    label: prettyLabel,
    icon: "solar:info-circle-outline",
    iconClassName: "text-[#64748b] dark:text-[#94a3b8] [.dark_&]:text-[#94a3b8]",
  };
}

/* -------------------------------------------------------------------------- */
/*                      Donation Status Badge Styling                         */
/* -------------------------------------------------------------------------- */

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

function effectiveDonationStatus(d: any): string {
  const primary = String(d?.status ?? d?.donation_status ?? "")
    .trim()
    .toLowerCase();
  if (primary === "trash" || primary === "trashed") return "trashed";
  if (primary) return primary;
  return String(d?.payment_status ?? "").trim().toLowerCase();
}

function getDonationStatusBadge(rawStatus: unknown): {
  label: string;
  className: string;
} {
  const normalized = String(rawStatus ?? "")
    .trim()
    .toLowerCase();

  if (!normalized) {
    return {
      label: "Unknown",
      className:
        "bg-[#f3f4f6] text-[#1f2937] [.dark_&]:bg-white/10 [.dark_&]:text-[#e5e7eb]",
    };
  }

  const prettyLabel = normalized
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  // Completed: light green bg + dark green text
  if (COMPLETED_STATUS_SET.has(normalized)) {
    return {
      label: prettyLabel === "Paid" ? "Paid" : "Completed",
      className:
        "bg-[#dcfce7] text-[#166534] [.dark_&]:bg-[#22c55e]/20 [.dark_&]:text-[#86efac]",
    };
  }

  // Pending: light grey bg + dark text
  if (["pending", "unpaid", "awaiting"].includes(normalized)) {
    return {
      label: prettyLabel,
      className:
        "bg-[#f3f4f6] text-[#1f2937] [.dark_&]:bg-white/10 [.dark_&]:text-[#e5e7eb]",
    };
  }

  // Cancelled: light red bg + dark red text
  if (["cancelled", "canceled"].includes(normalized)) {
    return {
      label: "Cancelled",
      className:
        "bg-[#fee2e2] text-[#991b1b] [.dark_&]:bg-[#ef4444]/20 [.dark_&]:text-[#fca5a5]",
    };
  }

  // Failed: light orange/amber bg + dark orange text
  if (["failed", "expired"].includes(normalized)) {
    return {
      label: prettyLabel,
      className:
        "bg-[#ffedd5] text-[#9a3412] [.dark_&]:bg-[#f97316]/20 [.dark_&]:text-[#fdba74]",
    };
  }

  // Trashed: light grey border + dark text (transparent bg)
  if (["trash", "trashed"].includes(normalized)) {
    return {
      label: "Trashed",
      className:
        "border border-[#d1d5db] bg-transparent text-[#1f2937] [.dark_&]:border-[#4b5563] [.dark_&]:text-[#e5e7eb]",
    };
  }

  // Declined / Rejected: light rose bg + dark rose text
  if (["declined", "rejected", "denied"].includes(normalized)) {
    return {
      label: prettyLabel,
      className:
        "bg-[#ffe4e6] text-[#9f1239] [.dark_&]:bg-[#f43f5e]/20 [.dark_&]:text-[#fda4af]",
    };
  }

  // Refunded: light purple bg + dark purple text
  if (["refunded", "reversed", "chargeback"].includes(normalized)) {
    return {
      label: prettyLabel,
      className:
        "bg-[#f3e8ff] text-[#6b21a8] [.dark_&]:bg-[#a855f7]/20 [.dark_&]:text-[#d8b4fe]",
    };
  }

  // Processing / Review: light blue bg + dark blue text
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
/*                            Timeline Visuals                                */
/* -------------------------------------------------------------------------- */

function parseActivityDate(raw?: string | null): Date | null {
  if (!raw) return null;
  const normalized = raw.includes(" ") ? raw.replace(" ", "T") : raw;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatRelativeTime(date: Date | null): string {
  if (!date) return "—";
  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const absSeconds = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  if (absSeconds < 60) return "Just now";
  const mins = Math.round(diffSeconds / 60);
  if (Math.abs(mins) < 60) return rtf.format(mins, "minute");
  const hours = Math.round(diffSeconds / 3600);
  if (Math.abs(hours) < 24) return rtf.format(hours, "hour");
  const days = Math.round(diffSeconds / 86400);
  if (Math.abs(days) < 7) return rtf.format(days, "day");
  const weeks = Math.round(diffSeconds / (86400 * 7));
  if (Math.abs(weeks) < 5) return rtf.format(weeks, "week");
  const months = Math.round(diffSeconds / (86400 * 30.44));
  if (Math.abs(months) < 12) return rtf.format(months, "month");
  const years = Math.round(diffSeconds / (86400 * 365.25));
  return rtf.format(years, "year");
}

function formatReadableDate(raw?: string | null): string {
  if (!raw) return "";
  const d = parseActivityDate(raw);
  if (!d) return String(raw);
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatCentsUsd(rawCents: any): string | null {
  const num = Number(rawCents);
  if (!Number.isFinite(num) || num <= 0) return null;
  return formatUsd(num / 100);
}

function buildActivityVisual(
  activity: any,
  kind: "donor" | "fundraiser",
  campaignTitleMap: Map<number, string>
): ActivityVisual {
  const type = String(activity?.type ?? "").trim().toLowerCase();
  const payload =
    typeof activity?.data === "string"
      ? (() => {
          try {
            return JSON.parse(activity.data);
          } catch {
            return null;
          }
        })()
      : activity?.data ?? {};

  const cid = Number(activity?.campaign_id ?? 0);
  const fallbackCampLabel = cid > 0 ? "Campaign #" + String(cid) : "a campaign";
  const campaignTitle =
    activity?.campaign_title ||
    payload?.campaign_title ||
    (cid > 0 ? campaignTitleMap.get(cid) : null) ||
    fallbackCampLabel;

  const quotedCampaign = (
    <span className="font-semibold text-foreground">“{campaignTitle}”</span>
  );

  const formattedAmount = formatCentsUsd(
    payload?.donation_amount ?? payload?.amount
  );

  const deadlineText = formatReadableDate(
    payload?.new_end_date ?? payload?.end_date ?? payload?.deadline
  );

  switch (type) {
    case ACTIVITY_TYPES.CAMPAIGN_APPROVED_AND_PUBLISHED:
      return {
        icon: "solar:verified-check-bold-duotone",
        tone: "success",
        badgeLabel: "Published",
        message: (
          <>
            Campaign {quotedCampaign} was{" "}
            <span className={TONE_STYLES.primary.highlight}>
              approved and published
            </span>
          </>
        ),
      };

    case ACTIVITY_TYPES.CAMPAIGN_SUBMITTED_FOR_REVIEW:
      return {
        icon: "solar:document-add-bold-duotone",
        tone: "warning",
        badgeLabel: "In Review",
        message: (
          <>
            Submitted campaign {quotedCampaign}{" "}
            <span className={TONE_STYLES.warning.highlight}>for review</span>
          </>
        ),
      };

    case ACTIVITY_TYPES.CAMPAIGN_RE_SUBMITTED_FOR_REVIEW:
      return {
        icon: "solar:refresh-circle-bold-duotone",
        tone: "warning",
        badgeLabel: "Resubmitted",
        message: (
          <>
            Resubmitted campaign {quotedCampaign}{" "}
            <span className={TONE_STYLES.warning.highlight}>for review</span>
          </>
        ),
      };

    case ACTIVITY_TYPES.CAMPAIGN_DECLINED:
      return {
        icon: "solar:close-circle-bold-duotone",
        tone: "error",
        badgeLabel: "Declined",
        message: (
          <>
            Campaign {quotedCampaign} was{" "}
            <span className={TONE_STYLES.error.highlight}>declined</span>
          </>
        ),
      };

    case ACTIVITY_TYPES.CAMPAIGN_SET_DEADLINE:
      return {
        icon: "solar:calendar-mark-bold-duotone",
        tone: "primary",
        badgeLabel: "Deadline Set",
        message: (
          <>
            Set deadline for {quotedCampaign}
            {deadlineText ? (
              <>
                {" "}
                to{" "}
                <span className={TONE_STYLES.primary.highlight}>
                  {deadlineText}
                </span>
              </>
            ) : null}
          </>
        ),
      };

    case ACTIVITY_TYPES.CAMPAIGN_EXTENDED_DEADLINE:
      return {
        icon: "solar:calendar-add-bold-duotone",
        tone: "primary",
        badgeLabel: "Extended",
        message: (
          <>
            Extended deadline for {quotedCampaign}
            {deadlineText ? (
              <>
                {" "}
                to{" "}
                <span className={TONE_STYLES.primary.highlight}>
                  {deadlineText}
                </span>
              </>
            ) : null}
          </>
        ),
      };

    case ACTIVITY_TYPES.CAMPAIGN_REMOVED_DEADLINE:
      return {
        icon: "solar:calendar-minimalistic-bold-duotone",
        tone: "neutral",
        badgeLabel: "Deadline Removed",
        message: <>Removed deadline from campaign {quotedCampaign}</>,
      };

    case ACTIVITY_TYPES.CAMPAIGN_MARKED_AS_COMPLETED:
      return {
        icon: "solar:flag-2-bold-duotone",
        tone: "success",
        badgeLabel: "Completed",
        message: (
          <>
            Campaign {quotedCampaign} was{" "}
            <span className={TONE_STYLES.success.highlight}>
              marked as completed
            </span>
          </>
        ),
      };

    case ACTIVITY_TYPES.CAMPAIGN_POST_UPDATE:
      return {
        icon: "solar:megaphone-bold-duotone",
        tone: "primary",
        badgeLabel: "Update",
        message: <>Posted a new update on {quotedCampaign}</>,
      };

    case ACTIVITY_TYPES.CAMPAIGN_GOAL_REACHED:
      return {
        icon: "solar:cup-star-bold-duotone",
        tone: "success",
        badgeLabel: "Goal Reached",
        message: (
          <>
            Campaign {quotedCampaign}{" "}
            <span className={TONE_STYLES.success.highlight}>
              reached its fundraising goal!
            </span>
          </>
        ),
      };

    case ACTIVITY_TYPES.CAMPAIGN_COMMENT:
      return {
        icon: "solar:chat-round-dots-bold-duotone",
        tone: "primary",
        badgeLabel: "Comment",
        message: <>New comment posted on {quotedCampaign}</>,
      };

    case ACTIVITY_TYPES.DONATION_CREATION:
      return {
        icon: "solar:hand-heart-bold-duotone",
        tone: "success",
        badgeLabel: kind === "donor" ? "Donated" : "New Donation",
        message:
          kind === "donor" ? (
            <>
              Contributed{" "}
              {formattedAmount ? (
                <span className={TONE_STYLES.success.highlight}>
                  {formattedAmount}
                </span>
              ) : (
                "a donation"
              )}{" "}
              to {quotedCampaign}
            </>
          ) : (
            <>
              Received a{" "}
              {formattedAmount ? (
                <span className={TONE_STYLES.success.highlight}>
                  {formattedAmount}
                </span>
              ) : (
                "new"
              )}{" "}
              donation for {quotedCampaign}
            </>
          ),
      };

    case ACTIVITY_TYPES.DONATION_COMPLETED:
      return {
        icon: "solar:wallet-money-bold-duotone",
        tone: "success",
        badgeLabel: "Completed",
        message:
          kind === "donor" ? (
            <>
              Donation
              {formattedAmount ? (
                <>
                  {" "}
                  of{" "}
                  <span className={TONE_STYLES.success.highlight}>
                    {formattedAmount}
                  </span>
                </>
              ) : null}{" "}
              to {quotedCampaign} was completed
            </>
          ) : (
            <>
              Donation
              {formattedAmount ? (
                <>
                  {" "}
                  of{" "}
                  <span className={TONE_STYLES.success.highlight}>
                    {formattedAmount}
                  </span>
                </>
              ) : null}{" "}
              for {quotedCampaign} was completed
            </>
          ),
      };

    case ACTIVITY_TYPES.DONATION_CANCELLED:
      return {
        icon: "solar:close-square-bold-duotone",
        tone: "warning",
        badgeLabel: "Cancelled",
        message: (
          <>
            Donation
            {formattedAmount ? " of " + formattedAmount : ""} for{" "}
            {quotedCampaign} was{" "}
            <span className={TONE_STYLES.warning.highlight}>cancelled</span>
          </>
        ),
      };

    case ACTIVITY_TYPES.DONATION_FAILED:
      return {
        icon: "solar:danger-triangle-bold-duotone",
        tone: "error",
        badgeLabel: "Failed",
        message: (
          <>
            Donation
            {formattedAmount ? " of " + formattedAmount : ""} for{" "}
            {quotedCampaign}{" "}
            <span className={TONE_STYLES.error.highlight}>failed</span>
          </>
        ),
      };

    case ACTIVITY_TYPES.TIMELINE:
    default: {
      const readableType = type
        ? type.replace(/-/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())
        : "Activity";
      return {
        icon: "solar:history-bold-duotone",
        tone: "neutral",
        badgeLabel: "Timeline",
        message: (
          <>
            {readableType} on {quotedCampaign}
          </>
        ),
      };
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                               Data Helpers                                 */
/* -------------------------------------------------------------------------- */

function parsedDonorObject(d: any): any {
  const raw = d?.donor ?? d?.user;
  if (!raw) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return null;
      }
    }
    return null;
  }
  return typeof raw === "object" ? raw : null;
}

function isAnonymousDonation(d: any): boolean {
  const v = d?.is_anonymous ?? d?.anonymous;
  return (
    v === true ||
    v === 1 ||
    v === "1" ||
    String(v ?? "").trim().toLowerCase() === "true"
  );
}

function donorId(d: any): number {
  const parsed = parsedDonorObject(d);
  return Number(
    parsed?.id ??
      parsed?.ID ??
      parsed?.user_id ??
      d?.donor_id ??
      d?.user_id ??
      0
  );
}

function donorEmail(d: any): string {
  const parsed = parsedDonorObject(d);
  return String(
    parsed?.email ??
      parsed?.user_email ??
      d?.donor_email ??
      d?.email ??
      d?.user_email ??
      ""
  )
    .trim()
    .toLowerCase();
}

function personEmail(d: any): string {
  return String(d?.email ?? d?.user_email ?? "")
    .trim()
    .toLowerCase();
}

function campaignFundraiserId(c: any): number {
  return Number(
    c?.fundraiser?.id ??
      c?.fundraiser_id ??
      c?.author?.id ??
      c?.author_id ??
      c?.user_id ??
      c?.created_by ??
      c?.owner_id ??
      0
  );
}

function completed(d: any): boolean {
  const s = String(d?.status ?? d?.donation_status ?? "")
    .trim()
    .toLowerCase();
  const pay = String(d?.payment_status ?? "")
    .trim()
    .toLowerCase();

  if (s === "trash" || s === "trashed") return false;
  if (pay && NON_COMPLETED_PAYMENT_SET.has(pay)) return false;
  if (s) return COMPLETED_STATUS_SET.has(s);
  return COMPLETED_STATUS_SET.has(pay);
}

function activityTypeForDonation(d: any): string {
  const st = effectiveDonationStatus(d);
  if (completed(d)) return ACTIVITY_TYPES.DONATION_COMPLETED;
  if (st === "cancelled" || st === "canceled") {
    return ACTIVITY_TYPES.DONATION_CANCELLED;
  }
  if (["failed", "declined", "rejected", "denied", "expired"].includes(st)) {
    return ACTIVITY_TYPES.DONATION_FAILED;
  }
  return ACTIVITY_TYPES.DONATION_CREATION;
}

function matchesDonorIdOrEmail(
  d: any,
  targetDonorId: number,
  targetEmail: string
): boolean {
  const rowDonorId = donorId(d);
  const rowEmail = donorEmail(d);

  if (targetDonorId > 0 && rowDonorId === targetDonorId) return true;
  if (targetEmail && rowEmail && rowEmail === targetEmail) return true;
  return false;
}

function donationAmount(d: any): number {
  const n = Number(d?.amount ?? d?.donation_amount ?? d?.total ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function donationDate(d: any): Date | null {
  const raw = d?.created_at ?? d?.date_created ?? d?.date;
  if (!raw) return null;
  const str = String(raw).trim();
  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const date = new Date(normalized);
  return !Number.isNaN(date.getTime()) ? date : null;
}

async function fetchAllPages(
  baseEndpoint: string,
  perPage = 200
): Promise<any[]> {
  const allRows: any[] = [];
  let currentPage = 1;
  let hasMore = true;

  while (hasMore) {
    const sep = baseEndpoint.includes("?") ? "&" : "?";
    const endpoint =
      baseEndpoint +
      sep +
      "page=" +
      String(currentPage) +
      "&per_page=" +
      String(perPage);
    const res: any = await adminApi(endpoint);
    const pageRows = rowsFrom(res);
    allRows.push(...pageRows);

    const meta = res?.pagination ?? res?.paginated ?? res;
    const total = Number(meta?.total ?? res?.total ?? res?.overall ?? 0);
    const totalPages = Number(meta?.total_pages ?? meta?.last_page ?? 0);

    if (pageRows.length === 0) {
      hasMore = false;
    } else if (typeof res?.has_more === "boolean") {
      hasMore = res.has_more;
    } else if (totalPages > 0) {
      hasMore = currentPage < totalPages;
    } else if (total > 0) {
      hasMore = allRows.length < total;
    } else {
      hasMore = pageRows.length === perPage;
    }

    currentPage += 1;
    if (currentPage > 100) break;
  }

  return allRows;
}

/* -------------------------------------------------------------------------- */
/*                                Component                                   */
/* -------------------------------------------------------------------------- */

export default function PersonDetail({
  kind,
}: {
  kind: "donor" | "fundraiser";
}) {
  const { id } = useParams<{ id: string }>();
  const targetId = Number(id);

  const [p, setP] = useState<any>({});
  const [metaStats, setMetaStats] = useState<Record<string, string> | null>(
    null
  );
  const [don, setDon] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [trashedCampaigns, setTrashedCampaigns] = useState<any[]>([]);
  const [activities, setActivities] = useState<any[]>([]);
  const [showAllActivities, setShowAllActivities] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionNotice, setActionNotice] = useState("");
  const [sendingVerify, setSendingVerify] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [profile, setProfile] = useState({
    first_name: "",
    last_name: "",
    email: "",
    username: "",
    phone: "",
  });

  const [viewerRole, setViewerRole] = useState("");

  useEffect(() => {
    setViewerRole(dashboardRole(savedDashboardUser()));
  }, []);

  const isAdminViewer = viewerRole === "admin";
  const isFundraiserViewer = viewerRole === "fundraiser";

  const [tab, setTab] = useState<"overview" | "campaigns" | "donations">(
    "overview"
  );
  const [page, setPage] = useState(1);

  useEffect(() => {
    setMetaStats(null);
    setVerifyFeedback(null);
    let active = true;

    (async () => {
      setLoading(true);
      setError("");
      setCampaigns([]);
      setTrashedCampaigns([]);
      setDon([]);
      setActivities([]);
      setShowAllActivities(false);
      setMetaStats(null);

      try {
        const role = dashboardRole(savedDashboardUser());

        if (kind === "donor" && role === "fundraiser") {
          const token = localStorage.getItem("access_token") || "";
          const headers = { Authorization: "Bearer " + token };
          const [dr, rr] = await Promise.all([
            fetch("/api/dashboard/fundraiser-donors", {
              headers,
              cache: "no-store",
            }),
            fetch("/api/dashboard/fundraiser-donations", {
              headers,
              cache: "no-store",
            }),
          ]);
          const dj: any = await dr.json();
          const rj: any = await rr.json().catch(() => ({ data: [] }));
          if (!dr.ok) {
            throw new Error(dj?.message || "Unable to load donor.");
          }

          const donors = Array.isArray(dj?.data) ? dj.data : [];
          const person = donors.find(
            (x: any) =>
              Number(x?.id ?? x?.user_id ?? x?.donor_id) === targetId
          );
          if (!person) {
            throw new Error(
              "This donor was not found among donors to your campaigns."
            );
          }
          if (!active) return;
          setP(person);

          if (Array.isArray(dj?.campaigns)) {
            setCampaigns(dj.campaigns);
          }

          const all = Array.isArray(rj?.data) ? rj.data : [];
          const selectedId = Number(
            person?.id ?? person?.user_id ?? person?.donor_id ?? targetId
          );
          const selectedEmail = personEmail(person);

          const seenIds = new Set<number>();
          const matchedDonations = all.filter((x: any) => {
            if (isAnonymousDonation(x)) return false;
            const did = Number(x?.id ?? x?.donation_id ?? 0);
            if (did > 0 && seenIds.has(did)) return false;
            if (did > 0) seenIds.add(did);
            return matchesDonorIdOrEmail(x, selectedId, selectedEmail);
          });
          setDon(matchedDonations);

          // Fundraiser Donor Activities: ONLY completed donations
          const matchedCompleted = matchedDonations.filter(completed);
          if (matchedCompleted.length > 0) {
            setActivities(
              matchedCompleted.map((d: any) => ({
                id: d.id ?? d.donation_id,
                type: ACTIVITY_TYPES.DONATION_COMPLETED,
                campaign_id: d.campaign?.id ?? d.campaign_id,
                campaign_title: d.campaign?.title ?? d.campaign_title,
                donation_id: d.id ?? d.donation_id,
                data: { donation_amount: Math.round(donationAmount(d) * 100) },
                user_id: selectedId,
                created_at: d.created_at ?? d.date_created ?? d.date,
              }))
            );
          } else if (
            Number(person?.donations_count ?? 0) > 0 &&
            person?.latest_donation
          ) {
            setActivities([
              {
                id: "latest-" + String(selectedId),
                type: ACTIVITY_TYPES.DONATION_COMPLETED,
                campaign_id: 0,
                campaign_title: "your campaign",
                donation_id: null,
                data: {
                  donation_amount: Math.round(
                    Number(person.latest_donation.amount ?? 0) * 100
                  ),
                },
                user_id: selectedId,
                created_at: person.latest_donation.date,
              },
            ]);
          } else {
            setActivities([]);
          }
        } else if (kind === "donor") {
          const donorAllQuery = new URLSearchParams({
            user_id: String(targetId),
            status: "all",
            orderby: "id",
            order: "desc",
            include_summary: "0",
          });

          const donorTrashQuery = new URLSearchParams({
            user_id: String(targetId),
            status: "trash",
            orderby: "id",
            order: "desc",
            include_summary: "0",
          });

          const actQuery = new URLSearchParams({
            page: "1",
            per_page: "100",
            user_id: String(targetId),
          });

          const [
            overviewRaw,
            donorActiveRows,
            donorTrashRows,
            donorActivityRowsRaw,
          ] = await Promise.all([
            adminApi("donor/" + String(targetId) + "/overview"),
            fetchAllPages(
              "donations/paginated?" + donorAllQuery.toString(),
              200
            ).catch(() => [] as any[]),
            fetchAllPages(
              "donations/paginated?" + donorTrashQuery.toString(),
              100
            ).catch(() => [] as any[]),
            adminApi("activities/paginated?" + actQuery.toString())
              .then(rowsFrom)
              .catch(() => [] as any[]),
          ]);

          if (!active) return;

          const overviewData = dataFrom(overviewRaw);
          const resolvedPerson = overviewData?.donor || overviewData;
          setP(resolvedPerson);

          const hasD1Meta = Boolean(
            overviewData?.meta &&
              typeof overviewData.meta === "object" &&
              Object.keys(overviewData.meta).length > 0
          );
          if (hasD1Meta) {
            setMetaStats(overviewData.meta);
          }

          const uObj =
            resolvedPerson?.user ??
            resolvedPerson?.donor ??
            resolvedPerson?.profile ??
            resolvedPerson;
          const resolvedEmail = personEmail(uObj);

          const combinedDonorRows = [...donorActiveRows, ...donorTrashRows];

          // WordPress Fallback for Guest Donations
          if (resolvedEmail && !hasD1Meta) {
            const guestSearchQuery = new URLSearchParams({
              search: resolvedEmail,
              status: "all",
              orderby: "id",
              order: "desc",
              include_summary: "0",
            });
            const guestRows = await fetchAllPages(
              "donations/paginated?" + guestSearchQuery.toString(),
              200
            ).catch(() => [] as any[]);
            if (!active) return;
            combinedDonorRows.push(...guestRows);
          }

          const seenDonorDonations = new Set<number>();
          const validDonorDonations = combinedDonorRows.filter((d: any) => {
            const did = Number(d?.id ?? d?.donation_id ?? 0);
            if (did && seenDonorDonations.has(did)) return false;
            if (did) seenDonorDonations.add(did);

            return matchesDonorIdOrEmail(d, targetId, resolvedEmail);
          });

          setDon(validDonorDonations);

          const validDonationIds = new Set<number>(
            validDonorDonations
              .map((d: any) => Number(d?.id ?? d?.donation_id ?? 0))
              .filter((n: number) => n > 0)
          );

          const donorDonationTypes = new Set<string>([
            ACTIVITY_TYPES.DONATION_CREATION,
            ACTIVITY_TYPES.DONATION_COMPLETED,
            ACTIVITY_TYPES.DONATION_CANCELLED,
            ACTIVITY_TYPES.DONATION_FAILED,
          ]);

          const filteredDonorActivities = donorActivityRowsRaw.filter(
            (a: any) => {
              const t = String(a?.type ?? "").trim().toLowerCase();
              if (!donorDonationTypes.has(t)) return false;
              const aUserId = Number(a?.user_id ?? 0);
              const aDonId = Number(a?.donation_id ?? 0);
              return (
                (targetId > 0 && aUserId === targetId) ||
                (aDonId > 0 && validDonationIds.has(aDonId))
              );
            }
          );

          const nonTrashedDonations = validDonorDonations.filter((d: any) => {
            const st = effectiveDonationStatus(d);
            return st !== "trash" && st !== "trashed";
          });

          if (
            filteredDonorActivities.length === 0 &&
            nonTrashedDonations.length > 0
          ) {
            setActivities(
              nonTrashedDonations.map((d: any) => ({
                id: d.id ?? d.donation_id,
                type: activityTypeForDonation(d),
                campaign_id: d.campaign?.id ?? d.campaign_id,
                campaign_title: d.campaign?.title ?? d.campaign_title,
                donation_id: d.id ?? d.donation_id,
                data: {
                  donation_amount: Math.round(donationAmount(d) * 100),
                },
                user_id: targetId,
                created_at: d.created_at ?? d.date_created ?? d.date,
              }))
            );
          } else {
            setActivities(filteredDonorActivities);
          }
        } else {
          // Admin Fundraiser Detail: fetch overview, active + trashed campaigns, donations, and activities
          const [
            overviewRaw,
            campaignRows,
            trashCampaignRows,
            rawActiveDonationsInit,
            rawTrashDonationsInit,
            fundraiserActivitiesRaw,
          ] = await Promise.all([
            adminApi("fundraiser/" + String(targetId) + "/overview"),
            fetchAllPages(
              "campaigns?status=all&fundraiser_id=" + String(targetId),
              200
            ).catch(() => [] as any[]),
            fetchAllPages(
              "campaigns?status=trash&fundraiser_id=" + String(targetId),
              100
            ).catch(() => [] as any[]),
            fetchAllPages(
              "donations/paginated?status=all&fundraiser_id=" +
                String(targetId) +
                "&orderby=id&order=desc&include_summary=0",
              500
            ).catch(() => [] as any[]),
            fetchAllPages(
              "donations/paginated?status=trash&fundraiser_id=" +
                String(targetId) +
                "&orderby=id&order=desc&include_summary=0",
              200
            ).catch(() => [] as any[]),
            fetchAllPages(
              "activities/paginated?fundraiser_id=" + String(targetId),
              100
            ).catch(() => [] as any[]),
          ]);

          if (!active) return;

          const overviewData = dataFrom(overviewRaw);
          const resolvedPerson = overviewData?.fundraiser || overviewData;
          setP(resolvedPerson);

          const hasD1Meta = Boolean(
            overviewData?.meta &&
              typeof overviewData.meta === "object" &&
              Object.keys(overviewData.meta).length > 0
          );
          if (hasD1Meta) {
            setMetaStats(overviewData.meta);
          }

          const seenCampIds = new Set<number>();
          const owned: any[] = [];
          const ownedTrashed: any[] = [];

          for (const c of [...campaignRows, ...trashCampaignRows]) {
            if (campaignFundraiserId(c) !== targetId) continue;
            const cid = Number(c?.id ?? 0);
            if (cid > 0 && seenCampIds.has(cid)) continue;
            if (cid > 0) seenCampIds.add(cid);

            const st = String(c?.status ?? "").trim().toLowerCase();
            if (st === "trash" || st === "trashed") {
              ownedTrashed.push(c);
            } else {
              owned.push(c);
            }
          }

          setCampaigns(owned);
          setTrashedCampaigns(ownedTrashed);

          const allOwnedIds = [...owned, ...ownedTrashed]
            .map((c: any) => Number(c?.id ?? 0))
            .filter((cid: number) => cid > 0);

          if (allOwnedIds.length === 0) {
            setDon([]);
            setActivities([]);
          } else {
            const campaignIdSet = new Set<number>(allOwnedIds);

            const isWpFallback =
              !hasD1Meta ||
              rawActiveDonationsInit.some((d: any) => {
                const cid = Number(d?.campaign?.id ?? d?.campaign_id ?? 0);
                return cid > 0 && !campaignIdSet.has(cid);
              }) ||
              fundraiserActivitiesRaw.some((a: any) => {
                const cid = Number(a?.campaign_id ?? 0);
                return cid > 0 && !campaignIdSet.has(cid);
              });

            let rawDonations = [
              ...rawActiveDonationsInit,
              ...rawTrashDonationsInit,
            ];
            let rawActivities = fundraiserActivitiesRaw;

            if (isWpFallback) {
              const idsParam = allOwnedIds.join(",");
              const [batches, wpActivities] = await Promise.all([
                Promise.all(
                  allOwnedIds.map((cid: number) =>
                    fetchAllPages(
                      "donations/paginated?status=all&campaign_id=" +
                        String(cid) +
                        "&orderby=id&order=desc&include_summary=0",
                      100
                    ).catch(() => [] as any[])
                  )
                ),
                fetchAllPages(
                  "activities/paginated?campaign_ids=" + idsParam,
                  100
                ).catch(() => [] as any[]),
              ]);
              if (!active) return;
              rawDonations = batches.flat();
              rawActivities = wpActivities;
            }

            setActivities(
              rawActivities.filter((a: any) =>
                campaignIdSet.has(Number(a?.campaign_id ?? 0))
              )
            );

            const seen = new Set<number>();
            const ownedDonations = rawDonations.filter((d: any) => {
              const donationId = Number(d?.id ?? d?.donation_id ?? 0);
              if (donationId && seen.has(donationId)) return false;
              if (donationId) seen.add(donationId);

              const dCampaignId = Number(
                d?.campaign?.id ?? d?.campaign_id ?? 0
              );
              return campaignIdSet.has(dCampaignId);
            });

            setDon(ownedDonations);
          }
        }
      } catch (e) {
        if (active) {
          setError(
            e instanceof Error ? e.message : "Unable to load details."
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [targetId, kind]);

  const tableCampaigns = useMemo(
    () => [...campaigns, ...trashedCampaigns],
    [campaigns, trashedCampaigns]
  );

  const campaignTitleMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const c of tableCampaigns) {
      const cid = Number(c?.id ?? 0);
      if (cid > 0 && c?.title) {
        map.set(cid, String(c.title));
      }
    }
    for (const d of don) {
      const cid = Number(d?.campaign?.id ?? d?.campaign_id ?? 0);
      const title = d?.campaign?.title ?? d?.campaign_title;
      if (cid > 0 && title && !map.has(cid)) {
        map.set(cid, String(title));
      }
    }
    return map;
  }, [tableCampaigns, don]);

  // Strictly completed donations drive all Summary Cards
  const completedDonations = useMemo(() => don.filter(completed), [don]);

  // Donations tab displays all matched donations with styled status pills
  const sorted = useMemo(
    () =>
      [...don].sort(
        (a, b) =>
          (donationDate(b)?.getTime() || 0) -
            (donationDate(a)?.getTime() || 0) ||
          Number(b?.id ?? b?.donation_id ?? 0) -
            Number(a?.id ?? a?.donation_id ?? 0)
      ),
    [don]
  );

  const timelineItems = useMemo(() => {
    return [...activities].sort((a, b) => {
      const timeB = parseActivityDate(b?.created_at)?.getTime() ?? 0;
      const timeA = parseActivityDate(a?.created_at)?.getTime() ?? 0;
      return timeB - timeA || Number(b?.id ?? 0) - Number(a?.id ?? 0);
    });
  }, [activities]);

  const visibleActivities = showAllActivities
    ? timelineItems
    : timelineItems.slice(0, 8);

  const pages = Math.max(1, Math.ceil(sorted.length / 10));
  const pageRows = sorted.slice((page - 1) * 10, page * 10);

  if (loading) return <CardBox>Loading…</CardBox>;
  if (error) {
    return (
      <CardBox>
        <div className="rounded-md bg-lighterror px-4 py-3 text-error">
          {error}
        </div>
      </CardBox>
    );
  }

  const u = p?.user ?? p?.donor ?? p?.fundraiser ?? p?.profile ?? p;
  const resolvedUserEmail = String(u?.email ?? u?.user_email ?? "").trim();

  const rawVerifiedVal =
    u?.is_verified ??
    u?.verified ??
    u?.email_verified ??
    u?.is_email_verified ??
    u?.growfund_email_verified ??
    u?.verification_status;

  const isPersonVerified = [true, 1, "1", "true", "verified", "yes"].includes(
    typeof rawVerifiedVal === "string"
      ? rawVerifiedVal.trim().toLowerCase()
      : rawVerifiedVal
  );

  async function sendVerificationEmail() {
    if (!resolvedUserEmail || !resolvedUserEmail.includes("@")) {
      setVerifyFeedback({
        type: "error",
        text: "Fundraiser does not have a valid email address.",
      });
      return;
    }

    setSendingVerify(true);
    setVerifyFeedback(null);

    try {
      const response = await fetch("/api/auth/send-verification-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resolvedUserEmail }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || !data.success) {
        setVerifyFeedback({
          type: "error",
          text:
            data.message ||
            "Unable to schedule verification email. Please try again.",
        });
        return;
      }

      setVerifyFeedback({
        type: "success",
        text:
          data.message ||
          "Verification email has been scheduled for this fundraiser.",
      });
    } catch {
      setVerifyFeedback({
        type: "error",
        text: "Verification email service is temporarily unavailable.",
      });
    } finally {
      setSendingVerify(false);
    }
  }
  const fallbackEntityLabel =
    (kind === "fundraiser" ? "Fundraiser" : "Donor") + " #" + String(id);
  const name =
    [u?.first_name, u?.last_name].filter(Boolean).join(" ") ||
    u?.display_name ||
    u?.name ||
    fallbackEntityLabel;

  const scopedTotal = completedDonations.reduce(
    (s, d) => s + donationAmount(d),
    0
  );
  const uniqueCompletedCampaigns = new Set(
    completedDonations
      .map((d) => d?.campaign?.id ?? d?.campaign_id)
      .filter(Boolean)
  ).size;

  let total = 0;
  let count = 0;
  let avg = 0;
  let camps = 0;

  if (kind === "donor" && isFundraiserViewer) {
    const listCompletedCount = Number(p?.donations_count ?? 0);
    const listCompletedTotal = Number(p?.total_given ?? 0);

    if (
      completedDonations.length >= listCompletedCount &&
      completedDonations.length > 0
    ) {
      total = scopedTotal;
      count = completedDonations.length;
    } else {
      total = listCompletedCount > 0 ? listCompletedTotal : scopedTotal;
      count =
        listCompletedCount > 0
          ? listCompletedCount
          : completedDonations.length;
    }

    avg = count > 0 ? total / count : 0;
    camps =
      uniqueCompletedCampaigns > 0
        ? uniqueCompletedCampaigns
        : count > 0
          ? 1
          : 0;
  } else if (kind === "fundraiser") {
    const useMetaFallback = don.length === 0 && metaStats !== null;
    total =
      useMetaFallback && metaStats?.total_raised !== undefined
        ? Number(metaStats.total_raised)
        : scopedTotal;
    count =
      useMetaFallback && metaStats?.donations_received !== undefined
        ? Number(metaStats.donations_received)
        : completedDonations.length;
    avg =
      useMetaFallback && metaStats?.average_donation !== undefined
        ? Number(metaStats.average_donation)
        : count > 0
          ? total / count
          : 0;
    camps =
      campaigns.length === 0 && metaStats?.total_campaigns !== undefined
        ? Number(metaStats.total_campaigns)
        : campaigns.length;
  } else {
    const useMetaFallback = don.length === 0 && metaStats !== null;
    total =
      useMetaFallback && metaStats?.total_donated !== undefined
        ? Number(metaStats.total_donated)
        : don.length > 0
          ? scopedTotal
          : Number(p?.total_given ?? p?.total_contributions ?? 0);
    count =
      useMetaFallback && metaStats?.total_donations !== undefined
        ? Number(metaStats.total_donations)
        : completedDonations.length;
    avg =
      useMetaFallback && metaStats?.average_donation !== undefined
        ? Number(metaStats.average_donation)
        : count > 0
          ? total / count
          : 0;
    camps =
      useMetaFallback && metaStats?.donated_campaigns !== undefined
        ? Number(metaStats.donated_campaigns)
        : uniqueCompletedCampaigns;
  }

  function openEditProfile() {
    const personObj = p?.user ?? p?.donor ?? p?.profile ?? p;

    setProfile({
      first_name: String(personObj?.first_name ?? ""),
      last_name: String(personObj?.last_name ?? ""),
      email: String(personObj?.email ?? personObj?.user_email ?? ""),
      username: String(personObj?.username ?? personObj?.user_login ?? ""),
      phone: String(personObj?.phone ?? ""),
    });

    setEditOpen(true);
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setActionBusy(true);
    setError("");

    try {
      await adminApi("donor/" + String(id) + "/update", {
        method: "POST",
        body: JSON.stringify(profile),
      });

      setP((previous: any) => ({
        ...previous,
        ...profile,
        donor: previous?.donor
          ? { ...previous.donor, ...profile }
          : previous?.donor,
      }));

      setActionNotice("Donor profile updated successfully.");
      setEditOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setActionBusy(false);
    }
  }

  async function makeFundraiser() {
    if (!confirm("Make this donor a fundraiser?")) return;

    setActionBusy(true);
    setError("");

    try {
      await adminApi("fundraiser/make-fundraiser", {
        method: "POST",
        body: JSON.stringify({ user_id: targetId }),
      });

      setActionNotice("Donor successfully made a fundraiser.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Conversion failed.");
    } finally {
      setActionBusy(false);
    }
  }

  const tabBtnClass = (targetTab: "overview" | "campaigns" | "donations") =>
    "px-4 py-3 text-sm font-medium " +
    (tab === targetTab
      ? "border-b-2 border-primary text-primary"
      : "text-darklink");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{name}</h2>

        {kind === "donor" && isAdminViewer && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={actionBusy}
              onClick={openEditProfile}
            >
              Edit Profile
            </Button>

            <Button disabled={actionBusy} onClick={() => void makeFundraiser()}>
              Make Fundraiser
            </Button>
          </div>
        )}
      </div>

      {actionNotice && (
        <p className="text-sm text-green-600">{actionNotice}</p>
      )}

      <div className="flex gap-2 border-b border-ld">
        <button
          className={tabBtnClass("overview")}
          onClick={() => {
            setTab("overview");
            setPage(1);
          }}
        >
          Overview
        </button>

        {kind === "fundraiser" && (
          <button
            className={tabBtnClass("campaigns")}
            onClick={() => {
              setTab("campaigns");
              setPage(1);
            }}
          >
            Campaigns
          </button>
        )}

        <button
          className={tabBtnClass("donations")}
          onClick={() => {
            setTab("donations");
            setPage(1);
          }}
        >
          Donations
        </button>
      </div>

      {editOpen && kind === "donor" && isAdminViewer && (
        <div className="rounded-xl border border-ld p-5">
          <h3 className="mb-4 font-semibold">Edit Donor Profile</h3>

          <form onSubmit={saveProfile} className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["first_name", "First Name"],
                ["last_name", "Last Name"],
                ["email", "Email"],
                ["username", "Username"],
                ["phone", "Phone"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="text-sm">
                {label}
                <input
                  required={
                    key === "first_name" ||
                    key === "email" ||
                    key === "username"
                  }
                  type={key === "email" ? "email" : "text"}
                  value={profile[key]}
                  onChange={(e) =>
                    setProfile((current) => ({
                      ...current,
                      [key]: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-md border border-ld bg-transparent px-3 py-2"
                />
              </label>
            ))}

            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" disabled={actionBusy}>
                Save Changes
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditOpen(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}

      {tab === "overview" && (
        <>
          <div className="grid grid-cols-2 gap-5 xl:grid-cols-4">
            {[
              [
                kind === "fundraiser" ? "Total Raised" : "Total Donated",
                formatUsd(total),
              ],
              ["Average Donation", formatUsd(avg)],
              [
                kind === "fundraiser" ? "Total Campaigns" : "Donated Campaigns",
                camps,
              ],
              [
                kind === "fundraiser"
                  ? "Donations Received"
                  : "Total Donations",
                count,
              ],
            ].map(([a, b]) => (
              <CardBox key={String(a)}>
                <p className="text-darklink">{a}</p>
                <h3 className="mt-3 text-2xl font-semibold tabular-nums">
                  {b}
                </h3>
              </CardBox>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-[430px_1fr]">
            <CardBox>
              <div className="flex items-center gap-4">
                {u?.avatar_url ||
                u?.profile_image ||
                u?.image?.url ||
                (typeof u?.image === "string" && u.image) ||
                u?.avatar ? (
                  <img
                    src={
                      u?.avatar_url ??
                      u?.profile_image ??
                      u?.image?.url ??
                      (typeof u?.image === "string" ? u.image : undefined) ??
                      u?.avatar
                    }
                    alt={name}
                    className="h-16 w-16 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-lightprimary text-xl font-semibold text-primary">
                    {name.charAt(0).toUpperCase()}
                  </div>
                )}

                <div className="min-w-0">
                  <h3 className="truncate text-lg font-semibold">{name}</h3>

                  <p className="mt-1 text-sm text-darklink">
                    {kind === "fundraiser" ? "Fundraiser" : "Donor"} · ID #{id}
                  </p>
                </div>
              </div>

              <div className="mt-6 space-y-5">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-darklink">
                    Email
                  </p>

                  <p className="mt-1 break-all font-medium">
                    {resolvedUserEmail || "—"}
                  </p>

                  {isAdminViewer &&
                    kind === "fundraiser" &&
                    !isPersonVerified &&
                    Boolean(resolvedUserEmail) && (
                      <div className="mt-2.5 space-y-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={sendingVerify}
                          onClick={() => void sendVerificationEmail()}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold"
                        >
                          <Icon
                            icon={
                              sendingVerify
                                ? "solar:spinner-broken"
                                : "solar:letter-line-duotone"
                            }
                            className={
                              sendingVerify
                                ? "animate-spin text-base"
                                : "text-base"
                            }
                          />
                          {sendingVerify
                            ? "Sending..."
                            : "Send Verification Email"}
                        </Button>

                        {verifyFeedback && (
                          <p
                            className={
                              "text-xs font-medium " +
                              (verifyFeedback.type === "success"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400")
                            }
                          >
                            {verifyFeedback.text}
                          </p>
                        )}
                      </div>
                    )}
                </div>

                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-darklink">
                    Verification Status
                  </p>

                  <div className="mt-2">
                    {isPersonVerified ? (
                      <span className="inline-flex rounded-full bg-lightsuccess px-3 py-1 text-xs font-medium text-success">
                        Verified
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-lightwarning px-3 py-1 text-xs font-medium text-warning">
                        Not verified
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-darklink">
                    Joined Date
                  </p>

                  <p className="mt-1 font-medium">
                    {u?.joined_at ||
                    u?.user_registered ||
                    u?.date_created ||
                    u?.created_at
                      ? new Date(
                          u?.joined_at ??
                            u?.user_registered ??
                            u?.date_created ??
                            u?.created_at
                        ).toLocaleDateString()
                      : "—"}
                  </p>
                </div>
              </div>
            </CardBox>

            {/* Modern Activity Timeline Card */}
            <CardBox>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon
                      icon="solar:history-bold-duotone"
                      className="text-xl"
                    />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold">
                      {kind === "donor" ? "Donor Activities" : "Activity Logs"}
                    </h3>
                    <p className="text-xs text-darklink">
                      {kind === "donor" && isFundraiserViewer
                        ? "Completed contributions to your campaigns"
                        : kind === "donor"
                          ? "Recent contribution history across campaigns"
                          : "Real-time milestones and events across owned campaigns"}
                    </p>
                  </div>
                </div>

                {timelineItems.length > 0 && (
                  <span className="rounded-full border border-ld px-2.5 py-0.5 text-xs font-medium text-darklink">
                    {timelineItems.length}{" "}
                    {timelineItems.length === 1 ? "event" : "events"}
                  </span>
                )}
              </div>

              {visibleActivities.length > 0 ? (
                <div className="mt-6">
                  <ol className="relative space-y-1">
                    {visibleActivities.map((item: any, idx: number) => {
                      const visual = buildActivityVisual(
                        item,
                        kind,
                        campaignTitleMap
                      );
                      const styles = TONE_STYLES[visual.tone];
                      const dt = parseActivityDate(item?.created_at);
                      const isLast = idx === visibleActivities.length - 1;
                      const itemKey =
                        item?.id ?? String(item?.type ?? "act") + "-" + String(idx);
                      const ringClasses =
                        "relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 transition-transform duration-200 group-hover:scale-105 " +
                        styles.ring;
                      const badgeClasses =
                        "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium " +
                        styles.badge;

                      return (
                        <li
                          key={itemKey}
                          className="group relative flex gap-4 pb-5 last:pb-0"
                        >
                          {!isLast && (
                            <span
                              aria-hidden="true"
                              className="absolute left-[19px] top-10 -bottom-1 w-[2px] bg-gradient-to-b from-border via-border/70 to-transparent dark:from-white/15 dark:via-white/10"
                            />
                          )}

                          <div className={ringClasses}>
                            <Icon icon={visual.icon} className="text-xl" />
                          </div>

                          <div className="min-w-0 flex-1 rounded-xl border border-transparent px-3 py-1.5 transition-colors duration-150 group-hover:border-ld group-hover:bg-lightgray/40 dark:group-hover:bg-white/[0.02]">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <p className="text-sm leading-relaxed text-darklink">
                                {visual.message}
                              </p>

                              <span className={badgeClasses}>
                                {visual.badgeLabel}
                              </span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-darklink/80">
                              <span className="inline-flex items-center gap-1">
                                <Icon
                                  icon="solar:clock-circle-linear"
                                  className="text-sm"
                                />
                                {formatRelativeTime(dt)}
                              </span>

                              {dt && (
                                <>
                                  <span>·</span>
                                  <span>
                                    {dt.toLocaleDateString(undefined, {
                                      year: "numeric",
                                      month: "short",
                                      day: "numeric",
                                    })}
                                  </span>
                                </>
                              )}

                              {item?.donation_id ? (
                                <>
                                  <span>·</span>
                                  <span className="font-mono text-[11px]">
                                    Donation #{item.donation_id}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>

                  {timelineItems.length > 8 && (
                    <div className="mt-5 flex justify-center border-t border-ld pt-4">
                      <button
                        type="button"
                        onClick={() => setShowAllActivities((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                      >
                        {showAllActivities
                          ? "Show fewer activities"
                          : "View all " +
                            String(timelineItems.length) +
                            " activities"}
                        <Icon
                          icon={
                            showAllActivities
                              ? "solar:alt-arrow-up-linear"
                              : "solar:alt-arrow-down-linear"
                          }
                          className="text-sm"
                        />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-ld py-12 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-lightgray text-darklink dark:bg-white/5">
                    <Icon
                      icon="solar:ghost-smile-bold-duotone"
                      className="text-2xl"
                    />
                  </div>
                  <p className="mt-3 text-sm font-medium">
                    No activity logs yet
                  </p>
                  <p className="mt-1 text-xs text-darklink">
                    {kind === "donor" && isFundraiserViewer
                      ? "Completed donations made by this donor will appear here."
                      : kind === "donor"
                        ? "Donations made by this donor will appear here."
                        : "Campaign reviews, updates, deadlines, and donations will appear here."}
                  </p>
                </div>
              )}
            </CardBox>
          </div>
        </>
      )}

      {tab === "campaigns" && kind === "fundraiser" && (
        <CardBox>
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold">Campaigns</h3>

              <p className="mt-1 text-sm text-darklink">
                {campaigns.length} active campaign
                {campaigns.length === 1 ? "" : "s"}
                {trashedCampaigns.length > 0
                  ? " · " + String(trashedCampaigns.length) + " trashed"
                  : ""}
              </p>
            </div>
          </div>

          <div className="mt-5 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {isAdminViewer && <TableHead>ID</TableHead>}
                  <TableHead>Campaign</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Goal</TableHead>
                  <TableHead>Raised</TableHead>
                  {isAdminViewer && <TableHead>Donations</TableHead>}
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {tableCampaigns.length ? (
                  tableCampaigns.map((campaign: any) => {
                    const campaignId = campaign?.id ?? "—";
                    const title =
                      campaign?.title ??
                      campaign?.name ??
                      "Campaign #" + String(campaignId);
                    const statusVisual = getCampaignStatusVisual(
                      effectiveCampaignStatus(campaign)
                    );
                    const statusIconClasses =
                      "shrink-0 text-lg " + statusVisual.iconClassName;
                    const goal = Number(
                      campaign?.goal_amount ?? campaign?.goal ?? 0
                    );
                    const raised = Number(
                      campaign?.fund_raised ?? campaign?.raised_amount ?? 0
                    );
                    const rawDate =
                      campaign?.created_at ??
                      campaign?.start_date ??
                      campaign?.date_created;
                    const createdDate = rawDate ? new Date(rawDate) : null;

                    return (
                      <TableRow key={campaignId}>
                        {isAdminViewer && <TableCell>#{campaignId}</TableCell>}

                        <TableCell>
                          <div>
                            <p className="font-medium">{title}</p>
                            <p className="mt-1 text-xs text-darklink">
                              #{campaignId}
                            </p>
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="inline-flex items-center gap-2 whitespace-nowrap">
                            <Icon
                              icon={statusVisual.icon}
                              className={statusIconClasses}
                            />
                            <span className="text-sm text-dark dark:text-white [.dark_&]:text-white">
                              {statusVisual.label}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="tabular-nums">
                          {formatUsd(goal)}
                        </TableCell>

                        <TableCell className="tabular-nums">
                          {formatUsd(raised)}
                        </TableCell>

                        {isAdminViewer && (
                          <TableCell className="tabular-nums">
                            {Number(
                              campaign?.paid_donations_count ??
                                campaign?.donations_count ??
                                campaign?.donation_count ??
                                campaign?.total_donations ??
                                campaign?.donations ??
                                0
                            )}
                          </TableCell>
                        )}

                        <TableCell>
                          {createdDate && !Number.isNaN(createdDate.getTime())
                            ? createdDate.toLocaleDateString()
                            : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={isAdminViewer ? 7 : 5}
                      className="py-10 text-center text-darklink"
                    >
                      No campaigns found for this fundraiser.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardBox>
      )}

      {tab === "donations" && (
        <CardBox>
          <h3 className="text-lg font-semibold">Donations</h3>

          <div className="mt-5 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Donation</TableHead>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>

                  {isAdminViewer && (
                    <>
                      <TableHead>Gateway Fee</TableHead>
                      <TableHead>Platform Fee</TableHead>
                      <TableHead>Tip</TableHead>
                      <TableHead>Payment Method</TableHead>
                    </>
                  )}

                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {pageRows.length ? (
                  pageRows.map((d: any, i: number) => {
                    const statusBadge = getDonationStatusBadge(
                      effectiveDonationStatus(d)
                    );
                    const statusPillClasses =
                      "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap " +
                      statusBadge.className;
                    const campTitle =
                      d.campaign?.title ||
                      d.campaign_title ||
                      "#" + String(d.campaign?.id || d.campaign_id || "—");

                    return (
                      <TableRow key={d.id || d.donation_id || i}>
                        <TableCell className="font-medium">
                          #{d.id || d.donation_id || "—"}
                        </TableCell>

                        <TableCell>{campTitle}</TableCell>

                        <TableCell className="tabular-nums">
                          {formatUsd(donationAmount(d))}
                        </TableCell>

                        <TableCell>
                          <span className={statusPillClasses}>
                            {statusBadge.label}
                          </span>
                        </TableCell>

                        {isAdminViewer && (
                          <>
                            <TableCell className="tabular-nums">
                              {formatMicro5Usd(centsToMicro5(d.gateway_fee))}
                            </TableCell>

                            <TableCell className="tabular-nums">
                              {formatMicro5Usd(centsToMicro5(d.platform_fee))}
                            </TableCell>

                            <TableCell className="tabular-nums">
                              {formatMicro5Usd(centsToMicro5(d.tip_amount))}
                            </TableCell>

                            <TableCell>
                              {typeof d.payment_method === "object" &&
                              d.payment_method !== null
                                ? d.payment_method.label ??
                                  d.payment_method.name ??
                                  d.payment_method.type ??
                                  "—"
                                : d.payment_method ??
                                  (typeof d.gateway === "object" &&
                                  d.gateway !== null
                                    ? d.gateway.label ??
                                      d.gateway.name ??
                                      d.gateway.type ??
                                      "—"
                                    : d.gateway ?? d.gateway_id ?? "—")}
                            </TableCell>
                          </>
                        )}

                        <TableCell>
                          {donationDate(d)?.toLocaleDateString() || "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={isAdminViewer ? 9 : 5}
                      className="py-10 text-center text-darklink"
                    >
                      No donations found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          <div className="mt-4 flex items-center justify-between">
            <p className="text-sm text-darklink">
              Page {page} of {pages} · 10 items per page
            </p>

            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((x) => x - 1)}
              >
                Previous
              </Button>

              <Button
                size="sm"
                variant="outline"
                disabled={page >= pages}
                onClick={() => setPage((x) => x + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </CardBox>
      )}
    </div>
  );
}