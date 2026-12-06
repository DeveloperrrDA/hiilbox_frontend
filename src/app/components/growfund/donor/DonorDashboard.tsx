"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { Icon } from "@iconify/react";
import { Badge } from "@/components/ui/badge";
import CardBox from "@/app/components/shared/CardBox";
import {
  currentUserId,
  dashboardApi,
  dashboardRows,
} from "@/lib/dashboard/api";
import DonationDetailsModal, {
  donationAmount,
  donationCampaign,
  donationDate,
  donationImage,
  donationStatus,
} from "./DonationDetailsModal";

function isDone(d: any): boolean {
  return ["paid", "completed", "success", "successful"].includes(
    donationStatus(d).toLowerCase()
  );
}

function isCancelableStatus(d: any): boolean {
  const st = donationStatus(d).toLowerCase();
  return !["paid", "completed", "success", "successful", "cancelled", "canceled", "refunded", "failed"].includes(st);
}

function amountToCents(d: any): number {
  const raw = donationAmount(d);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) : 0;
}

function formatCents(cents: number): string {
  const safe = Math.max(0, cents) / 100;
  return `$${safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function resolveCampaignLabel(d: any): string {
  const camp = donationCampaign(d) as unknown;
  if (camp && typeof camp === "object") {
    const obj = camp as Record<string, any>;
    const title = obj.title ?? obj.name;
    if (title) return String(title);
    if (obj.id) return `Campaign #${String(obj.id)}`;
  }
  if (typeof camp === "string" && camp.trim()) {
    return camp.trim();
  }
  const fallbackId = d?.campaign_id ?? d?.campaign?.id;
  return fallbackId ? `Campaign #${String(fallbackId)}` : "Campaign";
}

function resolveFundLabel(d: any): string {
  const rawFund = d?.fund_name ?? d?.fund?.title ?? d?.fund;
  if (typeof rawFund === "string" && rawFund.trim()) {
    return rawFund.trim();
  }
  if (rawFund && typeof rawFund === "object") {
    const obj = rawFund as Record<string, any>;
    if (obj.title) return String(obj.title);
    if (obj.name) return String(obj.name);
  }
  return "General";
}

