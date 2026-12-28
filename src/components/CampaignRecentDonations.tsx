"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Icon } from "@iconify/react";

interface Donation {
  id: string | number;
  donor_name?: string | null;
  is_anonymous?: boolean;
  amount: number | string;
  currency?: string | null;
  created_at?: string | null;
  is_new_simulation?: boolean;
}

type PopupMode = "newest" | "top" | null;

const MAX_INLINE_DONATIONS = 10;
const INITIAL_HELD_COUNT = 5;
const INITIAL_CASCADE_DELAY_MS = 850;
const CASCADE_STEP_MS = 2100;
const ENTER_HIGHLIGHT_DURATION_MS = 2700;
const LIVE_POLL_VISIBLE_MS = 8000;
const LIVE_POLL_HIDDEN_MS = 20000;

interface CampaignFeedSnapshot {
  allDonations: Donation[];
  visibleDonations: Donation[];
  enteringKeys: Set<string>;
  liveArrivedKeys: Set<string>;
  donationCount: number;
  loading: boolean;
  isCascading: boolean;
}

type FeedListener = (snapshot: CampaignFeedSnapshot) => void;

interface CampaignFeedStore {
  campaignId: number;
  allDonations: Donation[];
  visibleDonations: Donation[];
  knownKeys: Set<string>;
  enteringKeys: Set<string>;
  liveArrivedKeys: Set<string>;
  queue: Donation[];
  donationCount: number;
  loading: boolean;
  isCascading: boolean;
  hasInitializedCascade: boolean;
  disposed: boolean;
  listeners: Set<FeedListener>;
  abortController: AbortController | null;
  pollTimer: ReturnType<typeof setTimeout> | null;
  cascadeTimer: ReturnType<typeof setTimeout> | null;
  enteringTimers: Set<ReturnType<typeof setTimeout>>;
  inFlight: boolean;
  visibilityHandler: (() => void) | null;
}

const activeFeedStores = new Map<number, CampaignFeedStore>();

function parseTimestamp(dateString?: string | null): number {
  if (!dateString) return Number.NaN;
  const trimmed = String(dateString).trim();
  if (!trimmed) return Number.NaN;
  const normalized =
    trimmed.includes(" ") && !trimmed.includes("T")
      ? trimmed.replace(" ", "T")
      : trimmed;
  return new Date(normalized).getTime();
}

function getDonationKey(donation: Donation): string {
  const rawId = donation?.id;
  if (rawId !== undefined && rawId !== null && String(rawId).trim() !== "") {
    return `id:${String(rawId).trim()}`;
  }
  return `fallback:${String(donation?.donor_name ?? "anon")}:${String(
    donation?.amount ?? 0
  )}:${String(donation?.created_at ?? "")}`;
}

function sortDonationsNewestFirst(list: Donation[]): Donation[] {
  const byKey = new Map<string, Donation>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    byKey.set(getDonationKey(item), item);
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const aTime = parseTimestamp(a.created_at);
    const bTime = parseTimestamp(b.created_at);
    const aValid = Number.isFinite(aTime);
    const bValid = Number.isFinite(bTime);

    if (aValid && bValid && bTime !== aTime) {
      return bTime - aTime;
    }
    if (bValid !== aValid) {
      return bValid ? 1 : -1;
    }

    const aNum = Number(a.id);
    const bNum = Number(b.id);
    if (Number.isFinite(aNum) && Number.isFinite(bNum) && bNum !== aNum) {
      return bNum - aNum;
    }
    return 0;
  });
}

function getSnapshot(store: CampaignFeedStore): CampaignFeedSnapshot {
  return {
    allDonations: store.allDonations,
    visibleDonations: store.visibleDonations,
    enteringKeys: store.enteringKeys,
    liveArrivedKeys: store.liveArrivedKeys,
    donationCount: store.donationCount,
    loading: store.loading,
    isCascading: store.isCascading,
  };
}

function notifyStore(store: CampaignFeedStore) {
  if (store.disposed) return;
  const snap = getSnapshot(store);
  store.listeners.forEach((listener) => listener(snap));
}

