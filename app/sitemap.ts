import type { MetadataRoute } from "next";
import { getPublicCampaigns } from "@/lib/server/public-campaigns";
import { getCampaignUrl } from "@/lib/campaignUrl";

// Keep force-dynamic on OpenNext/Cloudflare Workers so /sitemap.xml renders
// live XML at runtime without depending on R2 ISR bindings or build-time API access.
export const dynamic = "force-dynamic";

const BASE_URL = "https://hiilbox.com";
const DEFAULT_WP_ORIGIN = "https://cms.hiilbox.com";
const BLOG_DETAIL_BASE_PATH = "/blog";

const MAX_CAMPAIGN_SITEMAP_PAGES = 50; // Up to 5,000 campaigns
const MAX_BLOG_SITEMAP_PAGES = 20; // Up to 2,000 blog articles
const MEMORY_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes per Worker isolate

let cachedSitemap: { expiresAt: number; entries: MetadataRoute.Sitemap } | null =
  null;

const INDEXABLE_CAMPAIGN_STATUSES = new Set([
  "published",
  "launched",
  "active",
  "approved",
  "funded",
  "completed",
]);

interface WordPressPostSitemapRow {
  id?: number | string;
  slug?: string;
  status?: string;
  date?: string;
  date_gmt?: string;
  modified?: string;
  modified_gmt?: string;
  title?: { rendered?: string } | string;
}

function isTruthyFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "1" || normalized === "true" || normalized === "yes";
  }
  return false;
}

function parseValidDate(raw: unknown, assumeUtc = false): Date | undefined {
  if (!raw) return undefined;
  const str = String(raw).trim();
  if (!str || str.startsWith("0000-00-00")) return undefined;

  let normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;

  if (
    assumeUtc &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(normalized)
  ) {
    normalized = `${normalized}Z`;
  }

  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function resolveWordPressOrigin(): string {
  const configured = (
    process.env.WORDPRESS_API_URL ||
    process.env.NEXT_PUBLIC_WORDPRESS_API_URL ||
    process.env.WP_API_URL ||
    process.env.NEXT_PUBLIC_WP_API_URL ||
    process.env.WORDPRESS_URL ||
    process.env.NEXT_PUBLIC_WORDPRESS_URL ||
    process.env.WP_URL ||
    process.env.NEXT_PUBLIC_WP_URL ||
    process.env.CMS_URL ||
    process.env.NEXT_PUBLIC_CMS_URL ||
    DEFAULT_WP_ORIGIN
  )
    .trim()
    .replace(/\/+$/, "");

  if (!configured) return DEFAULT_WP_ORIGIN;

  return configured.includes("/wp-json")
    ? configured.replace(/\/wp-json.*$/, "")
    : configured;
}

function normalizeBlogSlug(rawSlug: unknown, fallbackTitle?: unknown): string {
  const slugCandidate = String(rawSlug ?? "").trim();
  if (slugCandidate) {
    try {
      return decodeURIComponent(slugCandidate).trim().replace(/^\/+|\/+$/g, "");
    } catch {
      return slugCandidate.replace(/^\/+|\/+$/g, "");
    }
  }

  const titleText =
    typeof fallbackTitle === "string"
      ? fallbackTitle
      : typeof (fallbackTitle as any)?.rendered === "string"
        ? (fallbackTitle as any).rendered
        : "";

  return titleText
    .replace(/<[^>]*>/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\w-]+/g, "");
}

async function fetchCampaignSitemapEntries(): Promise<{
  entries: MetadataRoute.Sitemap;
  ok: boolean;
}> {
  const campaignPages: MetadataRoute.Sitemap = [];
  const seen = new Set<number>();
  let ok = true;

  try {
    let page = 1;

    while (page <= MAX_CAMPAIGN_SITEMAP_PAGES) {
      const response: any = await getPublicCampaigns({
        page,
        per_page: 100,
        status: "launched-and-beyond",
      });

      if (!response?.success || !Array.isArray(response.data)) {
        ok = page > 1;
        console.error(
          `[sitemap] Stopping campaign pagination at page ${page}: invalid response`
        );
        break;
      }

      for (const campaign of response.data) {
        const id = Number(campaign?.id ?? 0);
        const primaryStatus = String(campaign?.status ?? "")
          .trim()
          .toLowerCase();
        const secondaryStatus = String(campaign?.secondary_status ?? "")
          .trim()
          .toLowerCase();

        if (
          !Number.isInteger(id) ||
          id <= 0 ||
          seen.has(id) ||
          isTruthyFlag(campaign?.is_hidden) ||
          isTruthyFlag(campaign?.is_trashed) ||
          isTruthyFlag(campaign?.is_deleted) ||
          secondaryStatus === "hidden" ||
          !INDEXABLE_CAMPAIGN_STATUSES.has(primaryStatus)
        ) {
          continue;
        }

        seen.add(id);

        const lastModified =
          parseValidDate(campaign?.post_modified_gmt, true) ??
          parseValidDate(
            campaign?.updated_at ??
              campaign?.modified_at ??
              campaign?.post_modified ??
              campaign?.start_date ??
              campaign?.created_at
          );

        campaignPages.push({
          url: `${BASE_URL}${getCampaignUrl(id, campaign?.title)}`,
          ...(lastModified ? { lastModified } : {}),
        });
      }

      const totalPages = Number(response?.pagination?.total_pages ?? 1);
      if (
        response.data.length === 0 ||
        !Number.isFinite(totalPages) ||
        page >= totalPages
      ) {
        break;
      }

      page += 1;
    }
  } catch (error) {
    ok = false;
    console.error("[sitemap] Failed to load dynamic campaigns:", error);
  }

  return { entries: campaignPages, ok };
}

