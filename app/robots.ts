import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/dashboard/",
        "/checkout",
        "/donation-success",
        "/reset-password",
        "/campaign-test",
      ],
    },
    sitemap: "https://hiilbox.com/sitemap.xml",
  };
}