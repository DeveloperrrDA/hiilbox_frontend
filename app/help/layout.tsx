import type { Metadata } from "next";

const SITE_URL = "https://hiilbox.com";
const HELP_URL = `${SITE_URL}/help`;
const SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";

// 53 chars (target: <= 60 chars; absolute avoids duplicate "| Hiilbox" suffix)
const HELP_TITLE = "Hiilbox Help Center | Fundraiser, Donor & Payout FAQs";

// 158 chars (target: 140–160 chars)
const HELP_DESCRIPTION =
  "Get answers in the Hiilbox Help Center on starting a verified fundraiser, KYC checks, ZAAD, EVC Plus, eDahab, Sahal, or card donations, receipts, and payouts.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),

  title: {
    absolute: HELP_TITLE,
  },
  description: HELP_DESCRIPTION,

  keywords: [
    "Hiilbox Help Center",
    "Hiilbox FAQ",
    "Hiilbox support",
    "Somali crowdfunding help",
    "how to withdraw funds Hiilbox",
    "ZAAD EVC Plus Sahal eDahab donation help",
    "SifaloPay card donation support",
    "crowdfunding KYC verification documents",
    "anonymous donation receipt Hiilbox",
    "Hiilbox Guarantee donor protection",
  ],

  applicationName: "Hiilbox",
  authors: [{ name: "Hiilbox", url: SITE_URL }],
  creator: "Hiilbox",
  publisher: "Hiilbox",
  category: "Crowdfunding & Fundraising",

  alternates: {
    canonical: HELP_URL,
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
    title: HELP_TITLE,
    description: HELP_DESCRIPTION,
    url: HELP_URL,
    siteName: "Hiilbox",
    images: [
      {
        url: SHARE_IMAGE,
        width: 1200,
        height: 630,
        alt: "Hiilbox Help Center — Fundraiser, Donor & Payout Support",
        type: "image/webp",
      },
    ],
    locale: "en_US",
    type: "website",
  },

  twitter: {
    card: "summary_large_image",
    title: HELP_TITLE,
    description: HELP_DESCRIPTION,
    images: [SHARE_IMAGE],
  },
};

export default function HelpCenterLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}