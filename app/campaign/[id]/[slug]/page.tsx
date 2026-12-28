import Link from "next/link";
import type { Metadata } from "next";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";

import {
  createCampaignSlug,
  getCampaignUrl,
} from "@/lib/campaignUrl";
import { htmlToText } from "@/lib/htmlToText";
import { getCampaignRecentDonations } from "@/lib/campaigns";

import {
  getPublicCampaign as getCampaign,
  getPublicCampaigns as getCampaigns,
} from "@/lib/server/public-campaigns";

import ShareCampaign from "@/components/ShareCampaign";
import ThemeShell from "@/components/theme/ThemeShell";
import CampaignMediaSlider from "@/components/CampaignMediaSlider";
import CampaignRecentDonations from "@/components/CampaignRecentDonations";
import MobileStickyCTA from "@/components/MobileStickyCTA";
import CampaignCard from "@/app/components/front-pages/CampaignCard";
import CampaignTabs from "@/components/CampaignTabs";
import CampaignQuickShareModal, {
  CampaignShareButton,
} from "@/components/CampaignQuickShareModal";

interface CampaignPageProps {
  params: Promise<{
    id: string;
    slug: string;
  }>;
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}

const SITE_URL = "https://hiilbox.com";
const DEFAULT_SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";

const MAX_TITLE_LENGTH = 60;
const TITLE_SUFFIX = " - Campaign | Hiilbox"; // 21 chars: campaign + site title

const MAX_DESCRIPTION_LENGTH = 155;
const DESCRIPTION_SUFFIX = " — Support this campaign on Hiilbox."; // 36 chars

const INDEXABLE_STATUSES = new Set([
  "published",
  "launched",
  "active",
  "approved",
  "funded",
  "completed",
]);

function isTruthyFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    return ["1", "true", "yes"].includes(value.trim().toLowerCase());
  }
  return false;
}

function cleanPlainText(raw: unknown): string {
  return htmlToText(String(raw ?? ""))
    .replace(/\s+/g, " ")
    .trim();
}

function truncateAtWordBoundary(text: string, maxChars: number): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxChars) return cleaned;
  if (maxChars <= 1) return cleaned.slice(0, maxChars);

  const budget = maxChars - 1; // Reserve 1 char for "…"
  const probe = cleaned.slice(0, budget + 1);
  const lastSpace = probe.lastIndexOf(" ");

  const cut =
    lastSpace >= Math.floor(budget * 0.6)
      ? probe.slice(0, lastSpace)
      : cleaned.slice(0, budget);

  return `${cut.replace(/[\s,.;:\-–—|/!?]+$/, "")}…`;
}

function buildCampaignSeoTitle(rawTitle: unknown): string {
  let base = cleanPlainText(rawTitle) || "Fundraiser";
  if (base.toLowerCase().endsWith(" campaign") && base.length > 9) {
    base = base.slice(0, -9).replace(/[\s,.;:\-–—|/]+$/, "");
  }
  const trimmedTitle = truncateAtWordBoundary(
    base,
    MAX_TITLE_LENGTH - TITLE_SUFFIX.length
  );
  return `${trimmedTitle}${TITLE_SUFFIX}`;
}

function buildCampaignSeoDescription(
  rawTitle: unknown,
  rawSummaryOrStory: unknown
): string {
  const cleanTitle = cleanPlainText(rawTitle) || "this fundraiser";
  const cleanBody = cleanPlainText(rawSummaryOrStory);

  if (cleanBody) {
    const trimmedBody = truncateAtWordBoundary(
      cleanBody,
      MAX_DESCRIPTION_LENGTH - DESCRIPTION_SUFFIX.length
    ).replace(/\.$/, "");
    return `${trimmedBody}${DESCRIPTION_SUFFIX}`;
  }

  const prefix = "Support ";
  const tail = " campaign on Hiilbox.";
  const trimmedTitle = truncateAtWordBoundary(
    cleanTitle,
    MAX_DESCRIPTION_LENGTH - prefix.length - tail.length
  );
  return `${prefix}${trimmedTitle}${tail}`;
}

