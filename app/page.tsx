import ClientReviews from "@/app/components/front-pages/homepage/ClientReviews";
import ContactBar from "@/app/components/front-pages/homepage/ContactBar";
import { FAQ } from "@/app/components/front-pages/homepage/FAQ";
import FeatureTabs from "@/app/components/front-pages/homepage/FeatureTabs";
import { Highlights } from "@/app/components/front-pages/homepage/Highlights";
import MakeADifferenceCTA from "@/app/components/front-pages/MakeADifferenceCTA";
import CenteredCTA from "@/app/components/front-pages/CenteredCTA";
import MainBanner from "@/app/components/front-pages/homepage/MainBanner";
import OurClients from "@/app/components/front-pages/homepage/OurClients";
import OurTeam from "@/app/components/front-pages/homepage/OurTeam";
import { Packages } from "@/app/components/front-pages/homepage/Packages";
import { PaymentOptions } from "@/app/components/front-pages/homepage/Payments";
import PurchaseTemp from "@/app/components/front-pages/homepage/PurchaseTemp";
import CampaignGrid from "@/app/components/front-pages/CampaignGrid";
import CampaignGridFeatured from "@/app/components/front-pages/CampaignGridFeatured";
import HomeLayout from "@/app/frontend-pages/layout";
import type { Metadata } from "next";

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

export default function Home() {
  return (
   <HomeLayout>
  <MainBanner />
  <Highlights />
  <CampaignGridFeatured />
  <MakeADifferenceCTA />
  <CampaignGrid />
  <CenteredCTA />
</HomeLayout>
  );
}
