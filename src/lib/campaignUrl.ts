
import { htmlToText } from "@/lib/htmlToText";

export function createCampaignSlug(title: string): string {
  return (
    htmlToText(title)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 100)
      .replace(/-+$/g, "") || "fundraiser"
  );
}

export function getCampaignUrl(
  id: number | string,
  title: string
): string {
  return `/campaign/${encodeURIComponent(
    String(id)
  )}/${encodeURIComponent(createCampaignSlug(title))}`;
}