const getCachedCampaign = cache(getCampaign);

export async function generateMetadata({
  params,
}: CampaignPageProps): Promise<Metadata> {
  const { id } = await params;
  const campaignId = Number(id);

  if (
    !/^\d+$/.test(id) ||
    !Number.isSafeInteger(campaignId) ||
    campaignId <= 0
  ) {
    return {
      title: { absolute: "Campaign Not Found | Hiilbox" },
      robots: { index: false, follow: false },
    };
  }

  const response = await getCachedCampaign(campaignId);
  const campaign: any = response?.data;

  if (
    !response?.success ||
    !campaign ||
    isTruthyFlag(campaign.is_hidden) ||
    isTruthyFlag(campaign.is_trashed) ||
    String(campaign.secondary_status ?? "").trim().toLowerCase() === "hidden"
  ) {
    return {
      title: { absolute: "Campaign Not Found | Hiilbox" },
      robots: { index: false, follow: false },
    };
  }

  const plainTitle = cleanPlainText(campaign.title) || "Campaign";
  const seoTitle = buildCampaignSeoTitle(campaign.title);
  const seoDescription = buildCampaignSeoDescription(
    campaign.title,
    campaign.description || campaign.story
  );

  const canonicalUrl = `${SITE_URL}${getCampaignUrl(campaign.id, campaign.title)}`;

  const image =
    campaign.image_url ||
    campaign.images?.[0]?.url ||
    campaign.images?.[0]?.sizes?.large?.url ||
    campaign.images?.[0]?.sizes?.medium?.url ||
    DEFAULT_SHARE_IMAGE;

  const primaryStatus = String(campaign.status ?? "").trim().toLowerCase();
  const isIndexable = INDEXABLE_STATUSES.has(primaryStatus);

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      absolute: seoTitle,
    },
    description: seoDescription,

    alternates: {
      canonical: canonicalUrl,
    },

    openGraph: {
      title: seoTitle,
      description: seoDescription,
      url: canonicalUrl,
      siteName: "Hiilbox",
      locale: "en_US",
      type: "website",
      images: [
        {
          url: image,
          alt: `${plainTitle} — Campaign on Hiilbox`,
        },
      ],
    },

    twitter: {
      card: "summary_large_image",
      title: seoTitle,
      description: seoDescription,
      images: [image],
    },

    robots: isIndexable
      ? {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-video-preview": -1,
            "max-image-preview": "large",
            "max-snippet": -1,
          },
        }
      : {
          index: false,
          follow: false,
        },
  };
}

export default async function CampaignPage({
  params,
  searchParams,
}: CampaignPageProps) {
 const { id, slug } = await params;
const campaignId = Number(id);

if (
  !/^\d+$/.test(id) ||
  !Number.isSafeInteger(campaignId) ||
  campaignId <= 0
) {
  notFound();
}

  const timed = async <T,>(name: string, request: Promise<T>): Promise<T> => {
    const start = performance.now();
    try {
      return await request;
    } finally {
      console.log(
        `[CAMPAIGN PERFORMANCE] ${name}: ${Math.round(performance.now() - start)}ms`
      );
    }
  };

  // 1. Fetch core campaign and related campaigns
  const [response, relatedResult] = await Promise.all([
    timed("Campaign Details", getCachedCampaign(campaignId)),
    timed(
      "Related Campaigns",
      getCampaigns({
        page: 1,
        per_page: 24,
        status: "launched-and-beyond",
      }).catch(() => null)
    ),
  ]);

  const recentDonations: Awaited<
    ReturnType<typeof getCampaignRecentDonations>
  > = [];

  if (
    !response.success ||
    !response.data ||
    isTruthyFlag((response.data as any).is_hidden) ||
    isTruthyFlag((response.data as any).is_trashed) ||
    String((response.data as any).secondary_status ?? "")
      .trim()
      .toLowerCase() === "hidden"
  ) {
    notFound();
  }

  const campaign = response.data;

const canonicalSlug = createCampaignSlug(campaign.title);

if (
  slug !== canonicalSlug ||
  id !== String(campaign.id)
) {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(
    await searchParams
  )) {
    if (Array.isArray(value)) {
      value.forEach((item) => query.append(key, item));
    } else if (typeof value === "string") {
      query.append(key, value);
    }
  }

  const suffix = query.toString();

  permanentRedirect(
    getCampaignUrl(campaign.id, campaign.title) +
      (suffix ? `?${suffix}` : "")
  );
}

