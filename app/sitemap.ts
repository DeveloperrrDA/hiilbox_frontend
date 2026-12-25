
import type { MetadataRoute } from "next";
import { getPublicCampaigns } from "@/lib/server/public-campaigns";
import { getCampaignUrl } from "@/lib/campaignUrl";

export const dynamic = "force-dynamic";

const BASE_URL = "https://hiilbox.com";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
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

  let page = 1;

  while (true) {
    const response = await getPublicCampaigns({
      page,
      per_page: 100,
      status: "launched-and-beyond",
    });

    if (
      !response.success ||
      !Array.isArray(response.data)
    ) {
      throw new Error("Unable to load campaign sitemap");
    }

    for (const campaign of response.data) {
      if (
        campaign.is_hidden ||
        campaign.id <= 0 ||
        seen.has(campaign.id) ||
        !["published", "funded", "completed"].includes(
          String(campaign.status).toLowerCase()
        )
      ) {
        continue;
      }

      seen.add(campaign.id);

      campaignPages.push({
        url:
          BASE_URL +
          getCampaignUrl(campaign.id, campaign.title),
      });
    }

    if (
      response.data.length === 0 ||
      page >= response.pagination.total_pages
    ) {
      break;
    }

    page++;
  }

  return [...staticPages, ...campaignPages];
}