export default function DonorDashboard() {
  const [uid, setUid] = useState<number>(0);
  const [idChecked, setIdChecked] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | number | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [cancelingId, setCancelingId] = useState<string | number | null>(null);
  const [actionError, setActionError] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const localId = currentUserId();
    if (localId > 0) {
      setUid(localId);
      setIdChecked(true);
      return;
    }

    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("access_token") || ""
        : "";
    if (!token) {
      setIdChecked(true);
      return;
    }

    let cancelled = false;
    fetch("/api/dashboard/me", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: any) => {
        if (cancelled) return;
        const resolved = Number(json?.data?.id ?? 0);
        if (resolved > 0) setUid(resolved);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIdChecked(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (openMenuId === null) return;
    function handleOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [openMenuId]);

  const {
    data: rows = [],
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR<any[]>(
    uid > 0 ? (["donor_dashboard_donations", uid] as const) : null,
    async ([, donorId]) => {
      const res = await dashboardApi(
        `donor/${donorId}/donations?page=1&per_page=100&orderby=id&order=desc`
      );
      return dashboardRows(res);
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
      keepPreviousData: true,
    }
  );

  const loading = !idChecked || (uid > 0 && isLoading);
  const error =
    actionError ||
    (!uid && idChecked
      ? "Unable to identify donor."
      : swrError instanceof Error
        ? swrError.message
        : swrError
          ? "Unable to load donations."
          : "");

  const completed = useMemo(
    () => rows.filter((d: any) => isDone(d)),
    [rows]
  );

  const stats = useMemo(() => {
    const totalCents = completed.reduce(
      (sum: number, d: any) => sum + amountToCents(d),
      0
    );
    const count = completed.length;
    const campaignIds = new Set<string | number>();

    for (let i = 0; i < completed.length; i += 1) {
      const d = completed[i];
      const cid = d?.campaign_id ?? d?.campaign?.id;
      if (cid !== undefined && cid !== null && String(cid).trim() !== "") {
        campaignIds.add(cid);
      }
    }

    const avgCents = count > 0 ? Math.round(totalCents / count) : 0;

    return {
      totalFormatted: formatCents(totalCents),
      count,
      campaigns: campaignIds.size,
      avgFormatted: formatCents(avgCents),
    };
  }, [completed]);

  async function cancel(d: any) {
    const donationId = d?.id ?? d?.donation_id;
    if (!donationId || cancelingId !== null) return;
    if (!window.confirm("Cancel this pending donation?")) return;

    setCancelingId(donationId);
    setActionError("");
    setOpenMenuId(null);

    try {
      await dashboardApi(`donation/${donationId}/update-status`, {
        method: "POST",
        body: JSON.stringify({ action: "cancel" }),
      });
      await mutate();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Unable to cancel donation."
      );
    } finally {
      setCancelingId(null);
    }
  }

  return (
    <div ref={containerRef} className="mx-auto max-w-5xl space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">My stats</h2>
        {isValidating && !loading && (
          <span className="text-xs text-primary animate-pulse">
            Syncing...
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-error/30 bg-lighterror p-3 text-sm text-error">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ["Donated Amount", stats.totalFormatted],
          ["Campaigns Donated", stats.campaigns.toLocaleString()],
          ["Total Donations", stats.count.toLocaleString()],
          ["Average Donation", stats.avgFormatted],
        ].map(([label, val]) => (
          <CardBox key={String(label)} className="!shadow-none">
            <p className="text-sm text-darklink">{label}</p>
            <h3 className="mt-2 text-2xl font-medium tabular-nums">
              {loading ? "…" : val}
            </h3>
          </CardBox>
        ))}
      </div>

      <h3 className="text-lg font-semibold">Recent donations</h3>

      <div className="space-y-3">
        {loading ? (
          <CardBox>
            <p className="py-10 text-center text-darklink">
              Loading donations…
            </p>
          </CardBox>
        ) : rows.length > 0 ? (
          rows.slice(0, 10).map((d: any, i: number) => {
            const rowId = d?.id ?? d?.donation_id ?? i;
            const img = donationImage(d);
            const status = donationStatus(d);
            const done = isDone(d);
            const canCancel = isCancelableStatus(d);
            const isBusy = cancelingId === rowId;
            const isMenuOpen = openMenuId === rowId;

            return (
              <CardBox key={String(rowId)} className="relative !p-4 !shadow-none">
                <div className="flex gap-4 pr-10">
                  {img ? (
                    <img
                      src={String(img)}
                      className="h-24 w-24 shrink-0 rounded-md object-cover"
                      alt=""
                    />
                  ) : (
                    <div className="h-24 w-24 shrink-0 rounded-md bg-lightgray dark:bg-gray-800" />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-xl tabular-nums">
                        {formatCents(amountToCents(d))}
                      </b>
                      <Badge variant={done ? "lightSuccess" : "lightPrimary"}>
                        {status}
                      </Badge>
                    </div>

                    <p className="mt-2 max-w-xl font-medium">
                      {resolveCampaignLabel(d)}{" "}
                      <span className="text-primary">
                        • Fund: {resolveFundLabel(d)}
                      </span>
                    </p>

                    <p className="mt-2 flex items-center gap-1 text-sm text-darklink">
                      <Icon icon="solar:clock-circle-linear" />
                      {donationDate(d)}
                    </p>
                  </div>

                  <div className="self-end text-xs text-darklink">
                    ID: {d?.id ?? d?.donation_id ?? "—"}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Donation actions"
                  disabled={isBusy}
                  onClick={() => setOpenMenuId(isMenuOpen ? null : rowId)}
                  className="absolute right-4 top-4 rounded-md bg-lightgray p-2 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700"
                >
                  <Icon
                    icon={
                      isBusy
                        ? "solar:refresh-circle-linear"
                        : "solar:menu-dots-bold"
                    }
                  />
                </button>

                {isMenuOpen && (
                  <div className="absolute right-4 top-14 z-20 min-w-44 rounded-md border border-ld bg-white p-1 shadow-lg dark:bg-darkgray">
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-lightgray dark:hover:bg-gray-800"
                      onClick={() => {
                        setDetail(d);
                        setOpenMenuId(null);
                      }}
                    >
                      <Icon icon="solar:document-text-linear" />
                      View Details
                    </button>

                    {canCancel && (
                      <button
                        type="button"
                        disabled={isBusy}
                        className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm text-error hover:bg-lighterror"
                        onClick={() => void cancel(d)}
                      >
                        <Icon icon="solar:close-circle-linear" />
                        Cancel Donation
                      </button>
                    )}
                  </div>
                )}
              </CardBox>
            );
          })
        ) : (
          <CardBox>
            <p className="py-10 text-center text-darklink">
              You have not made any donations yet.
            </p>
          </CardBox>
        )}
      </div>

      {detail && (
        <DonationDetailsModal
          donation={detail}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}