import { Highlights } from "@/app/components/front-pages/homepage/Highlights";
import MakeADifferenceCTA from "@/app/components/front-pages/MakeADifferenceCTA";
import CenteredCTA from "@/app/components/front-pages/CenteredCTA";
import MainBanner from "@/app/components/front-pages/homepage/MainBanner";
import CampaignGrid from "@/app/components/front-pages/CampaignGrid";
import CampaignGridFeatured from "@/app/components/front-pages/CampaignGridFeatured";
import HomeLayout from "@/app/frontend-pages/layout";
import type { Metadata } from "next";
import { getPublicCampaigns } from "@/lib/server/public-campaigns";

export const revalidate = 300;

const SITE_URL = "https://hiilbox.com";
const SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";
const LOGO_URL = "https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp";

// 44 chars (target: <= 60 chars)
const HOME_TITLE = "Hiilbox | Trusted Crowdfunding & Fundraising";

// 146 chars (target: 140–160 chars)
const HOME_DESCRIPTION =
  "Trusted Somali crowdfunding & Horn of Africa fundraising platform. Support health, education, and local causes with secure, transparent donations.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),

  title: {
    absolute: HOME_TITLE,
  },
  description: HOME_DESCRIPTION,

  keywords: [
    // Core & General Crowdfunding
    "crowdfunding platform",
    "online fundraising",
    "trusted crowdfunding",
    "community fundraising",
    "donate online",
    "charity fundraising",
    // Regional (Horn of Africa & East Africa)
    "Horn of Africa crowdfunding",
    "East Africa fundraising",
    "Africa crowdfunding platform",
    // Primary Target & Expanding Markets
    "Somali crowdfunding",
    "Somali fundraising platform",
    "crowdfunding Somalia",
    "crowdfunding Somaliland",
    "crowdfunding Ethiopia",
    "crowdfunding Kenya",
    "diaspora fundraising",
    "mobile money donations",
    // Brand & Categories
    "Hiilbox",
    "medical fundraising",
    "education crowdfunding",
    "emergency relief fundraising",
  ],

  applicationName: "Hiilbox",
  authors: [{ name: "Hiilbox", url: SITE_URL }],
  creator: "Hiilbox",
  publisher: "Hiilbox",
  category: "Crowdfunding & Fundraising",

  // Prevents duplicate content issues across query params / trailing slashes
  alternates: {
    canonical: SITE_URL,
  },

  // Search & tab icons (uses clean /icon.svg path so rebuild hashes don't go stale)
  icons: {
    icon: [
      {
        url: "/icon.svg",
        type: "image/svg+xml",
      },
    ],
    shortcut: ["/icon.svg"],
    apple: [
      {
        url: LOGO_URL,
      },
    ],
  },

  // Search engine crawling & rich preview permissions
  robots: {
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

  // Social media sharing (WhatsApp, Facebook, LinkedIn, Telegram, Discord)
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: SITE_URL,
    siteName: "Hiilbox",
    images: [
      {
        url: SHARE_IMAGE,
        width: 1200,
        height: 630,
        alt: "Hiilbox — Trusted Crowdfunding & Fundraising Platform",
        type: "image/webp",
      },
    ],
    locale: "en_US",
    type: "website",
  },

  // X (Twitter) card configuration
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: [SHARE_IMAGE],
  },
};

const HOME_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: "Hiilbox",
      alternateName: ["HiilBox", "Hiilbox Crowdfunding"],
      url: `${SITE_URL}/`,
      description: HOME_DESCRIPTION,
      inLanguage: "en-US",
      publisher: {
        "@id": `${SITE_URL}/#organization`,
      },
    },
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "Hiilbox",
      alternateName: "HiilBox",
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: LOGO_URL,
      },
      image: SHARE_IMAGE,
      description: HOME_DESCRIPTION,
      areaServed: [
        { "@type": "Country", name: "Somalia" },
        { "@type": "Place", name: "Horn of Africa" },
        { "@type": "Place", name: "East Africa" },
        { "@type": "Place", name: "Worldwide" },
      ],
    },
  ],
};

export default async function Home() {
  const [featuredRes, latestRes] = await Promise.all([
    getPublicCampaigns({
      page: 1,
      per_page: 15,
      status: "launched-and-beyond",
      is_featured: true,
    } as any).catch(() => null),
    getPublicCampaigns({
      page: 1,
      per_page: 9,
      status: "launched-and-beyond",
    }).catch(() => null),
  ]);

  const initialFeatured = Array.isArray(featuredRes?.data)
    ? featuredRes.data
    : undefined;
  const initialLatest = Array.isArray(latestRes?.data)
    ? latestRes.data
    : undefined;

  return (
    <HomeLayout>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(HOME_JSON_LD).replace(/</g, "\\u003c"),
        }}
      />
      <MainBanner />
      <Highlights />
      <CampaignGridFeatured initialCampaigns={initialFeatured} />
      <MakeADifferenceCTA />
      <CampaignGrid initialCampaigns={initialLatest} />
      <CenteredCTA />
    </HomeLayout>
  );
}