function scheduleNextCascadePop(store: CampaignFeedStore, delayMs: number) {
  if (store.disposed || store.cascadeTimer !== null) return;

  if (store.queue.length === 0) {
    if (store.isCascading) {
      store.isCascading = false;
      notifyStore(store);
    }
    return;
  }

  store.isCascading = true;
  store.cascadeTimer = setTimeout(() => {
    store.cascadeTimer = null;
    if (store.disposed) return;

    const nextDonation = store.queue.shift();
    if (!nextDonation) {
      store.isCascading = false;
      notifyStore(store);
      return;
    }

    const key = getDonationKey(nextDonation);
    const nextEntering = new Set(store.enteringKeys);
    nextEntering.add(key);
    store.enteringKeys = nextEntering;

    store.visibleDonations = [
      nextDonation,
      ...store.visibleDonations.filter((item) => getDonationKey(item) !== key),
    ].slice(0, MAX_INLINE_DONATIONS);

    const clearTimer = setTimeout(() => {
      store.enteringTimers.delete(clearTimer);
      if (store.disposed || !store.enteringKeys.has(key)) return;
      const updated = new Set(store.enteringKeys);
      updated.delete(key);
      store.enteringKeys = updated;
      notifyStore(store);
    }, ENTER_HIGHLIGHT_DURATION_MS);
    store.enteringTimers.add(clearTimer);

    if (store.queue.length === 0) {
      store.isCascading = false;
    }

    notifyStore(store);

    if (store.queue.length > 0) {
      scheduleNextCascadePop(store, CASCADE_STEP_MS);
    }
  }, delayMs);
}

function initializeCascadeFromList(
  store: CampaignFeedStore,
  sortedList: Donation[],
  resolvedCount: number
) {
  store.hasInitializedCascade = true;
  store.loading = false;
  store.allDonations = sortedList;
  store.donationCount = Math.max(resolvedCount, sortedList.length);

  for (const item of sortedList) {
    store.knownKeys.add(getDonationKey(item));
  }

  const latestTen = sortedList.slice(0, MAX_INLINE_DONATIONS);
  // Hold the latest 5 to animate in one after the other; show the next 5 immediately in the 5-row box
  const heldLatest = latestTen.slice(0, INITIAL_HELD_COUNT);
  const initialShown = latestTen.slice(INITIAL_HELD_COUNT, MAX_INLINE_DONATIONS);

  store.visibleDonations = initialShown;
  // Reverse so #5 animates in first, then #4, #3, #2, and finally #1 (the newest) at top
  store.queue = [...heldLatest].reverse();

  if (store.queue.length > 0) {
    store.isCascading = true;
    const initialDelay =
      initialShown.length > 0 ? INITIAL_CASCADE_DELAY_MS : 150;
    scheduleNextCascadePop(store, initialDelay);
  } else {
    store.isCascading = false;
  }
}

async function pollCampaignDonations(store: CampaignFeedStore) {
  if (store.disposed || store.inFlight) return;

  if (store.pollTimer !== null) {
    clearTimeout(store.pollTimer);
    store.pollTimer = null;
  }

  store.inFlight = true;
  const controller = new AbortController();
  store.abortController = controller;

  try {
    const response = await fetch(
      `/api/campaigns/${store.campaignId}/donations?fresh=1&_t=${Date.now()}`,
      {
        signal: controller.signal,
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Cache-Control": "no-cache",
        },
      }
    );

    if (!response.ok) {
      throw new Error(`Unable to load donations (${response.status})`);
    }

    const result: any = await response.json();
    if (store.disposed || controller.signal.aborted) return;

    if (result?.success && Array.isArray(result.data)) {
      const fetchedSorted = sortDonationsNewestFirst(result.data);
      const rawCount = Number(result.completed_count ?? fetchedSorted.length);
      const resolvedCount = Number.isFinite(rawCount)
        ? Math.max(rawCount, fetchedSorted.length)
        : fetchedSorted.length;

      if (!store.hasInitializedCascade) {
        initializeCascadeFromList(store, fetchedSorted, resolvedCount);
        notifyStore(store);
      } else {
        const mergedAll = sortDonationsNewestFirst([
          ...store.allDonations,
          ...fetchedSorted,
        ]);
        const brandNew = fetchedSorted.filter(
          (item) => !store.knownKeys.has(getDonationKey(item))
        );

        store.allDonations = mergedAll;
        store.donationCount = Math.max(
          store.donationCount + brandNew.length,
          resolvedCount,
          mergedAll.length
        );
        store.loading = false;

        if (brandNew.length > 0) {
          const nextLiveKeys = new Set(store.liveArrivedKeys);
          for (const item of brandNew) {
            const key = getDonationKey(item);
            store.knownKeys.add(key);
            nextLiveKeys.add(key);
          }
          store.liveArrivedKeys = nextLiveKeys;

          // Enqueue oldest-to-newest of the newly arrived batch so each slides in chronologically
          store.queue.push(...[...brandNew].reverse());
          scheduleNextCascadePop(store, 250);
        } else if (!store.isCascading && store.queue.length === 0) {
          const freshByKey = new Map(
            mergedAll.map((item) => [getDonationKey(item), item])
          );
          store.visibleDonations = store.visibleDonations.map(
            (item) => freshByKey.get(getDonationKey(item)) ?? item
          );
        }

        notifyStore(store);
      }
    } else if (store.loading) {
      store.loading = false;
      notifyStore(store);
    }
  } catch (error) {
    if (!controller.signal.aborted && !store.disposed) {
      console.error("Unable to load donations:", error);
      if (store.loading) {
        store.loading = false;
        notifyStore(store);
      }
    }
  } finally {
    store.inFlight = false;
    if (store.abortController === controller) {
      store.abortController = null;
    }

    if (!store.disposed) {
      const nextInterval =
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
          ? LIVE_POLL_HIDDEN_MS
          : LIVE_POLL_VISIBLE_MS;

      store.pollTimer = setTimeout(() => {
        store.pollTimer = null;
        void pollCampaignDonations(store);
      }, nextInterval);
    }
  }
}

