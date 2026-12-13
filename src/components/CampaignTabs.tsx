"use client";

import { useState, useEffect } from "react";
import { Icon } from "@iconify/react";
import CampaignComments from "./CampaignComments";
import UpdateComments from "./UpdateComments";
import { htmlToText } from "@/lib/htmlToText";

export default function CampaignTabs({
  campaign,
  hideStoryTab = false,
}: {
  campaign: any;
  hideStoryTab?: boolean;
}) {
  const [activeTab, setActiveTab] = useState(hideStoryTab ? "updates" : "story");

  // Lazy-loaded updates state
  const [campaignUpdates, setCampaignUpdates] = useState<any[]>([]);
  const [loadingUpdates, setLoadingUpdates] = useState(false);
  const [hasFetchedUpdates, setHasFetchedUpdates] = useState(false);

  const [expandedUpdates, setExpandedUpdates] = useState<Record<number, boolean>>({});

  const [visibleUpdatesCount, setVisibleUpdatesCount] = useState(3);
  const visibleUpdates = campaignUpdates?.slice(0, visibleUpdatesCount) || [];
  const hasMoreUpdates = campaignUpdates?.length > visibleUpdatesCount;

  const toggleUpdateComments = (id: number) => {
    setExpandedUpdates((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Fetch updates when the tab is clicked for the first time
  useEffect(() => {
    if (activeTab === "updates" && !hasFetchedUpdates) {
      const loadUpdates = async () => {
        setLoadingUpdates(true);
        try {
          const res = await fetch(
            `/api/campaigns/updates?campaign_id=${campaign.id}&page=1&per_page=20`
          );
          if (res.ok) {
            const data: any = await res.json();
            setCampaignUpdates(data?.data || []);
          }
        } catch (error) {
          console.error("Failed to load campaign updates:", error);
        } finally {
          setLoadingUpdates(false);
          setHasFetchedUpdates(true);
        }
      };

      loadUpdates();
    }
  }, [activeTab, hasFetchedUpdates, campaign.id]);

  const mobileTabSizing = hideStoryTab
    ? "flex-1 gap-1 px-2 py-2.5 text-xs"
    : "flex-auto gap-1 px-1.5 py-2.5 text-[11.5px]";

  const getTabButtonClass = (tab: string) =>
    `flex min-w-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-xl font-semibold transition-colors shadow-elevation2 ${mobileTabSizing} sm:flex-1 sm:gap-1.5 sm:px-3 sm:py-3 sm:text-sm md:gap-2 md:px-6 md:py-4 md:text-base md:hover:bg-lightprimary ${
      activeTab === tab
        ? "bg-primary text-white shadow-elevation3 dark:bg-primary"
        : "bg-white text-dark dark:bg-dark dark:text-white"
    }`;

  const tabIconClass = "shrink-0 text-[15px] sm:text-base md:text-[22px]";

  return (
    <div className="w-full min-w-0">
      {/* --- TABS NAVIGATION (Single horizontal line on mobile & desktop) --- */}
      <div className="flex w-full flex-row flex-nowrap items-center gap-1.5 px-0.5 pb-5 pt-2 sm:gap-2.5 sm:pb-6 sm:pt-4 md:gap-4 md:pb-14">
        {!hideStoryTab && (
          <button
            type="button"
            onClick={() => setActiveTab("story")}
            className={getTabButtonClass("story")}
          >
            <Icon
              icon="material-symbols:article-outline-rounded"
              className={tabIconClass}
            />
            <span>Story</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab("updates")}
          className={getTabButtonClass("updates")}
        >
          <Icon
            icon="material-symbols:campaign-outline-rounded"
            className={tabIconClass}
          />
          <span>Updates</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("comments")}
          className={getTabButtonClass("comments")}
        >
          <Icon
            icon="material-symbols:chat-bubble-outline-rounded"
            className={tabIconClass}
          />
          <span>Comments</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("faqs")}
          className={getTabButtonClass("faqs")}
        >
          <Icon
            icon="material-symbols:help-outline-rounded"
            className={tabIconClass}
          />
          <span>FAQs</span>
        </button>
      </div>

      {/* --- TABS CONTENT --- */}
      <div className="w-full">
        {/* STORY TAB */}
        {activeTab === "story" && !hideStoryTab && (
          <div className="w-full border-t border-[#e0e6eb] pt-6 dark:border-gray-800 animate-in fade-in duration-300">
            <p className="whitespace-pre-line break-words text-base leading-8 text-[#5a6a85] dark:text-gray-400">
              {htmlToText(campaign.story) || "No story available."}
            </p>
          </div>
        )}

        {/* UPDATES TAB */}
        {activeTab === "updates" && (
          <div className="w-full animate-in fade-in duration-300">
            <div className="mb-8 flex items-center gap-3 border-t border-[#e0e6eb] pt-8 dark:border-gray-800">
              <h2 className="text-2xl font-bold text-[#111c2d] dark:text-white">
                Updates
              </h2>
              <span className="rounded bg-gray-100 px-2 py-0.5 text-sm font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                {campaignUpdates?.length || 0}
              </span>
            </div>

            {loadingUpdates ? (
              <div className="flex justify-center py-10">
                <Icon
                  icon="eos-icons:loading"
                  className="text-3xl text-[#01A14B]"
                />
              </div>
            ) : (
              <div className="space-y-12">
                {visibleUpdates.map((update) => (
                  <div
                    key={update.id}
                    className="flex w-full max-w-full flex-col"
                  >
                    <div className="mb-5 flex items-center gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
                        {update.created_by_image ? (
                          <img
                            src={update.created_by_image}
                            alt={update.created_by_name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="font-bold uppercase text-gray-500">
                            {update.created_by_name?.charAt(0) || "U"}
                          </span>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-dark dark:text-white">
                            {new Date(update.created_at).toLocaleDateString(
                              "en-US",
                              {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              }
                            )}
                          </span>
                        </div>
                        <div className="truncate text-sm text-[#5a6a85] dark:text-gray-400">
                          {update.created_by_name}{" "}
                          <span className="mx-1">•</span>{" "}
                          {update.created_by_role === "growfund_fundraiser"
                            ? "Fundraiser"
                            : update.created_by_role}
                        </div>
                      </div>
                    </div>

                    <h3 className="mb-3 break-words text-lg font-bold text-[#111c2d] dark:text-white">
                      {update.title}
                    </h3>
                    <div className="w-full text-base leading-8 text-[#5a6a85] dark:text-gray-400">
                      <p className="line-clamp-4 whitespace-pre-line break-words">
                        {update.description}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center gap-6 border-t border-gray-100 pt-4 dark:border-gray-800">
                      <button
                        type="button"
                        onClick={() => toggleUpdateComments(update.id)}
                        className="flex items-center gap-2 text-[14px] font-bold text-[#5a6a85] transition-colors hover:text-[#01A14B] dark:text-gray-400 dark:hover:text-[#01A14B]"
                      >
                        <Icon
                          icon={
                            expandedUpdates[update.id]
                              ? "solar:chat-round-line-bold"
                              : "solar:chat-round-line-duotone"
                          }
                          className="text-xl"
                        />
                        {update.comments || 0}{" "}
                        {update.comments === 1 ? "Comment" : "Comments"}
                      </button>
                    </div>

                    {expandedUpdates[update.id] && (
                      <div className="mt-4 rounded-2xl border border-gray-100 bg-gray-50 p-4 dark:border-gray-800 dark:bg-gray-800/50">
                        <UpdateComments updateId={update.id} />
                      </div>
                    )}
                  </div>
                ))}

                {(!campaignUpdates || campaignUpdates.length === 0) && (
                  <p className="pt-4 text-[#5a6a85] dark:text-gray-400">
                    No updates posted yet.
                  </p>
                )}
              </div>
            )}

            {hasMoreUpdates && (
              <div className="mt-12 flex justify-center border-t border-gray-100 pt-8 dark:border-gray-800">
                <button
                  type="button"
                  onClick={() => setVisibleUpdatesCount((prev) => prev + 5)}
                  className="flex items-center gap-2 rounded-full border border-gray-200 px-6 py-3 text-[15px] font-bold text-[#111c2d] transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-white dark:hover:bg-gray-800"
                >
                  <Icon
                    icon="solar:round-arrow-down-bold-duotone"
                    className="text-xl text-[#01A14B]"
                  />
                  Load more
                </button>
              </div>
            )}
          </div>
        )}

        {/* COMMENTS TAB */}
        {activeTab === "comments" && (
          <div className="w-full border-t border-[#e0e6eb] pt-6 dark:border-gray-800 animate-in fade-in duration-300">
            <h2 className="text-2xl font-bold text-[#111c2d] dark:text-white">
              Comments
            </h2>
            <CampaignComments campaignId={campaign.id} />
          </div>
        )}

        {/* FAQS TAB */}
        {activeTab === "faqs" && (
          <div className="w-full border-t border-[#e0e6eb] pt-6 dark:border-gray-800 animate-in fade-in duration-300">
            {campaign.faqs && campaign.faqs.length > 0 ? (
              <div className="space-y-6">
                {campaign.faqs.map(
                  (
                    faq: { question: string; answer: string },
                    index: number
                  ) => (
                    <div
                      key={index}
                      className="rounded-xl border border-gray-100 bg-gray-50 p-5 dark:border-gray-800 dark:bg-gray-800/50"
                    >
                      <h3 className="mb-2 flex items-start gap-2 text-lg font-bold text-[#111c2d] dark:text-white">
                        <Icon
                          icon="solar:question-circle-bold"
                          className="mt-1 shrink-0 text-[#01A14B]"
                        />
                        {faq.question}
                      </h3>
                      <p className="ml-7 whitespace-pre-line text-[15px] leading-relaxed text-[#5a6a85] dark:text-gray-300">
                        {faq.answer}
                      </p>
                    </div>
                  )
                )}
              </div>
            ) : (
              <p className="text-[#5a6a85] dark:text-gray-400">
                No frequently asked questions available for this campaign.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}