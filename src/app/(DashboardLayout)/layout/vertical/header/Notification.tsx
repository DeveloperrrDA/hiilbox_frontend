
"use client";

import React, {
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";
import { Icon } from "@iconify/react";
import SimpleBar from "simplebar-react";
import "simplebar-react/dist/simplebar.min.css";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { CustomizerContext } from "@/app/context/CustomizerContext";
import {
  dashboardApi,
  dashboardRows,
  currentUserId,
} from "@/lib/dashboard/api";

import {
  dashboardRole,
  savedDashboardUser,
} from "@/lib/dashboard/roles";

type Activity = {
  id: number | string;
  type?: string;
  campaign_id?: number;
  campaign_title?: string;
  created_at?: string;
  message?: string;
  description?: string;
  data?: any;
  meta?: any;
};

function getActivityVisual(activity: Activity) {
  const type = String(activity.type || "").toLowerCase();

  const campaign =
    activity.campaign_title ||
    activity.data?.campaign_title ||
    "your campaign";

  let title = String(activity.type || "Campaign activity")
    .replace(/[-_]/g, " ")
    .replace(/^./, (letter) => letter.toUpperCase());

  let message = `Activity recorded for ${campaign}.`;
  let icon = "solar:bell-bing-line-duotone";
  let color = "bg-lightprimary text-primary";

  if (
    type.includes("donation") &&
    (type.includes("completed") || type.includes("paid"))
  ) {
    title = "Donation received";
    message = `A donation was received for ${campaign}.`;
    icon = "solar:hand-money-bold-duotone";
    color = "bg-green-100 text-green-600 dark:bg-green-500/10";
  } else if (type.includes("donation")) {
    icon = "solar:hand-money-bold-duotone";
    message = `Donation activity for ${campaign}.`;
  } else if (
    type.includes("target") ||
    type.includes("goal")
  ) {
    title = "Campaign target updated";
    message = `The fundraising target for ${campaign} has changed.`;
    icon = "solar:target-bold-duotone";
    color = "bg-blue-100 text-blue-600 dark:bg-blue-500/10";
  } else if (
    type.includes("approved") ||
    type.includes("published")
  ) {
    title = type.includes("approved")
      ? "Campaign approved"
      : "Campaign published";

    message = `${campaign} has been ${
      type.includes("approved") ? "approved" : "published"
    }.`;

    icon = "solar:check-circle-bold-duotone";
    color = "bg-green-100 text-green-600 dark:bg-green-500/10";
  } else if (
    type.includes("grant") ||
    type.includes("payout") ||
    type.includes("withdrawal")
  ) {
    icon = "solar:wallet-money-bold-duotone";
    color = "bg-green-100 text-green-600 dark:bg-green-500/10";
  } else if (
    type.includes("rejected") ||
    type.includes("failed") ||
    type.includes("cancelled")
  ) {
    icon = "solar:danger-triangle-bold-duotone";
    color = "bg-red-100 text-red-600 dark:bg-red-500/10";
  } else if (type.includes("update")) {
    icon = "solar:pen-new-square-bold-duotone";
    color = "bg-blue-100 text-blue-600 dark:bg-blue-500/10";
  }

  const backendMessage = [
    activity.message,
    activity.description,
    activity.data?.message,
    activity.meta?.message,
  ].find(
    (value) =>
      typeof value === "string" && value.trim().length > 0
  );

  return {
    title,
    message: backendMessage || message,
    icon,
    color,
  };
}

function formatTime(value?: string) {
  if (!value) return "";

  const date = new Date(value.replace(" ", "T"));

  if (Number.isNaN(date.getTime())) return "";

  const seconds = Math.max(
    0,
    Math.floor((Date.now() - date.getTime()) / 1000)
  );

  if (seconds < 60) return "Just now";

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);

  if (days < 7) return `${days}d ago`;

  return date.toLocaleDateString();
}

