import ThemeShell from "@/components/theme/ThemeShell";
import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@iconify/react";
import BlogPost from "@/app/components/front-pages/blog/BlogPost";
import MakeADifferenceCTA from "@/app/components/front-pages/MakeADifferenceCTA";

const SITE_URL = "https://hiilbox.com";
const BLOG_URL = `${SITE_URL}/blog`;
const SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";

// 50 chars (target: <= 60 chars; absolute avoids double "| Hiilbox" suffix)
const BLOG_TITLE = "Hiilbox Blog | Fundraising Guides & Impact Stories";

// 156 chars (target: 140–160 chars)
const BLOG_DESCRIPTION =
  "Read Hiilbox fundraising guides, verified campaign stories, donor tips, and community updates across Somalia, Somaliland, the Horn of Africa, and worldwide.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),

  title: {
    absolute: BLOG_TITLE,
  },
  description: BLOG_DESCRIPTION,

  keywords: [
    "Hiilbox blog",
    "Somali crowdfunding stories",
    "Horn of Africa community impact",
    "how to raise funds online Somalia",
    "Somaliland fundraising guides",
    "mobile money crowdfunding tips",
    "diaspora charity updates",
    "verified fundraising campaigns",
    "donor transparency Africa",
    "community development stories",
  ],

  applicationName: "Hiilbox",
  authors: [{ name: "Hiilbox", url: SITE_URL }],
  creator: "Hiilbox",
  publisher: "Hiilbox",
  category: "Crowdfunding & Fundraising",

  alternates: {
    canonical: BLOG_URL,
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
    title: BLOG_TITLE,
    description: BLOG_DESCRIPTION,
    url: BLOG_URL,
    siteName: "Hiilbox",
    images: [
      {
        url: SHARE_IMAGE,
        width: 1200,
        height: 630,
        alt: "Hiilbox Blog — Fundraising Guides & Community Impact Stories",
        type: "image/webp",
      },
    ],
    locale: "en_US",
    type: "website",
  },

  twitter: {
    card: "summary_large_image",
    title: BLOG_TITLE,
    description: BLOG_DESCRIPTION,
    images: [SHARE_IMAGE],
  },
};

const BLOG_PAGE_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "CollectionPage",
      "@id": `${BLOG_URL}#webpage`,
      url: BLOG_URL,
      name: BLOG_TITLE,
      description: BLOG_DESCRIPTION,
      inLanguage: "en-US",
      isPartOf: {
        "@id": `${SITE_URL}/#website`,
      },
      about: {
        "@id": `${SITE_URL}/#organization`,
      },
      breadcrumb: {
        "@id": `${BLOG_URL}#breadcrumb`,
      },
      mainEntity: {
        "@id": `${BLOG_URL}#blog`,
      },
    },
    {
      "@type": "Blog",
      "@id": `${BLOG_URL}#blog`,
      url: BLOG_URL,
      name: "Hiilbox Blog",
      description: BLOG_DESCRIPTION,
      inLanguage: "en-US",
      publisher: {
        "@id": `${SITE_URL}/#organization`,
      },
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${BLOG_URL}#breadcrumb`,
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
          name: "Blog",
          item: BLOG_URL,
        },
      ],
    },
  ],
};

const BLOG_PAGE_JSON_LD_HTML = JSON.stringify(BLOG_PAGE_JSON_LD).replace(
  /</g,
  "\\u003c"
);

export default function BlogPage() {
  return (
    <ThemeShell>
    <div className="w-full bg-background text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: BLOG_PAGE_JSON_LD_HTML,
        }}
      />

      {/* Editorial Masthead */}
      <header className="border-b border-border bg-background px-4 pt-10 pb-10 sm:px-6 sm:pt-14 sm:pb-12 lg:pt-16 lg:pb-14">
        <div className="container-1218 mx-auto px-4 pt-10 pb-10 sm:px-6 sm:pt-14 sm:pb-12 lg:pt-16 lg:pb-14">
          <nav aria-label="Breadcrumb" className="mb-5">
            <ol className="flex items-center gap-2 text-xs sm:text-sm font-medium text-muted-foreground">
              <li>
                <Link
                  href="/"
                  className="transition-colors hover:text-primary dark:hover:text-primary"
                >
                  Home
                </Link>
              </li>
              <li aria-hidden="true" className="text-border">
                /
              </li>
              <li aria-current="page" className="font-semibold text-heading">
                Blog
              </li>
            </ol>
          </nav>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end lg:gap-12">
            <div className="lg:col-span-7">
              <h1 className="text-3xl font-extrabold leading-[1.12] tracking-tight text-heading sm:text-4xl lg:text-[44px]">
                Stories of community impact and practical fundraising
              </h1>
              <p className="mt-4 max-w-[64ch] text-[15.5px] leading-relaxed text-muted-foreground sm:text-[17px]">
                Field updates from verified campaigns, step-by-step fundraising
                guides for organizers, and transparent giving insights across
                Somalia, Somaliland, the Horn of Africa, and the global
                diaspora.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 lg:col-span-5 lg:justify-end">
              <Link
                href="/campaigns"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-full border border-border bg-surface-subtle px-4 py-2 text-xs sm:text-sm font-semibold text-heading transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary dark:bg-dark dark:hover:bg-primary/15 dark:hover:text-primary"
              >
                <Icon
                  icon="solar:compass-big-linear"
                  className="h-4 w-4 shrink-0 text-primary dark:text-primary"
                />
                <span>Browse live campaigns</span>
              </Link>
              <Link
                href="/how-it-works"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs sm:text-sm font-semibold text-foreground transition-colors hover:border-primary hover:text-primary dark:hover:text-primary"
              >
                <span>How verification works</span>
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* Journal Feed, Lead Story & Archive Grid */}
      <div className="px-4 pt-10 pb-10 sm:px-6 sm:pt-14 sm:pb-12 lg:pt-16 lg:pb-14 bg-surface-subtle dark:bg-dark">
        <BlogPost />
      </div>

      {/* Closing CTA */}
      <div className="border-t border-border bg-background">
        <MakeADifferenceCTA />
      </div>
    </div>
    </ThemeShell>
  );
}