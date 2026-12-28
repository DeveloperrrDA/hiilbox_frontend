import Link from "next/link";
import type { Metadata } from "next";

import CampaignCategorySlider from "./CampaignCategorySlider";
import CampaignCards from "./CampaignCards";
import CampaignSortSelect from "./CampaignSortSelect";
import ThemeShell from "@/components/theme/ThemeShell";
import type { CampaignsResponse } from "@/lib/campaigns";
import { getPublicCampaigns as getCampaigns } from "@/lib/server/public-campaigns";
import { getCampaignUrl } from "@/lib/campaignUrl";

const SITE_URL = "https://hiilbox.com";
const CAMPAIGNS_URL = `${SITE_URL}/campaigns`;
const SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";

const campaignCategories = [
  { label: "All", slug: "" },
  { label: "Masjid", slug: "masjid" },
  { label: "Orphans", slug: "orphans" },
  { label: "Community", slug: "community" },
  { label: "Education", slug: "education" },
  { label: "Health", slug: "health" },
  { label: "Water", slug: "water" },
  { label: "Shelter", slug: "shelter" },
  { label: "Food Aid", slug: "food-aid" },
  { label: "Emergency Relief", slug: "emergency" },
  { label: "Humanitarian", slug: "humanitarian" },
  { label: "Non-profit", slug: "non-profit" },
  { label: "Environment", slug: "environment" },
  { label: "Ramadan", slug: "ramadan" },
];

export async function generateMetadata({
  searchParams,
}: CampaignsPageProps): Promise<Metadata> {
  const params = await searchParams;
  const search = (params.search || "").trim();
  const category = (params.category || "").trim().toLowerCase();

  const matchedCategory = category
    ? campaignCategories.find((item) => item.slug === category)
    : undefined;

  const isUnknownCategory = Boolean(category && !matchedCategory);
  const shouldNoIndex = Boolean(search || isUnknownCategory);

  // Consolidate ?sort= and ?page= variations onto the clean base or category URL
  const canonicalUrl = matchedCategory
    ? `${CAMPAIGNS_URL}?category=${encodeURIComponent(matchedCategory.slug)}`
    : CAMPAIGNS_URL;

  const pageTitle = search
    ? `Search Results for "${search}" | Hiilbox`
    : matchedCategory
      ? `${matchedCategory.label} Crowdfunding Campaigns | Hiilbox`
      : "Explore Crowdfunding Campaigns | Hiilbox";

  const pageDescription = matchedCategory
    ? `Explore verified ${matchedCategory.label.toLowerCase()} fundraisers on Hiilbox. Support Somali, Horn of Africa, and global campaigns with secure mobile money and card donations.`
    : "Browse verified Somali, Horn of Africa, and global crowdfunding campaigns on Hiilbox. Support medical, education, water, emergency, and community causes.";

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      absolute: pageTitle,
    },
    description: pageDescription,
    ...(!shouldNoIndex
      ? {
          alternates: {
            canonical: canonicalUrl,
          },
        }
      : {}),
    robots: shouldNoIndex
      ? {
          index: false,
          follow: true,
          googleBot: {
            index: false,
            follow: true,
          },
        }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-video-preview": -1,
            "max-image-preview": "large",
            "max-snippet": -1,
          },
        },
    openGraph: {
      title: pageTitle,
      description: pageDescription,
      url: canonicalUrl,
      siteName: "Hiilbox",
      images: [
        {
          url: SHARE_IMAGE,
          width: 1200,
          height: 630,
          alt: pageTitle,
          type: "image/webp",
        },
      ],
      locale: "en_US",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: pageTitle,
      description: pageDescription,
      images: [SHARE_IMAGE],
    },
  };
}

export const dynamic = "force-dynamic";

interface CampaignsPageProps {
  searchParams: Promise<{
    page?: string;
    search?: string;
    category?: string;
    sort?: string;
  }>;
}

function campaignHref({
  page = 1,
  search = "",
  category = "",
  sort = "created_desc",
}: {
  page?: number;
  search?: string;
  category?: string;
  sort?: string;
}) {
  const params = new URLSearchParams();

  if (page > 1) params.set("page", String(page));
  if (search) params.set("search", search);
  if (category) params.set("category", category);
  if (sort && sort !== "created_desc") params.set("sort", sort);

  const query = params.toString();

  return query ? `/campaigns?${query}` : "/campaigns";
}

