import type { MetadataRoute } from "next";

const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://hiilbox.com"
).replace(/\/+$/, "");

export default function robots(): MetadataRoute.Robots {
  const isProduction = SITE_URL === "https://hiilbox.com";

  if (!isProduction) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    };
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/dashboard",
        "/create-campaign",
        "/checkout",
        "/donation-success",
        "/forgot-password",
        "/reset-password",
        "/login?*",
        "/signup?*",
        "/campaign-test",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}