const totalDonations = Number(
  campaign.number_of_contributions ?? 0
);


  let relatedCampaigns: Awaited<ReturnType<typeof getCampaigns>>["data"] = [];
  try {
    const relatedResponse = relatedResult;
    if (relatedResponse?.success && Array.isArray(relatedResponse.data)) {
      const eligible = relatedResponse.data.filter(
        (item) =>
          item.id !== campaign.id &&
          item.id > 0 &&
          !isTruthyFlag(item.is_hidden) && !isTruthyFlag(item.is_paused) && !isTruthyFlag(item.is_ended)
      );

      relatedCampaigns = eligible
        .sort((a, b) => {
          const aMatch =
            Boolean(campaign.category) && a.category === campaign.category
              ? 1
              : 0;
          const bMatch =
            Boolean(campaign.category) && b.category === campaign.category
              ? 1
              : 0;
          return bMatch - aMatch;
        })
        .slice(0, 4);
    }
  } catch (error) {
    console.error("Unable to load related campaigns:", error);
  }

  const progress =
    campaign.goal > 0
      ? Math.min(100, Math.round((campaign.raised_amount / campaign.goal) * 100))
      : 0;

  // Desktop circular gauge math
  const size = 100;
  const strokeWidth = 8;
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - (progress / 100) * circumference;

  // Mobile circular gauge math
  const mobileSize = 62;
  const mobileStroke = 5.5;
  const mobileRadius = (mobileSize - mobileStroke) / 2;
  const mobileCircumference = mobileRadius * 2 * Math.PI;
  const mobileDashoffset =
    mobileCircumference - (progress / 100) * mobileCircumference;

  const deadline = campaign.deadline
    ? new Date(campaign.deadline).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : null;
  const fundraiserName =
    campaign.fundraiser_name?.trim() || "Anonymous fundraiser";
  const fundraiserInitial = fundraiserName.charAt(0).toUpperCase();
  const imageUrl =
    campaign.image_url ||
    campaign.images?.[0]?.url ||
    campaign.images?.[0]?.sizes?.medium?.url ||
    "";

  const canonicalUrl = `${SITE_URL}${getCampaignUrl(campaign.id, campaign.title)}`;
  const plainTitle = cleanPlainText(campaign.title) || "Campaign";
  const seoDescription = buildCampaignSeoDescription(
    campaign.title,
    campaign.description || campaign.story
  );
  const rawPublishedDate =
    (campaign as any).created_at || (campaign as any).start_date || "";
  const parsedPublished = rawPublishedDate ? new Date(rawPublishedDate) : null;
  const isoPublished =
    parsedPublished && !Number.isNaN(parsedPublished.getTime())
      ? parsedPublished.toISOString()
      : undefined;

  const campaignJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: buildCampaignSeoTitle(campaign.title),
        headline: plainTitle,
        description: seoDescription,
        inLanguage: "en-US",
        isPartOf: {
          "@id": `${SITE_URL}/#website`,
        },
        publisher: {
          "@id": `${SITE_URL}/#organization`,
        },
        ...(imageUrl
          ? {
              primaryImageOfPage: {
                "@type": "ImageObject",
                url: imageUrl,
              },
            }
          : {}),
        ...(isoPublished ? { datePublished: isoPublished } : {}),
        ...(fundraiserName && fundraiserName !== "Anonymous fundraiser"
          ? {
              author: {
                "@type": "Person",
                name: fundraiserName,
              },
            }
          : {}),
        breadcrumb: {
          "@id": `${canonicalUrl}#breadcrumb`,
        },
        potentialAction: {
          "@type": "DonateAction",
          name: `Donate to ${plainTitle}`,
          target: canonicalUrl,
          recipient: {
            "@type": "Person",
            name: fundraiserName,
          },
        },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${canonicalUrl}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: SITE_URL,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Campaigns",
            item: `${SITE_URL}/campaigns`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: plainTitle,
            item: canonicalUrl,
          },
        ],
      },
    ],
  };

  return (
    <ThemeShell>
      <main className="min-h-screen w-full max-w-full overflow-x-hidden lg:overflow-x-clip bg-white dark:bg-darkgray transition-colors duration-300">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(campaignJsonLd).replace(/</g, "\\u003c"),
          }}
        />
        {/* BACK BUTTON (Hidden on mobile so the immersive hero sits cleanly at top, visible on desktop) */}
        <div className="hidden lg:block bg-white dark:bg-darkgray">
          <div className="mx-auto max-w-[1218px] px-6 pt-5 pb-1">
            <Link
              href="/campaigns"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#5a6a85] transition-colors hover:text-[#01A14B] dark:text-gray-300"
            >
              ← Back to campaigns
            </Link>
          </div>
        </div>

        {/* MAIN CONTENT */}
        <div className="mx-auto w-full max-w-[1218px] px-0 lg:px-6 pb-10 pt-0 lg:pt-6">
          <div className="grid w-full grid-cols-1 gap-8 lg:gap-10 xl:gap-12 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-w-0 w-full max-w-full">
              {/* Desktop Authoritative Title (Mobile renders title over the immersive hero stage) */}
              <h1 className="sr-only lg:not-sr-only lg:block mb-5 text-[30px] xl:text-[34px] font-extrabold leading-[1.18] tracking-tight text-[#111c2d] dark:text-white">
              {campaign.title}
            </h1><br></br>

              {/* Full-Width Responsive Media Slider + Filmstrip Cards */}
              <div className="mb-3 w-full min-w-0 lg:mb-0">
                <CampaignMediaSlider
                  video={campaign.video}
                  images={campaign.images}
                  title={campaign.title}
                  fallbackImage={imageUrl}
                  fundraiserName={fundraiserName}
                  fundraiserInitial={fundraiserInitial}
                  totalDonations={totalDonations}
                  category={campaign.category}
                />
              </div>

              {/* Desktop Organizer + Trust & Momentum Badges Row */}
              <div className="hidden lg:block mt-6 mb-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lightprimary dark:bg-primary/20 text-sm font-extrabold text-primary">
                      {fundraiserInitial}
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
                        Organized by
                      </p>
                      <p className="text-sm font-extrabold text-[#111c2d] dark:text-white">
                        {fundraiserName}
                      </p>
                    </div>
                  </div>

                  <div className="dark:text-white">
                    <ShareCampaign title={campaign.title} />
                  </div>
                </div>

                {/* GoFundMe-Inspired Trust & Activity Strip */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1 text-xs font-bold text-[#018b41] dark:text-[#34D399]">
                    <svg
                      className="h-3.5 w-3.5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <path d="m9 12 2 2 4-4" />
                    </svg>
                    Donation protected
                  </span>

                  <span className="inline-flex items-center rounded-lg bg-gray-100 dark:bg-dark px-3 py-1 text-xs font-bold text-[#111c2d] dark:text-gray-200">
                    {totalDonations.toLocaleString()}{" "}
                    {totalDonations === 1 ? "donation" : "donations"}
                  </span>

                  {campaign.category && (
                    <span className="inline-flex items-center rounded-lg bg-gray-100 dark:bg-dark px-3 py-1 text-xs font-semibold text-[#5a6a85] dark:text-gray-300">
                      {campaign.category}
                    </span>
                  )}
                </div>
              </div>

              {/* MOBILE DONATE & STORY FLOW */}
              <div className="block lg:hidden min-w-0 w-full max-w-full px-4 sm:px-6">
                <div id="mobile-donate-section" className="pt-1">
                  {/* Circular Progress Gauge + Raised Stats */}
                  <div className="mb-5 flex items-center gap-4">
                    <div
                      className="relative flex shrink-0 items-center justify-center"
                      style={{ width: mobileSize, height: mobileSize }}
                    >
                      <svg
                        className="h-full w-full -rotate-90"
                        viewBox={`0 0 ${mobileSize} ${mobileSize}`}
                      >
                        <circle
                          className="text-gray-100 dark:text-gray-800"
                          stroke="currentColor"
                          fill="transparent"
                          strokeWidth={mobileStroke}
                          cx={mobileSize / 2}
                          cy={mobileSize / 2}
                          r={mobileRadius}
                        />
                        <circle
                          className="text-primary transition-all duration-500"
                          stroke="currentColor"
                          fill="transparent"
                          strokeWidth={mobileStroke}
                          strokeLinecap="round"
                          strokeDasharray={mobileCircumference}
                          strokeDashoffset={mobileDashoffset}
                          cx={mobileSize / 2}
                          cy={mobileSize / 2}
                          r={mobileRadius}
                        />
                      </svg>
                      <span className="absolute text-xs font-extrabold text-[#111c2d] dark:text-white">
                        {progress}%
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-1.5">
                        <span className="text-[22px] font-extrabold tracking-tight text-[#111c2d] dark:text-white">
                          ${campaign.raised_amount.toLocaleString()} raised
                        </span>
                        <span className="text-[15px] font-medium text-[#5a6a85] dark:text-gray-400">
                          of ${campaign.goal.toLocaleString()} USD
                        </span>
                      </div>
                      <p className="mt-0.5 text-[13px] font-medium text-[#5a6a85] dark:text-gray-400">
                        {totalDonations > 0
                          ? `${totalDonations.toLocaleString()} Donations`
                          : "Be the first supporter to donate"}
                      </p>
                    </div>
                  </div>

                  {/* Pill-Shaped Donate + Share Buttons */}
                  <div className="mb-6 flex gap-3">
                    <Link
                      href={`/checkout?campaign=${campaign.id}&title=${encodeURIComponent(campaign.title)}`}
                      rel="nofollow"
                      className="flex-1 rounded-full bg-primary py-3.5 text-center text-[15px] font-extrabold text-white shadow-xs transition-colors hover:bg-primary/90"
                    >
                      Donate
                    </Link>
                    <CampaignShareButton className="flex-1 cursor-pointer rounded-full bg-[#043F21] dark:bg-primary/20 py-3.5 text-center text-[15px] font-extrabold text-white dark:text-white transition-colors hover:bg-[#033019] dark:hover:bg-primary">
                      Share
                    </CampaignShareButton>
                  </div>
                </div>

                <div className="mb-8 border-t border-gray-100 dark:border-gray-800 pt-6">
                  <p className="whitespace-pre-line break-words [overflow-wrap:anywhere] text-[15px] leading-relaxed text-[#111c2d] dark:text-gray-300">
                    {htmlToText(campaign.story) ||
                      "No story available for this campaign."}
                  </p>
                </div>

                <div className="mb-8 min-w-0 max-w-full border-t border-gray-100 dark:border-gray-800 pt-6">
                  <CampaignRecentDonations
                    campaignId={campaignId}
                    initialDonations={recentDonations}
                    totalCount={totalDonations}
                  />
                </div>

                <div className="min-w-0 max-w-full overflow-x-hidden border-t border-gray-100 dark:border-gray-800 pt-6">
                  <CampaignTabs campaign={campaign} hideStoryTab={true} />
                </div>
              </div>

              <div className="hidden lg:block min-w-0 py-6">
                <CampaignTabs campaign={campaign} />
              </div>
            </div>

            {/* DESKTOP STICKY SIDEBAR */}
            <aside
              id="desktop-donate-section"
              className="hidden lg:block min-w-0"
            >
              <div className="sticky top-28 dark:bg-darkgray">
                <div className="rounded-[22px] bg-white dark:bg-dark p-6 shadow-sm border border-gray-100 dark:border-gray-800">
                  <div className="flex flex-row items-center gap-4">
                    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
                      <svg
                        className="w-full h-full transform -rotate-90"
                        viewBox={`0 0 ${size} ${size}`}
                      >
                        <circle
                          className="text-gray-100 dark:text-gray-800"
                          stroke="currentColor"
                          fill="transparent"
                          strokeWidth={strokeWidth}
                          cx={size / 2}
                          cy={size / 2}
                          r={radius}
                        />
                        <circle
                          className="text-primary"
                          stroke="currentColor"
                          fill="transparent"
                          strokeWidth={strokeWidth}
                          strokeLinecap="round"
                          strokeDasharray={circumference}
                          strokeDashoffset={strokeDashoffset}
                          cx={size / 2}
                          cy={size / 2}
                          r={radius}
                        />
                      </svg>
                      <span className="absolute text-base font-extrabold text-gray-800 dark:text-gray-200">
                        {progress}%
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xl/6 font-black tracking-tight text-[#111c2d] dark:text-white">
                        ${campaign.raised_amount.toLocaleString()} raised
                      </p>
                      <p className="mt-1 text-lg/6 font-semibold text-[#5a6a85] dark:text-gray-300">
                        of ${campaign.goal.toLocaleString()} USD
                      </p>
                      <p className="mt-1 text-sm/4 font-medium text-[#5a6a85] dark:text-gray-400">
                        {totalDonations.toLocaleString()} Donations
                      </p>
                    </div>
                  </div>

                  <Link
                    href={`/checkout?campaign=${campaign.id}&title=${encodeURIComponent(campaign.title)}`}
                    rel="nofollow"
                    className="mt-6 block w-full rounded-full bg-primary px-6 py-3.5 text-center text-base font-extrabold text-white transition-colors hover:bg-primary/90"
                  >
                    Donate now
                  </Link>
                  <CampaignShareButton className="mt-3 block w-full cursor-pointer rounded-full bg-[#043F21] dark:bg-primary/20 px-6 py-3.5 text-center text-base font-extrabold text-[#A7F3D0] dark:text-white transition-colors hover:bg-[#033019] dark:hover:bg-primary">
                    Share
                  </CampaignShareButton>

                  <CampaignRecentDonations
                    campaignId={campaignId}
                    initialDonations={recentDonations}
                    totalCount={totalDonations}
                  />

                  {deadline && (
                    <p className="mt-6 text-center text-xs font-medium text-gray-500 dark:text-gray-400">
                      Campaign ends {deadline}
                    </p>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </div>

        {relatedCampaigns.length > 0 && (
          <section className="w-full max-w-full overflow-x-hidden border-t border-[#e0e6eb] dark:border-gray-800 bg-[#FAFAFA] dark:bg-dark py-12 md:py-16">
            <div className="mx-auto max-w-[1218px] px-4 sm:px-6">
              <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-[#111c2d] dark:text-white">
                    Related Campaigns
                  </h2>
                  <p className="mt-2 text-sm text-[#5a6a85] dark:text-gray-400">
                    Discover more causes you can support.
                  </p>
                </div>
                <Link
                  href="/campaigns"
                  className="text-sm font-semibold text-primary hover:underline"
                >
                  View all campaigns →
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:gap-6 md:gap-10 sm:grid-cols-2 lg:grid-cols-4">
                {relatedCampaigns.map((item) => (
                  <CampaignCard key={item.id} campaign={item as any} />
                ))}
              </div>
            </div>
          </section>
        )}

        <CampaignQuickShareModal
          campaignId={campaign.id}
          title={campaign.title}
          fundraiserName={fundraiserName}
          imageUrl={imageUrl}
          raisedAmount={campaign.raised_amount}
          goalAmount={campaign.goal}
          progress={progress}
        />

        <MobileStickyCTA
          campaignId={campaign.id}
          title={campaign.title}
          progress={progress}
          raisedAmount={campaign.raised_amount}
          goalAmount={campaign.goal}
          lastDonationName={
            recentDonations[0]?.is_anonymous
              ? "Anonymous"
              : recentDonations[0]?.donor_name || "Anonymous"
          }
          lastDonationAmount={Number(recentDonations[0]?.amount || 0)}
        />
      </main>
    </ThemeShell>
  );
}