export default async function CampaignsPage({
  searchParams,
}: CampaignsPageProps) {
  const params = await searchParams;

  const search = (params.search || "").trim();
  const category = (params.category || "").trim().toLowerCase();
  const sort = (params.sort || "created_desc").trim();

  const perPage = 100;

  const sortOptions: Record<
    string,
    { orderby: string; order: "asc" | "desc" }
  > = {
    created_asc: {
      orderby: "created_at",
      order: "asc",
    },
    created_desc: {
      orderby: "created_at",
      order: "desc",
    },
    start_asc: {
      orderby: "start_date",
      order: "asc",
    },
    start_desc: {
      orderby: "start_date",
      order: "desc",
    },
    end_asc: {
      orderby: "end_date",
      order: "asc",
    },
    end_desc: {
      orderby: "end_date",
      order: "desc",
    },
  };

  const selectedSort = sortOptions[sort] ?? sortOptions.created_desc;

  let campaigns: CampaignsResponse["data"] = [];
  let errorMessage = "";

  const MAX_FETCH_PAGES = 10;
  const seenIds = new Set<number>();

  const isHiddenFlag = (val: unknown) =>
    val === true ||
    val === 1 ||
    (typeof val === "string" &&
      ["1", "true", "yes"].includes(val.trim().toLowerCase()));

  try {
    let currentPage = 1;
    let totalPagesToFetch = 1;

    do {
      const response: any = await getCampaigns({
        page: currentPage,
        per_page: perPage,
        search: search || undefined,
        category_slug: category || undefined,
        status: "launched-and-beyond",
        orderby: selectedSort.orderby,
        order: selectedSort.order,
      });

      const rows = Array.isArray(response?.data) ? response.data : [];
      for (const item of rows) {
        const id = Number(item?.id ?? 0);
        const secondary = String(item?.secondary_status ?? "")
          .trim()
          .toLowerCase();
        if (
          id <= 0 ||
          seenIds.has(id) ||
          isHiddenFlag(item?.is_hidden) ||
          isHiddenFlag(item?.is_trashed) ||
          secondary === "hidden"
        ) {
          continue;
        }
        seenIds.add(id);
        campaigns.push(item);
      }

      const totalRecords = Number(response?.pagination?.total ?? rows.length);
      totalPagesToFetch = Math.min(
        MAX_FETCH_PAGES,
        Math.max(1, Math.ceil(totalRecords / perPage))
      );

      if (rows.length === 0) break;
      currentPage += 1;
    } while (currentPage <= totalPagesToFetch);
  } catch (error) {
    errorMessage =
      error instanceof Error ? error.message : "Unable to load campaigns.";
  }

  const total = campaigns.length;

  const activeCategory = category
    ? campaignCategories.find((item) => item.slug === category)
    : undefined;

  const canonicalListingUrl = activeCategory
    ? `${CAMPAIGNS_URL}?category=${encodeURIComponent(activeCategory.slug)}`
    : CAMPAIGNS_URL;

  const shouldRenderJsonLd =
    !search && !errorMessage && (!category || Boolean(activeCategory));

  const campaignsJsonLd = shouldRenderJsonLd
    ? {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "CollectionPage",
            "@id": `${canonicalListingUrl}#webpage`,
            url: canonicalListingUrl,
            name: activeCategory
              ? `${activeCategory.label} Crowdfunding Campaigns | Hiilbox`
              : "Explore Crowdfunding Campaigns | Hiilbox",
            description: activeCategory
              ? `Verified ${activeCategory.label.toLowerCase()} crowdfunding campaigns on Hiilbox.`
              : "Verified Somali, Horn of Africa, and global crowdfunding campaigns on Hiilbox.",
            inLanguage: "en-US",
            isPartOf: {
              "@id": `${SITE_URL}/#website`,
            },
            about: {
              "@id": `${SITE_URL}/#organization`,
            },
            breadcrumb: {
              "@id": `${canonicalListingUrl}#breadcrumb`,
            },
            ...(campaigns.length > 0
              ? {
                  mainEntity: {
                    "@id": `${canonicalListingUrl}#itemlist`,
                  },
                }
              : {}),
          },
          {
            "@type": "BreadcrumbList",
            "@id": `${canonicalListingUrl}#breadcrumb`,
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
                item: CAMPAIGNS_URL,
              },
              ...(activeCategory
                ? [
                    {
                      "@type": "ListItem",
                      position: 3,
                      name: activeCategory.label,
                      item: canonicalListingUrl,
                    },
                  ]
                : []),
            ],
          },
          ...(campaigns.length > 0
            ? [
                {
                  "@type": "ItemList",
                  "@id": `${canonicalListingUrl}#itemlist`,
                  itemListOrder: "https://schema.org/ItemListUnordered",
                  numberOfItems: total,
                  itemListElement: campaigns.slice(0, 24).map((c, idx) => ({
                    "@type": "ListItem",
                    position: idx + 1,
                    name: c.title,
                    url: `${SITE_URL}${getCampaignUrl(c.id, c.title)}`,
                  })),
                },
              ]
            : []),
        ],
      }
    : null;

  return (
    <ThemeShell>
      <main className="min-h-[70vh] bg-background text-foreground transition-colors duration-200 dark:bg-dark">
        {campaignsJsonLd && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify(campaignsJsonLd).replace(/</g, "\\u003c"),
            }}
          />
        )}

        <section className="pt-[70px] pb-12 border-b border-border bg-background dark:bg-dark">
          <div className="container-1218 pt-[70px] pb-12 text-center">
            <p className="text-sm font-bold uppercase tracking-[0.18em] text-primary dark:text-primary">
              Make an impact
            </p>

            <h1 className="mt-3 text-4xl font-bold tracking-tight text-heading sm:text-5xl">
              {activeCategory
                ? `${activeCategory.label} Crowdfunding Campaigns`
                : "Explore Verified Crowdfunding Campaigns"}
            </h1>

            <p className="mx-auto mt-4 max-w-2xl text-base leading-8 text-muted-foreground">
              {activeCategory
                ? `Discover and support verified ${activeCategory.label.toLowerCase()} fundraisers across Somali communities, the Horn of Africa, and worldwide.`
                : "Discover verified Somali, Horn of Africa, and global fundraisers—supporting medical care, education, clean water, emergency relief, and community causes."}
            </p>

            <form
              action="/campaigns"
              method="get"
              className="mx-auto mt-8 flex max-w-2xl flex-col gap-3 sm:flex-row"
            >
              <label htmlFor="campaign-search" className="sr-only">
                Search campaigns
              </label>

              <input
                id="campaign-search"
                name="search"
                type="search"
                defaultValue={search}
                placeholder="Search campaigns..."
                className="min-h-12 flex-1 rounded-xl border border-border bg-card px-4 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 sm:text-sm"
              />

              <button
                type="submit"
                className="min-h-12 cursor-pointer rounded-xl bg-primary px-7 text-sm font-bold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Search
              </button>
            </form>
          </div>
        </section>

        <section className="container-1218 ">
          <CampaignCategorySlider
            items={campaignCategories.map((item) => ({
              label: item.label,
              href: campaignHref({ category: item.slug }),
              active: category === item.slug,
            }))}
          />

          <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold text-heading">
                {search
                  ? `Results for “${search}”`
                  : activeCategory
                    ? `${activeCategory.label} campaigns`
                    : "All campaigns"}
              </h2>

              {!errorMessage && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {total === 1
                    ? "1 campaign"
                    : `${total.toLocaleString()} campaigns`}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
              <CampaignSortSelect
                sort={sort}
                search={search}
                category={category}
              />
            </div>
          </div>

          {errorMessage ? (
            <div className="rounded-2xl border border-error/35 bg-card p-8 text-center shadow-[0_2px_10px_var(--color-shadow-light)]">
              <h3 className="text-lg font-bold text-heading">
                Campaigns could not be loaded
              </h3>

              <p className="mt-2 text-sm text-muted-foreground">
                {errorMessage}
              </p>

              <Link
                href="/campaigns"
                className="mt-5 inline-block text-sm font-bold text-link hover:underline"
              >
                Try again
              </Link>
            </div>
          ) : campaigns.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-10 text-center shadow-[0_2px_10px_var(--color-shadow-light)]">
              <h3 className="text-xl font-bold text-heading">
                No campaigns found
              </h3>

              <p className="mt-2 text-sm text-muted-foreground">
                {search
                  ? "Try a different search term or browse all active fundraisers."
                  : category
                    ? "There are no published campaigns in this category right now."
                    : "There are no published campaigns yet."}
              </p>

              {(search || category) && (
                <Link
                  href="/campaigns"
                  className="mt-5 inline-block text-sm font-bold text-link hover:underline"
                >
                  View all campaigns
                </Link>
              )}
            </div>
          ) : (
            <CampaignCards campaigns={campaigns} />
          )}
        </section>
      </main>
    </ThemeShell>
  );
}