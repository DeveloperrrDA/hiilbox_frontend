import React from "react";
import type { Metadata } from "next";
import ThemeShell from "@/components/theme/ThemeShell";
import ContactMap from "@/app/components/front-pages/contactus/ContactMap";
import ContactForm from "@/app/components/front-pages/contactus/ContactForm";
import MakeADifferenceCTA from "@/app/components/front-pages/MakeADifferenceCTA";
import FrontEndBreadcrumb from "@/app/(DashboardLayout)/layout/shared/breadcrumb/FrontBreadcrumb";

const SITE_URL = "https://hiilbox.com";
const CONTACT_URL = `${SITE_URL}/contact`;
const SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";
const LOGO_URL = "https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp";

// 53 chars (target: <= 60 chars; absolute prevents duplicate "| Hiilbox" suffix)
const CONTACT_TITLE = "Contact Hiilbox | Fundraiser, Donor & Payment Support";

// 156 chars (target: 140–160 chars)
const CONTACT_DESCRIPTION =
  "Contact Hiilbox for fundraiser KYC, donation, payment, or partnership support across Somalia, Somaliland, Ethiopia, and worldwide via phone, email, or form.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),

  title: {
    absolute: CONTACT_TITLE,
  },
  description: CONTACT_DESCRIPTION,

  keywords: [
    "contact Hiilbox",
    "Hiilbox customer support",
    "Hiilbox phone number",
    "Hiilbox email support",
    "Somali crowdfunding support",
    "Horn of Africa fundraising help",
    "fundraiser KYC verification support",
    "donation payment support Somalia",
    "crowdfunding Somaliland contact",
    "crowdfunding Ethiopia support",
  ],

  applicationName: "Hiilbox",
  authors: [{ name: "Hiilbox", url: SITE_URL }],
  creator: "Hiilbox",
  publisher: "Hiilbox",
  category: "Crowdfunding & Fundraising",

  alternates: {
    canonical: CONTACT_URL,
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
    title: CONTACT_TITLE,
    description: CONTACT_DESCRIPTION,
    url: CONTACT_URL,
    siteName: "Hiilbox",
    images: [
      {
        url: SHARE_IMAGE,
        width: 1200,
        height: 630,
        alt: "Contact Hiilbox — Fundraiser, Donor & Payment Support",
        type: "image/webp",
      },
    ],
    locale: "en_US",
    type: "website",
  },

  twitter: {
    card: "summary_large_image",
    title: CONTACT_TITLE,
    description: CONTACT_DESCRIPTION,
    images: [SHARE_IMAGE],
  },
};

const CONTACT_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "ContactPage",
      "@id": `${CONTACT_URL}#webpage`,
      url: CONTACT_URL,
      name: CONTACT_TITLE,
      description: CONTACT_DESCRIPTION,
      inLanguage: "en-US",
      isPartOf: {
        "@id": `${SITE_URL}/#website`,
      },
      about: {
        "@id": `${SITE_URL}/#organization`,
      },
      mainEntity: {
        "@id": `${SITE_URL}/#organization`,
      },
      breadcrumb: {
        "@id": `${CONTACT_URL}#breadcrumb`,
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
      email: "support@hiilbox.com",
      telephone: "+252-61-4448509",
      areaServed: [
        { "@type": "Place", name: "Somaliland" },
        { "@type": "Country", name: "Somalia" },
        { "@type": "Country", name: "Ethiopia" },
        { "@type": "Place", name: "Horn of Africa" },
        { "@type": "Place", name: "Worldwide" },
      ],
      contactPoint: [
        {
          "@type": "ContactPoint",
          contactType: "customer support",
          telephone: "+252-61-4448509",
          email: "support@hiilbox.com",
          availableLanguage: ["English", "Somali"], // Adjust if support languages differ
        },
        {
          "@type": "ContactPoint",
          contactType: "customer support",
          telephone: "+252-62-4448509",
          email: "support@hiilbox.com",
          availableLanguage: ["English", "Somali"],
        },
        {
          "@type": "ContactPoint",
          contactType: "customer support",
          telephone: "+252-63-4407015",
          email: "info@hiilbox.com",
          availableLanguage: ["English", "Somali"],
        },
      ],
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${CONTACT_URL}#breadcrumb`,
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: SITE_URL,
        },
        {
          "@type": "ListItem",
          position: 2,
          name: "Contact Us",
          item: CONTACT_URL,
        },
      ],
    },
  ],
};

export default function ContactPage() {
  return (
    <ThemeShell>
      <main className="bg-lightgray dark:bg-darkgray">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(CONTACT_JSON_LD).replace(/</g, "\\u003c"),
          }}
        />
        <FrontEndBreadcrumb
          title="Get in Touch with Hiilbox"
          link="Contact Us"
        />
        <div className="lg:pb-24 pb-12">
          <ContactMap />
          <ContactForm />
        </div>
        <MakeADifferenceCTA />
      </main>
    </ThemeShell>
  );
}