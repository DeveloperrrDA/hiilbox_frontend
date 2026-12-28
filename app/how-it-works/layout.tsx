import type { Metadata } from "next";

const SITE_URL = "https://hiilbox.com";
const HOW_IT_WORKS_URL = `${SITE_URL}/how-it-works`;
const SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";

// 58 chars (target: <= 60 chars; absolute avoids duplicate "| Hiilbox" suffix)
const HOW_IT_WORKS_TITLE =
  "How Hiilbox Works | Start a Verified Fundraiser in 6 Steps";

// 152 chars (target: 140–160 chars)
const HOW_IT_WORKS_DESCRIPTION =
  "See how Hiilbox works in 6 steps: launch a free fundraiser, complete KYC, accept ZAAD, EVC Plus, eDahab, Sahal, or card donations, and withdraw payouts.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),

  title: {
    absolute: HOW_IT_WORKS_TITLE,
  },
  description: HOW_IT_WORKS_DESCRIPTION,

  keywords: [
    "how Hiilbox works",
    "how to start a fundraiser in Somalia",
    "how to crowdfund in Somaliland",
    "Horn of Africa crowdfunding guide",
    "ZAAD EVC Plus eDahab Sahal donations",
    "SifaloPay card crowdfunding",
    "crowdfunding KYC verification",
    "mobile money fundraiser payout",
    "free online fundraising Africa",
    "Hiilbox fees and withdrawals",
  ],

  applicationName: "Hiilbox",
  authors: [{ name: "Hiilbox", url: SITE_URL }],
  creator: "Hiilbox",
  publisher: "Hiilbox",
  category: "Crowdfunding & Fundraising",

  alternates: {
    canonical: HOW_IT_WORKS_URL,
  },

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

  openGraph: {
    title: HOW_IT_WORKS_TITLE,
    description: HOW_IT_WORKS_DESCRIPTION,
    url: HOW_IT_WORKS_URL,
    siteName: "Hiilbox",
    images: [
      {
        url: SHARE_IMAGE,
        width: 1200,
        height: 630,
        alt: "How Hiilbox Works — Turn Your Cause into Verified Support in 6 Steps",
        type: "image/webp",
      },
    ],
    locale: "en_US",
    type: "website",
  },

  twitter: {
    card: "summary_large_image",
    title: HOW_IT_WORKS_TITLE,
    description: HOW_IT_WORKS_DESCRIPTION,
    images: [SHARE_IMAGE],
  },
};

export default function HowItWorksLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}