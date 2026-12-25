
import { notFound, permanentRedirect } from "next/navigation";
import { getPublicCampaign } from "@/lib/server/public-campaigns";
import { getCampaignUrl } from "@/lib/campaignUrl";

interface CampaignRedirectProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}

export default async function CampaignRedirect({
  params,
  searchParams,
}: CampaignRedirectProps) {
  const { id } = await params;
  const campaignId = Number(id);

  if (
    !/^\d+$/.test(id) ||
    !Number.isSafeInteger(campaignId) ||
    campaignId <= 0
  ) {
    notFound();
  }

  const response = await getPublicCampaign(campaignId);

  if (
    !response.success ||
    !response.data ||
    response.data.is_hidden
  ) {
    notFound();
  }

  const campaign = response.data;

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