async function fetchBlogSitemapEntries(): Promise<{
  entries: MetadataRoute.Sitemap;
  latestModified?: Date;
  ok: boolean;
}> {
  const blogPages: MetadataRoute.Sitemap = [];
  const seenSlugs = new Set<string>();
  let latestModified: Date | undefined;
  let ok = true;

  const wpOrigin = resolveWordPressOrigin();

  try {
    let page = 1;

    while (page <= MAX_BLOG_SITEMAP_PAGES) {
      const endpoint = `${wpOrigin}/wp-json/wp/v2/posts?status=publish&per_page=100&page=${page}&_fields=id,slug,status,date,date_gmt,modified,modified_gmt,title`;

      const res = await fetch(endpoint, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });

      // WordPress returns 400 rest_post_invalid_page_number if pagination goes past total pages
      if (res.status === 400 && page > 1) {
        break;
      }

      if (!res.ok) {
        ok = false;
        console.error(
          `[sitemap] Stopping blog pagination at page ${page}: HTTP ${res.status}`
        );
        break;
      }

      const rows: unknown = await res.json();
      if (!Array.isArray(rows)) {
        ok = false;
        break;
      }

      for (const rawPost of rows as WordPressPostSitemapRow[]) {
        const status = String(rawPost?.status ?? "publish")
          .trim()
          .toLowerCase();
        if (status && status !== "publish") {
          continue;
        }

        const slug = normalizeBlogSlug(rawPost?.slug, rawPost?.title);
        if (!slug) continue;

        const slugKey = slug.toLowerCase();
        if (seenSlugs.has(slugKey)) continue;
        seenSlugs.add(slugKey);

        const lastModified =
          parseValidDate(rawPost?.modified_gmt, true) ??
          parseValidDate(rawPost?.modified) ??
          parseValidDate(rawPost?.date_gmt, true) ??
          parseValidDate(rawPost?.date);

        if (
          lastModified &&
          (!latestModified || lastModified.getTime() > latestModified.getTime())
        ) {
          latestModified = lastModified;
        }

        blogPages.push({
          url: `${BASE_URL}${BLOG_DETAIL_BASE_PATH}/${encodeURIComponent(slug)}`,
          ...(lastModified ? { lastModified } : {}),
        });
      }

      const totalPagesHeader = Number(res.headers.get("x-wp-totalpages") ?? 1);
      if (
        rows.length === 0 ||
        (Number.isFinite(totalPagesHeader) && page >= totalPagesHeader)
      ) {
        break;
      }

      page += 1;
    }
  } catch (error) {
    ok = false;
    console.error("[sitemap] Failed to load dynamic blog posts:", error);
  }

  return { entries: blogPages, latestModified, ok };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = Date.now();
  if (cachedSitemap && cachedSitemap.expiresAt > now) {
    return cachedSitemap.entries;
  }

  // Fetch dynamic campaigns and published WordPress blog articles in parallel
  const [campaignResult, blogResult] = await Promise.all([
    fetchCampaignSitemapEntries(),
    fetchBlogSitemapEntries(),
  ]);

  const staticPages: MetadataRoute.Sitemap = [
    { url: BASE_URL },
    { url: `${BASE_URL}/campaigns` },
    { url: `${BASE_URL}/about` },
    { url: `${BASE_URL}/how-it-works` },
    { url: `${BASE_URL}/contact` },
    { url: `${BASE_URL}/help` },
    {
      url: `${BASE_URL}/blog`,
      ...(blogResult.latestModified
        ? { lastModified: blogResult.latestModified }
        : {}),
    },
    { url: `${BASE_URL}/privacy-policy` },
    { url: `${BASE_URL}/terms-and-conditions` },
  ];

  const entries: MetadataRoute.Sitemap = [
    ...staticPages,
    ...campaignResult.entries,
    ...blogResult.entries,
  ];

  // Only cache when both dynamic sources succeeded so a transient upstream blip isn't cached
  if (
    campaignResult.ok &&
    blogResult.ok &&
    (campaignResult.entries.length > 0 || blogResult.entries.length > 0)
  ) {
    cachedSitemap = {
      expiresAt: now + MEMORY_CACHE_TTL_MS,
      entries,
    };
  }

  return entries;
}