const Messages = () => {
  const { activeDir } = useContext(CustomizerContext);

  const [activities, setActivities] = useState<Activity[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [storageKey, setStorageKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [visibleCount, setVisibleCount] = useState(10);
  const [enabled, setEnabled] = useState(false);

  const fetchActivities = useCallback(async () => {
    const userId = currentUserId();
    const role = dashboardRole(savedDashboardUser());

    if (!userId || role !== "fundraiser") {
      setEnabled(false);
      setActivities([]);
      setLoading(false);
      return;
    }

    setEnabled(true);

    try {
      const response = await dashboardApi(
        `fundraiser/${userId}/activities?page=1&per_page=50`
      );

      if (response?.success === false) {
        throw new Error("Unable to load activities.");
      }

      const rows = dashboardRows(response) as Activity[];

      setActivities(rows);
      setError("");
    } catch (err) {
      console.error("Notification fetch failed:", err);
      setError("Unable to load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const userId = currentUserId();

    if (userId) {
      const key = `hiilbox_notification_read_${userId}`;

      setStorageKey(key);

      try {
        const saved = JSON.parse(
          localStorage.getItem(key) || "[]"
        );

        setReadIds(Array.isArray(saved) ? saved : []);
      } catch {
        setReadIds([]);
      }
    }

    void fetchActivities();

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchActivities();
      }
    }, 60000);

    return () => window.clearInterval(interval);
  }, [fetchActivities]);

  const unreadCount = activities.filter(
    (activity) => !readIds.includes(String(activity.id))
  ).length;

  const markAsRead = (id: string | number) => {
    const updated = Array.from(
      new Set([...readIds, String(id)])
    );

    setReadIds(updated);

    if (storageKey) {
      localStorage.setItem(
        storageKey,
        JSON.stringify(updated)
      );
    }
  };

  const markAllAsRead = () => {
    const updated = Array.from(
      new Set([
        ...readIds,
        ...activities.map((activity) => String(activity.id)),
      ])
    );

    setReadIds(updated);

    if (storageKey) {
      localStorage.setItem(
        storageKey,
        JSON.stringify(updated)
      );
    }
  };

  return (
    <div className="relative group/menu">
      <DropdownMenu
        dir={activeDir === "rtl" ? "rtl" : "ltr"}
        onOpenChange={(open) => {
          if (open) {
            void fetchActivities();
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Notifications, ${unreadCount} unread`}
            className="relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-lightprimary hover:text-primary"
          >
            <Icon
              icon="solar:bell-bing-line-duotone"
              height={22}
            />

            {unreadCount > 0 && (
              <span className="absolute -end-1 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-error px-1 text-[10px] font-bold text-white">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="end"
          className="w-[calc(100vw-24px)] max-w-[400px] rounded-xl p-0 shadow-xl"
        >
          {/* Header */}
          <div className="border-b border-ld px-5 py-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold text-ld">
                Notifications
              </h3>

              {unreadCount > 0 && (
                <span className="rounded-full bg-lightprimary px-2.5 py-1 text-xs font-semibold text-primary">
                  {unreadCount} new
                </span>
              )}
            </div>

            <div className="mt-2 flex items-center justify-between">
              <p className="text-xs text-darklink">
                Your campaign activity
              </p>

              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllAsRead}
                  className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                >
                  Mark all as read
                </button>
              )}
            </div>
          </div>

          {/* Notification list */}
          <SimpleBar className="max-h-[420px]">
            {loading ? (
              <div className="px-5 py-12 text-center">
                <Icon
                  icon="svg-spinners:ring-resize"
                  className="mx-auto mb-3 text-2xl text-primary"
                />

                <p className="text-sm text-darklink">
                  Loading notifications...
                </p>
              </div>
            ) : error ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm text-error">
                  {error}
                </p>

                <button
                  type="button"
                  onClick={() => void fetchActivities()}
                  className="mt-3 text-sm font-semibold text-primary"
                >
                  Try again
                </button>
              </div>
            ) : activities.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-lightgray dark:bg-white/5">
                  <Icon
                    icon="solar:bell-off-line-duotone"
                    className="text-3xl text-darklink"
                  />
                </div>

                <h4 className="text-sm font-semibold text-ld">
                  No notifications yet
                </h4>

                <p className="mt-1 text-xs text-darklink">
                  {enabled
                    ? "Your campaign activities will appear here."
                    : "Campaign notifications are available for fundraisers."}
                </p>
              </div>
            ) : (
              activities
                .slice(0, visibleCount)
                .map((activity) => {
                  const visual = getActivityVisual(activity);

                  const unread = !readIds.includes(
                    String(activity.id)
                  );

                  return (
                    <button
                      type="button"
                      key={activity.id}
                      onClick={() => markAsRead(activity.id)}
                      className={`flex w-full cursor-pointer items-start gap-3 border-b border-ld px-5 py-4 text-start transition-colors hover:bg-lightgray dark:hover:bg-white/5 ${
                        unread
                          ? "bg-primary/5"
                          : "bg-transparent"
                      }`}
                    >
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${visual.color}`}
                      >
                        <Icon
                          icon={visual.icon}
                          className="text-xl"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <h5 className="text-sm font-semibold text-ld">
                          {visual.title}
                        </h5>

                        <p className="mt-1 break-words text-xs leading-relaxed text-darklink">
                          {visual.message}
                        </p>

                        <p className="mt-2 text-[11px] text-darklink">
                          {formatTime(activity.created_at)}
                        </p>
                      </div>

                      {unread && (
                        <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" />
                      )}
                    </button>
                  );
                })
            )}
          </SimpleBar>

          {/* Footer */}
          {enabled && (
            <div className="border-t border-ld px-5 py-3">
              {visibleCount < activities.length ? (
                <button
                  type="button"
                  onClick={() =>
                    setVisibleCount((count) => count + 10)
                  }
                  className="w-full py-2 text-center text-sm font-semibold text-primary hover:underline"
                >
                  View more notifications
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void fetchActivities()}
                  className="flex w-full items-center justify-center gap-2 py-2 text-sm font-semibold text-primary"
                >
                  <Icon icon="solar:refresh-linear" />
                  Refresh notifications
                </button>
              )}
            </div>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export default Messages;
