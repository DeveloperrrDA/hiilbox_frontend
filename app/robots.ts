import type { MetadataRoute } from "next";

const SITE_URL = "https://hiilbox.com";

export default function robots(): MetadataRoute.Robots {
  // Only block the site when explicitly opted in on a staging environment.
  if (process.env.NEXT_PUBLIC_BLOCK_INDEXING === "true") {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    };
  }

  const disallowedPaths = [
    "/api/",
    "/dashboard",
    "/create-campaign",
    "/checkout",
    "/donation-success",
    "/forgot-password",
    "/reset-password",
    "/campaign-test",
  ];

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: disallowedPaths,
      },
      {
        userAgent: "Yoast-SEO-Checker",
        allow: "/",
        disallow: disallowedPaths,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}