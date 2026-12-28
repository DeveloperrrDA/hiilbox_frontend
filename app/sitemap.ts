import type { MetadataRoute } from "next";
import { getPublicCampaigns } from "@/lib/server/public-campaigns";
import { getCampaignUrl } from "@/lib/campaignUrl";

// Keep force-dynamic on OpenNext/Cloudflare Workers so /sitemap.xml renders
// live XML at runtime without depending on R2 ISR bindings or build-time API access.
export const dynamic = "force-dynamic";

const BASE_URL = "https://hiilbox.com";
const MAX_SITEMAP_PAGES = 50; // Up to 5,000 campaigns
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

function isTruthyFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "1" || normalized === "true" || normalized === "yes";
  }
  return false;
}

function parseValidDate(raw: unknown): Date | undefined {
  if (!raw) return undefined;
  const str = String(raw).trim();
  if (!str || str.startsWith("0000-00-00")) return undefined;

  const normalized =
    str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  const parsed = new Date(normalized);

  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = Date.now();
  if (cachedSitemap && cachedSitemap.expiresAt > now) {
    return cachedSitemap.entries;
  }

  const staticPages: MetadataRoute.Sitemap = [
    { url: BASE_URL },
    { url: `${BASE_URL}/campaigns` },
    { url: `${BASE_URL}/about` },
    { url: `${BASE_URL}/how-it-works` },
    { url: `${BASE_URL}/contact` },
    { url: `${BASE_URL}/help` },
    { url: `${BASE_URL}/blog` },
    { url: `${BASE_URL}/privacy-policy` },
    { url: `${BASE_URL}/terms-and-conditions` },
  ];

  const campaignPages: MetadataRoute.Sitemap = [];
  const seen = new Set<number>();

  try {
    let page = 1;

    while (page <= MAX_SITEMAP_PAGES) {
      const response: any = await getPublicCampaigns({
        page,
        per_page: 100,
        status: "launched-and-beyond",
      });

      if (!response?.success || !Array.isArray(response.data)) {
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

        const lastModified = parseValidDate(
          campaign?.updated_at ??
            campaign?.modified_at ??
            campaign?.post_modified_gmt ??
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
    console.error("[sitemap] Failed to load dynamic campaigns:", error);
  }

  const entries = [...staticPages, ...campaignPages];
  if (campaignPages.length > 0) {
    cachedSitemap = {
      expiresAt: now + MEMORY_CACHE_TTL_MS,
      entries,
    };
  }

  return entries;
}