function subscribeToCampaignFeed(
  campaignId: number,
  initialDonations: Donation[],
  totalCount: number,
  listener: FeedListener
): () => void {
  let store = activeFeedStores.get(campaignId);

  if (!store) {
    store = {
      campaignId,
      allDonations: [],
      visibleDonations: [],
      knownKeys: new Set<string>(),
      enteringKeys: new Set<string>(),
      liveArrivedKeys: new Set<string>(),
      queue: [],
      donationCount: totalCount,
      loading: true,
      isCascading: false,
      hasInitializedCascade: false,
      disposed: false,
      listeners: new Set<FeedListener>(),
      abortController: null,
      pollTimer: null,
      cascadeTimer: null,
      enteringTimers: new Set(),
      inFlight: false,
      visibilityHandler: null,
    };

    const initialSorted = sortDonationsNewestFirst(initialDonations);
    if (initialSorted.length > 0) {
      initializeCascadeFromList(store, initialSorted, totalCount);
    }

    if (typeof document !== "undefined") {
      const currentStore = store;
      const onVisibilityChange = () => {
        if (
          !currentStore.disposed &&
          document.visibilityState === "visible" &&
          !currentStore.inFlight
        ) {
          void pollCampaignDonations(currentStore);
        }
      };
      store.visibilityHandler = onVisibilityChange;
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    activeFeedStores.set(campaignId, store);
    void pollCampaignDonations(store);
  }

  store.listeners.add(listener);
  listener(getSnapshot(store));

  return () => {
    const active = activeFeedStores.get(campaignId);
    if (!active) return;

    active.listeners.delete(listener);
    if (active.listeners.size === 0) {
      active.disposed = true;
      active.abortController?.abort();
      if (active.pollTimer !== null) clearTimeout(active.pollTimer);
      if (active.cascadeTimer !== null) clearTimeout(active.cascadeTimer);
      active.enteringTimers.forEach((timer) => clearTimeout(timer));
      active.enteringTimers.clear();
      if (active.visibilityHandler && typeof document !== "undefined") {
        document.removeEventListener(
          "visibilitychange",
          active.visibilityHandler
        );
      }
      activeFeedStores.delete(campaignId);
    }
  };
}

export default function CampaignRecentDonations({
  campaignId,
  initialDonations,
  totalCount,
  isMobileMode = false,
  campaignImage = "",
}: {
  campaignId: number;
  initialDonations: Donation[];
  totalCount: number;
  isMobileMode?: boolean;
  campaignImage?: string;
}) {
  const [popupMode, setPopupMode] = useState<PopupMode>(null);
  const [mounted, setMounted] = useState(false);

  const [feed, setFeed] = useState<CampaignFeedSnapshot>(() => {
    const sorted = sortDonationsNewestFirst(initialDonations);
    const latestTen = sorted.slice(0, MAX_INLINE_DONATIONS);
    return {
      allDonations: sorted,
      visibleDonations:
        sorted.length > 0
          ? latestTen.slice(INITIAL_HELD_COUNT, MAX_INLINE_DONATIONS)
          : [],
      enteringKeys: new Set<string>(),
      liveArrivedKeys: new Set<string>(),
      donationCount: Math.max(totalCount, sorted.length),
      loading: sorted.length === 0,
      isCascading: sorted.length > 0,
    };
  });

  useEffect(() => {
    setMounted(true);
    return subscribeToCampaignFeed(
      campaignId,
      initialDonations,
      totalCount,
      setFeed
    );
    // Subscribe once per campaignId while user stays on the campaign page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  // Close popup on Escape and lock background page scroll while modal is open
  useEffect(() => {
    if (popupMode === null) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPopupMode(null);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [popupMode]);

  const formatTime = (
    dateString?: string | null,
    isNewLive?: boolean
  ): string => {
    if (isNewLive && !dateString) return "Just now";
    if (!dateString) return "Recent donation";

    const timestamp = parseTimestamp(dateString);
    if (!Number.isFinite(timestamp)) {
      return isNewLive ? "Just now" : "Recent donation";
    }

    const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (diffSeconds < 60) return "Just now";

    const diffMins = Math.floor(diffSeconds / 60);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 60) return `${diffMins} ${diffMins === 1 ? "min" : "mins"}`;
    if (diffHours < 24) {
      return `${diffHours} ${diffHours === 1 ? "hr" : "hrs"}`;
    }
    return `${diffDays} ${diffDays === 1 ? "day" : "days"}`;
  };

  const formatAmount = (donation: Donation): string => {
    const rawCurrency = String(donation.currency || "USD")
      .trim()
      .toUpperCase();
    const prefix =
      !rawCurrency || rawCurrency === "USD"
        ? "$"
        : rawCurrency === "SOS"
          ? "SLSH "
          : `${rawCurrency} `;
    return `${prefix}${Number(donation.amount || 0).toLocaleString()}`;
  };

  const donorName = (donation: Donation): string =>
    donation.is_anonymous
      ? "Anonymous"
      : String(donation.donor_name || "Anonymous").trim() || "Anonymous";

  // Popup displays the full uncapped donations list
  const popupDonations = useMemo(() => {
    const copy = [...feed.allDonations];
    if (popupMode === "top") {
      return copy.sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
    }
    return copy;
  }, [feed.allDonations, popupMode]);

  const modalContent =
    popupMode !== null ? (
      <div
        className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
        onClick={() => setPopupMode(null)}
      >
        <div
          role="dialog"
          aria-modal="true"
          className="relative flex max-h-[85vh] h-[750px] w-full max-w-[500px] flex-col overflow-hidden rounded-[20px] bg-white dark:bg-dark shadow-2xl animate-in zoom-in-95 duration-200"
          onClick={(event) => event.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between p-6 pb-2">
            <h2 className="text-2xl font-extrabold text-[#111c2d] dark:text-white flex items-center gap-2">
              Donations{" "}
              <span className="rounded bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-xs font-bold text-gray-700 dark:text-gray-300">
                {feed.donationCount.toLocaleString()}
              </span>
            </h2>
            <button
              type="button"
              onClick={() => setPopupMode(null)}
              className="rounded-full p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              <Icon icon="tabler:x" className="text-xl" />
            </button>
          </div>

          {/* Toggle Switch (Pill Style) */}
          <div className="px-6 py-4 flex gap-2 border-b border-gray-100 dark:border-gray-800">
            <button
              type="button"
              onClick={() => setPopupMode("newest")}
              className={`rounded-full px-5 py-2 text-[14px] font-bold transition-colors ${
                popupMode === "newest"
                  ? "bg-[#111c2d] text-white dark:bg-white dark:text-[#111c2d]"
                  : "bg-transparent text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setPopupMode("top")}
              className={`rounded-full px-5 py-2 text-[14px] font-bold transition-colors ${
                popupMode === "top"
                  ? "bg-[#111c2d] text-white dark:bg-white dark:text-[#111c2d]"
                  : "bg-transparent text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
              }`}
            >
              Top
            </button>
          </div>

          {/* Full Donations List Container (All Donations) */}
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-24 scrollbar-hide">
            {popupDonations.length === 0 ? (
              <p className="py-6 text-sm text-gray-500">
                {feed.loading ? "Loading donations..." : "No donations yet."}
              </p>
            ) : (
              popupDonations.map((donation, idx) => {
                const key = getDonationKey(donation);
                const isEntering = feed.enteringKeys.has(key);
                const isLive =
                  feed.liveArrivedKeys.has(key) ||
                  Boolean(donation.is_new_simulation);
                const showBanner =
                  idx === 3 || (idx > 3 && (idx - 3) % 10 === 0);

                return (
                  <div key={key}>
                    <div
                      className={`border-b border-gray-100 dark:border-gray-800 last:border-0 ${
                        isEntering ? "hiilbox-donation-enter" : ""
                      }`}
                    >
                      <div
                        className={`flex items-center gap-4 py-4 rounded-xl px-2 -mx-2 ${
                          isEntering ? "hiilbox-donation-glow" : ""
                        }`}
                      >
                        <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800 font-bold text-[#111c2d] dark:text-white">
                          {donation.is_anonymous ? (
                            <Icon
                              icon="solar:hand-heart-linear"
                              className="text-[20px]"
                            />
                          ) : (
                            donorName(donation).charAt(0).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[15px] font-medium text-[#111c2d] dark:text-white">
                            {donorName(donation)}
                          </p>
                          <p className="mt-0.5 text-sm font-bold text-[#111c2d] dark:text-gray-200 flex items-center gap-2">
                            {formatAmount(donation)}{" "}
                            <span className="font-normal text-gray-400">
                              • {formatTime(donation.created_at, isLive)}
                            </span>
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Inline Call to Action Banner */}
                    {showBanner && (
                      <div className="my-4 overflow-hidden rounded-xl bg-lightprimary dark:bg-primary/20 flex items-stretch shadow-sm border border-[#01A14B]/10">
                        <div
                          className="w-24 shrink-0 bg-gray-50 dark:bg-gray-800 border-r border-[#01A14B]/10"
                          style={{
                            backgroundImage: `url(${campaignImage || "/logo.png"})`,
                            backgroundSize: campaignImage ? "cover" : "contain",
                            backgroundPosition: "center",
                            backgroundRepeat: "no-repeat",
                          }}
                        />

                        <div className="flex flex-1 items-center justify-between p-4 gap-3">
                          <p className="text-[13px] font-bold text-[#111c2d] dark:text-white leading-snug">
                            Each gift brings hope — together, we create change.
                          </p>
                          <Link
                            href={`/checkout?campaign=${campaignId}`}
                            rel="nofollow"
                            className="shrink-0 rounded-full bg-primary px-4 py-1.5 text-[13px] font-bold text-white hover:bg-primary/80 transition-colors"
                          >
                            Donate
                          </Link>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Sticky Bottom Action */}
          <div className="absolute bottom-0 left-0 right-0 p-4 bg-white/95 dark:bg-dark/95 backdrop-blur border-t border-gray-100 dark:border-gray-800">
            <Link
              href={`/checkout?campaign=${campaignId}`}
              rel="nofollow"
              className="flex w-full items-center justify-center rounded-full bg-primary py-3.5 text-base font-bold text-white transition-colors hover:bg-primary/80"
            >
              Donate now
            </Link>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <div className={`w-full ${isMobileMode ? "mt-4" : "mt-8"}`}>
      {/* Scoped keyframes for gentle 1.15s slide-down inside the 5-row (360px) scrollbar */}
      <style>{`
        @keyframes hiilboxDonationSlideIn {
          0% {
            max-height: 0px;
            opacity: 0;
            transform: translateY(-14px);
          }
          70% {
            max-height: 72px;
            opacity: 1;
          }
          100% {
            max-height: 72px;
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes hiilboxDonationHighlight {
          0% {
            background-color: rgba(1, 161, 75, 0.15);
          }
          100% {
            background-color: rgba(1, 161, 75, 0);
          }
        }
        .hiilbox-donation-enter {
          overflow: hidden;
          will-change: max-height, opacity, transform;
          animation: hiilboxDonationSlideIn 1.15s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .hiilbox-donation-glow {
          animation: hiilboxDonationHighlight 2.6s ease-out forwards;
        }
        @media (prefers-reduced-motion: reduce) {
          .hiilbox-donation-enter,
          .hiilbox-donation-glow {
            animation: none;
          }
        }
      `}</style>

      {/* MAIN INLINE VIEW: 5 visible rows (5 x 72px = 360px), items 6-10 inside scrollbar */}
      {!isMobileMode && (
        <>
          <div className="mb-4 flex items-center gap-3">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E6F6ED] dark:bg-[#01A14B]/20 text-[#01A14B]">
              <Icon icon="tabler:trending-up" className="text-2xl" />
              <span
                title="Live updates active"
                className="absolute -right-0.5 -top-0.5 flex h-3 w-3 items-center justify-center"
              >
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#01A14B]/60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#01A14B]" />
              </span>
            </div>
            <p className="text-base font-bold text-[#111c2d] dark:text-white">
              {feed.loading && feed.donationCount === 0
                ? "Loading donations..."
                : `${feed.donationCount.toLocaleString()} ${
                    feed.donationCount === 1 ? "donation" : "donations"
                  }`}
            </p>
          </div>

          <div className="flex max-h-[360px] flex-col overflow-y-auto overscroll-y-contain pr-1.5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:rounded-full [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-200 dark:[&::-webkit-scrollbar-thumb]:bg-gray-700 hover:[&::-webkit-scrollbar-thumb]:bg-gray-300">
            {feed.visibleDonations.length > 0 ? (
              feed.visibleDonations.map((donation) => {
                const key = getDonationKey(donation);
                const name = donorName(donation);
                const isEntering =
                  feed.enteringKeys.has(key) ||
                  Boolean(donation.is_new_simulation);
                const isLive =
                  feed.liveArrivedKeys.has(key) ||
                  Boolean(donation.is_new_simulation);

                return (
                  <div
                    key={key}
                    className={`shrink-0 ${
                      isEntering ? "hiilbox-donation-enter" : ""
                    }`}
                  >
                    <div
                      className={`flex h-[72px] items-center gap-3.5 rounded-xl px-2 transition-colors ${
                        isEntering ? "hiilbox-donation-glow" : ""
                      }`}
                    >
                      <div
                        className={`flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-base font-bold transition-colors ${
                          isEntering
                            ? "bg-[#E6F6ED] text-[#01A14B] dark:bg-[#01A14B]/25 dark:text-[#34D399]"
                            : "bg-[#f3f5f7] text-[#111c2d] dark:bg-gray-800 dark:text-white"
                        }`}
                      >
                        {donation.is_anonymous ? (
                          <Icon
                            icon="solar:hand-heart-linear"
                            className="text-[21px]"
                          />
                        ) : (
                          name.charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col justify-center">
                        <p className="truncate text-[15px] leading-[21px] font-semibold text-[#111c2d] dark:text-white">
                          {name}
                        </p>
                        <div className="mt-0.5 flex items-center text-sm leading-[20px] text-[#5a6a85] dark:text-gray-300">
                          <span className="shrink-0 font-bold text-[#111c2d] dark:text-white">
                            {formatAmount(donation)}
                          </span>
                          <span className="mx-2 shrink-0 text-[#dfe5eb]">•</span>
                          <span className="truncate">
                            {formatTime(donation.created_at, isLive)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="py-4 text-sm text-gray-400">
                {feed.loading || feed.isCascading
                  ? "Loading donations..."
                  : "No donations yet."}
              </p>
            )}
          </div>
        </>
      )}

      {/* Full-Width 50/50 See All & See Top Buttons */}
      <div
        className={`grid w-full grid-cols-2 gap-3 ${
          isMobileMode ? "my-2" : "my-4"
        }`}
      >
        <button
          type="button"
          onClick={() => setPopupMode("newest")}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#e0e6eb] dark:border-gray-700 bg-white dark:bg-dark px-4 py-2.5 text-sm font-semibold text-[#111c2d] dark:text-white transition-colors hover:border-[#01A14B] hover:text-[#01A14B] dark:hover:border-[#01A14B] dark:hover:text-[#34D399]"
        >
          <Icon
            icon="solar:users-group-rounded-linear"
            className="h-4 w-4 shrink-0"
          />
          <span>See All</span>
        </button>

        <button
          type="button"
          onClick={() => setPopupMode("top")}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#e0e6eb] dark:border-gray-700 bg-white dark:bg-dark px-4 py-2.5 text-sm font-semibold text-[#111c2d] dark:text-white transition-colors hover:border-[#01A14B] hover:text-[#01A14B] dark:hover:border-[#01A14B] dark:hover:text-[#34D399]"
        >
          <Icon icon="solar:cup-star-linear" className="h-4 w-4 shrink-0" />
          <span>See Top</span>
        </button>
      </div>

      {mounted &&
        typeof document !== "undefined" &&
        createPortal(modalContent, document.body)}
    </div>
  );
}