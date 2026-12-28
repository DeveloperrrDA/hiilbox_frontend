import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@iconify/react";
import ThemeShell from "@/components/theme/ThemeShell";
import MakeADifferenceCTA from "@/app/components/front-pages/MakeADifferenceCTA";
import StartCampaignButton from "@/app/components/front-pages/StartCampaignButton";

const SITE_URL = "https://hiilbox.com";
const ABOUT_PATH = "/about"; // Change to "/about-us" if your route folder is app/about-us
const ABOUT_URL = `${SITE_URL}${ABOUT_PATH}`;

const SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";
const LOGO_URL = "https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp";
const HERO_IMAGE_URL =
  "https://cms.hiilbox.com/about/Fundraising_Campaigns_in_Action_Hiilbox.webp";
const PAYMENT_FLOW_IMAGE_URL =
  "https://cms.hiilbox.com/about/secure_donation_payment_flow.png";

// 52 chars (target: <= 60 chars; absolute avoids double suffixing from layout templates)
const ABOUT_TITLE = "About Hiilbox | Trusted Somali & Global Crowdfunding";

// 152 chars (target: 140–160 chars)
const ABOUT_DESCRIPTION =
  "Learn how Hiilbox empowers Somali, Horn of Africa, and global communities to raise funds online with verified campaigns, mobile money, and card payouts.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),

  title: {
    absolute: ABOUT_TITLE,
  },
  description: ABOUT_DESCRIPTION,

  keywords: [
    "about Hiilbox",
    "Hiilbox crowdfunding",
    "Hiilbox mission",
    "trusted Somali crowdfunding platform",
    "Horn of Africa fundraising platform",
    "East Africa community crowdfunding",
    "Somalia mobile money fundraising",
    "Somaliland crowdfunding",
    "diaspora charity donations",
    "transparent online fundraising",
    "verified medical and education fundraisers",
    "humanitarian crowdfunding Africa",
  ],

  applicationName: "Hiilbox",
  authors: [{ name: "Hiilbox", url: SITE_URL }],
  creator: "Hiilbox",
  publisher: "Hiilbox",
  category: "Crowdfunding & Fundraising",

  alternates: {
    canonical: ABOUT_URL,
  },

  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: ["/icon.svg"],
    apple: [{ url: LOGO_URL }],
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
    title: ABOUT_TITLE,
    description: ABOUT_DESCRIPTION,
    url: ABOUT_URL,
    siteName: "Hiilbox",
    images: [
      {
        url: SHARE_IMAGE,
        width: 1200,
        height: 630,
        alt: "About Hiilbox — Trusted Somali & Global Crowdfunding Platform",
        type: "image/webp",
      },
      {
        url: HERO_IMAGE_URL,
        width: 1200,
        height: 900,
        alt: "Fundraising campaigns in action on the Hiilbox platform",
        type: "image/webp",
      },
    ],
    locale: "en_US",
    type: "website",
  },

  twitter: {
    card: "summary_large_image",
    title: ABOUT_TITLE,
    description: ABOUT_DESCRIPTION,
    images: [SHARE_IMAGE],
  },
};

interface TrustPillar {
  id: string;
  icon: string;
  title: string;
  description: string;
  illustration: React.ReactNode;
}

interface PaymentHighlight {
  id: string;
  icon: string;
  title: string;
  description: string;
}

interface CauseCategory {
  slug: string;
  icon: string;
  title: string;
  description: string;
  image: string;
}

// Hoisted decorative hero dot patterns (vercel-react-best-practices: rendering-hoist-jsx)
const HERO_DOTS_TOP = (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute right-[14%] top-10 z-0 hidden h-28 w-28 text-primary/30 dark:text-primary/20 md:block"
  >
    <svg width="100%" height="100%" viewBox="0 0 100 100" fill="currentColor">
      <defs>
        <pattern
          id="hiilbox-about-dots-1"
          x="0"
          y="0"
          width="20"
          height="20"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="2.5" cy="2.5" r="2.2" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#hiilbox-about-dots-1)" />
    </svg>
  </div>
);

const HERO_DOTS_BOTTOM = (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute bottom-10 left-[44%] z-0 hidden h-24 w-24 text-primary/25 dark:text-primary/15 lg:block"
  >
    <svg width="100%" height="100%" viewBox="0 0 100 100" fill="currentColor">
      <defs>
        <pattern
          id="hiilbox-about-dots-2"
          x="0"
          y="0"
          width="20"
          height="20"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="2.5" cy="2.5" r="2.2" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#hiilbox-about-dots-2)" />
    </svg>
  </div>
);

// Hoisted mini-illustrations for the 6 "Why people choose HiilBox" split cards
const TRUST_PILLARS: readonly TrustPillar[] = [
  {
    id: "global-reach",
    icon: "solar:global-bold",
    title: "Global Reach",
    description:
      "Supporters from around the world can discover and contribute to campaigns that matter to them.",
    illustration: (
      <div className="relative flex h-full w-full items-center justify-center">
        {/* Outer rotating orbit wrapper (keeps center globe upright) */}
        <div className="absolute h-20 w-20 rounded-full border border-dashed border-primary/45 motion-safe:animate-[spin_26s_linear_infinite] sm:h-24 sm:w-24" />
        <div className="relative z-10 flex h-14 w-14 items-center justify-center rounded-full border border-primary/20 bg-lightprimary sm:h-16 sm:w-16 dark:bg-primary/20">
          <Icon
            icon="solar:global-bold"
            className="text-3xl text-primary sm:text-4xl dark:text-primary"
          />
        </div>
        <span className="absolute right-1.5 top-2 z-20 flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-primary text-[10px] text-white shadow-sm">
          <Icon icon="solar:user-bold" />
        </span>
        <span className="absolute bottom-2 left-2 z-20 flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-primary/85 text-[11px] text-white shadow-sm sm:h-7 sm:w-7">
          <Icon icon="solar:user-bold" />
        </span>
        <span className="absolute left-0.5 top-1/2 z-20 flex h-4 w-4 -translate-y-1/2 items-center justify-center overflow-hidden rounded-full bg-card shadow-xs">
          <span className="flex h-full w-full items-center justify-center bg-primary/35 text-[8px] text-heading dark:bg-link dark:text-dark">
            <Icon icon="solar:user-bold" />
          </span>
        </span>
      </div>
    ),
  },
  {
    id: "trusted-platform",
    icon: "solar:shield-check-bold",
    title: "Trusted Platform",
    description:
      "We build trust through verification, transparency, accountability, and responsible fund management.",
    illustration: (
      <div className="relative flex h-full w-full items-center justify-center">
        <div className="relative z-10 flex h-20 w-16 rotate-6 flex-col justify-center rounded-xl border border-primary/25 bg-lightprimary p-2.5 shadow-xs sm:h-[88px] sm:w-[72px] dark:border-border dark:bg-surface-subtle">
          <div className="mb-2 h-1.5 w-6 rounded-full bg-primary dark:bg-link" />
          <div className="mb-1.5 h-1.5 w-full rounded-full bg-primary/30 dark:bg-white/30" />
          <div className="mb-1.5 h-1.5 w-3/4 rounded-full bg-primary/25 dark:bg-white/25" />
          <div className="h-1.5 w-5/6 rounded-full bg-primary/25 dark:bg-white/25" />
        </div>
        <div className="absolute bottom-1.5 right-0.5 z-20 flex h-10 w-10 items-center justify-center rounded-full border-[3px] border-card bg-primary text-white shadow-md sm:h-11 sm:w-11">
          <Icon icon="solar:check-read-bold" className="text-lg sm:text-xl" />
        </div>
      </div>
    ),
  },
  {
    id: "secure-donations",
    icon: "solar:lock-password-bold",
    title: "Secure Donations",
    description:
      "Modern encryption standards and licensed payment gateways help protect every contribution.",
    illustration: (
      <div className="relative flex h-full w-full items-center justify-center">
        <div className="relative z-10 flex h-20 w-[4.5rem] items-center justify-center rounded-b-xl rounded-t-full border border-primary/25 bg-lightprimary shadow-xs sm:h-[88px] sm:w-20 dark:border-border dark:bg-surface-subtle">
          <div className="absolute inset-1.5 rounded-b-lg rounded-t-full border border-white/40 bg-primary dark:border-white/15 dark:bg-primary/75" />
          <Icon
            icon="solar:check-circle-bold"
            className="relative z-10 text-2xl text-white sm:text-3xl"
          />
        </div>
        <Icon
          icon="solar:stars-bold"
          className="absolute right-1 top-2 text-base text-primary sm:text-lg dark:text-primary"
        />
        <Icon
          icon="solar:stars-bold"
          className="absolute bottom-2.5 left-1 text-sm text-primary sm:text-base dark:text-primary"
        />
      </div>
    ),
  },
  {
    id: "easy-to-use",
    icon: "solar:cursor-square-bold",
    title: "Easy to Use",
    description:
      "Designed to make starting a fundraiser, sharing your story, and donating intuitive on any device.",
    illustration: (
      <div className="relative flex h-full w-full items-center justify-center">
        <div className="relative z-10 flex h-16 w-[88px] flex-col justify-between rounded-xl border border-primary/25 bg-lightprimary p-2.5 shadow-xs sm:h-[72px] sm:w-24 dark:border-border dark:bg-surface-subtle">
          <div className="flex gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-primary dark:bg-link" />
            <span className="h-1.5 w-1.5 rounded-full bg-primary/60 dark:bg-link/60" />
            <span className="h-1.5 w-1.5 rounded-full bg-primary/35 dark:bg-link/35" />
          </div>
          <div className="space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-primary/30 dark:bg-white/40" />
            <div className="h-1.5 w-2/3 rounded-full bg-primary/20 dark:bg-white/25" />
          </div>
        </div>
        <div className="absolute bottom-2 right-3 z-20 flex h-9 w-9 items-center justify-center rounded-full border-[3px] border-card bg-primary text-white shadow-md sm:h-10 sm:w-10">
          <Icon icon="solar:add-circle-bold" className="text-base sm:text-lg" />
        </div>
        <div className="absolute bottom-0 right-0 z-30 -rotate-12 text-heading dark:text-primary">
          <Icon
            icon="solar:cursor-bold"
            className="text-2xl drop-shadow-xs sm:text-3xl"
          />
        </div>
      </div>
    ),
  },
  {
    id: "real-time-tracking",
    icon: "solar:chart-square-bold",
    title: "Real-Time Tracking",
    description:
      "Organizers and donors can follow campaign momentum, recent gifts, and progress in real time.",
    illustration: (
      <div className="relative flex h-full w-full items-center justify-center">
        <div className="relative z-10 flex h-20 w-[88px] items-end justify-center gap-1.5 overflow-hidden rounded-2xl border border-primary/25 bg-lightprimary p-2.5 sm:h-[88px] sm:w-24 dark:border-border dark:bg-surface-subtle">
          <span className="h-6 w-3 rounded-t bg-primary/40 sm:w-3.5" />
          <span className="h-10 w-3 rounded-t bg-primary/65 sm:w-3.5" />
          <span className="h-14 w-3 rounded-t bg-primary sm:w-3.5" />
        </div>
        <div className="absolute bottom-1.5 right-0 z-20 flex h-9 w-9 items-center justify-center rounded-full border-[3px] border-card bg-primary text-white shadow-md sm:h-10 sm:w-10">
          <Icon icon="solar:history-bold" className="text-base sm:text-lg" />
        </div>
      </div>
    ),
  },
  {
    id: "dedicated-support",
    icon: "solar:chat-round-dots-bold",
    title: "Dedicated Support",
    description:
      "Our support team is ready to assist organizers, beneficiaries, and donors throughout their journey.",
    illustration: (
      <div className="relative flex h-full w-full items-center justify-center">
        <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-2xl rounded-br-md border border-primary/30 bg-primary text-white shadow-md sm:h-[72px] sm:w-[72px] dark:bg-primary/75">
          <Icon icon="solar:menu-dots-bold" className="text-3xl opacity-90" />
          <div className="absolute -right-2.5 -top-2.5 flex h-9 w-9 items-center justify-center rounded-xl rounded-bl-sm border border-primary/25 bg-card text-primary shadow-md dark:border-border dark:bg-surface-subtle dark:text-primary">
            <Icon icon="solar:chat-round-dots-bold" className="text-lg" />
          </div>
        </div>
      </div>
    ),
  },
];

const PAYMENT_HIGHLIGHTS: readonly PaymentHighlight[] = [
  {
    id: "secure-payments",
    icon: "solar:shield-check-bold",
    title: "Secure Payments",
    description: "Donations processed safely with licensed payment partners.",
  },
  {
    id: "multiple-options",
    icon: "solar:card-transfer-bold",
    title: "Multiple Options",
    description: "Local mobile money and international cards supported.",
  },
  {
    id: "fund-management",
    icon: "solar:wad-of-money-bold",
    title: "Fund Management",
    description: "Transparent gross, fee, and net tracking for every campaign.",
  },
  {
    id: "easy-withdrawals",
    icon: "solar:banknote-bold",
    title: "Easy Withdrawals",
    description: "Receive payouts directly to your verified bank or wallet.",
  },
];

const CAUSE_CATEGORIES: readonly CauseCategory[] = [
  {
    slug: "health",
    icon: "solar:heart-pulse-bold",
    title: "Medical &\nHealthcare",
    description: "Support medical treatment and surgeries for families.",
    image:
      "https://cms.hiilbox.com/about/who-we-serve/medical-healthcare_causes_who-we-serve-Hiilbox.webp",
  },
  {
    slug: "education",
    icon: "solar:diploma-bold",
    title: "Education &\nScholarships",
    description:
      "Help students access quality education for a brighter future.",
    image:
      "https://cms.hiilbox.com/about/who-we-serve/education-scholarships_causes_who-we-serve-Hiilbox.webp",
  },
  {
    slug: "emergency",
    icon: "solar:danger-triangle-bold",
    title: "Emergency\nRelief",
    description:
      "Provide urgent support during droughts, floods, and crises.",
    image:
      "https://cms.hiilbox.com/about/who-we-serve/emergency-relief_causes_who-we-serve-Hiilbox.webp",
  },
  {
    slug: "humanitarian",
    icon: "solar:hand-stars-bold",
    title: "Humanitarian\nAssistance",
    description:
      "Deliver food, water, and essential aid to vulnerable communities.",
    image:
      "https://cms.hiilbox.com/about/who-we-serve/humanitarian_causes_who-we-serve-Hiilbox.webp",
  },
  {
    slug: "community",
    icon: "solar:buildings-bold",
    title: "Community\nProjects",
    description:
      "Fund local development projects that create lasting change.",
    image:
      "https://cms.hiilbox.com/about/who-we-serve/community-projects_causes_who-we-serve-Hiilbox.webp",
  },
  {
    slug: "non-profit",
    icon: "solar:hand-heart-bold",
    title: "Non-profit\nInitiatives",
    description:
      "Support verified NGOs and community organizations driving impact.",
    image:
      "https://cms.hiilbox.com/about/who-we-serve/non-profit_causes_who-we-serve-Hiilbox.webp",
  },
  {
    slug: "masjid",
    icon: "solar:moon-stars-bold",
    title: "Religious\nCauses",
    description:
      "Support mosque construction, Quran schools, and charitable giving.",
    image:
      "https://cms.hiilbox.com/about/who-we-serve/religious_causes_who-we-serve-Hiilbox.webp",
  },
  {
    slug: "environment",
    icon: "solar:leaf-bold",
    title: "Environmental",
    description:
      "Contribute to environmental protection and sustainable rural initiatives.",
    image:
      "https://cms.hiilbox.com/about/who-we-serve/environmental_causes_who-we-serve-Hiilbox.webp",
  },
];

const SUPPORTER_BADGES: readonly {
  initials: string;
  tintClass: string;
  textClass: string;
}[] = [
  {
    initials: "AH",
    tintClass: "bg-lightprimary dark:bg-primary/20",
    textClass: "text-primary dark:text-primary",
  },
  {
    initials: "MK",
    tintClass: "bg-primary/20 dark:bg-primary/30",
    textClass: "text-primary dark:text-primary",
  },
  {
    initials: "SF",
    tintClass: "bg-primary/35 dark:bg-primary/45",
    textClass: "text-heading dark:text-white",
  },
];

const ABOUT_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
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
      description: ABOUT_DESCRIPTION,
      areaServed: [
        { "@type": "Country", name: "Somalia" },
        { "@type": "Place", name: "Horn of Africa" },
        { "@type": "Place", name: "East Africa" },
        { "@type": "Place", name: "Worldwide" },
      ],
      knowsAbout: [
        "Crowdfunding",
        "Online Fundraising",
        "Mobile Money Donations",
        "Medical and Healthcare Fundraising",
        "Education and Scholarship Crowdfunding",
        "Emergency Relief and Humanitarian Aid",
        "Community Development Projects",
      ],
      // sameAs: ["https://x.com/hiilbox", "https://www.facebook.com/hiilbox"], // Uncomment with official URLs
    },
    {
      "@type": "AboutPage",
      "@id": `${ABOUT_URL}#webpage`,
      url: ABOUT_URL,
      name: ABOUT_TITLE,
      description: ABOUT_DESCRIPTION,
      inLanguage: "en-US",
      isPartOf: {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: "Hiilbox",
        url: SITE_URL,
      },
      about: {
        "@id": `${SITE_URL}/#organization`,
      },
      primaryImageOfPage: {
        "@type": "ImageObject",
        url: HERO_IMAGE_URL,
      },
      breadcrumb: {
        "@id": `${ABOUT_URL}#breadcrumb`,
      },
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${ABOUT_URL}#breadcrumb`,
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
          name: "About Us",
          item: ABOUT_URL,
        },
      ],
    },
  ],
};

export default function AboutPage() {
  return (
    <ThemeShell>
      <main className="min-h-screen w-full max-w-full overflow-x-clip bg-background text-foreground transition-colors duration-200">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(ABOUT_JSON_LD).replace(/</g, "\\u003c"),
          }}
        />
        {/* =====================================================
            1. HERO SECTION — MAIN SURFACE + RIGHT LIGHT-GREEN SHAPE
        ===================================================== */}
        <section
          aria-labelledby="about-hero-heading"
          className="relative w-full overflow-hidden bg-background py-12 sm:py-16 md:py-20 lg:py-24"
        >
          {/* Soft curved light-green backdrop shape for the right-column illustration */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 z-0 h-full w-[88%] rounded-l-[3.5rem] bg-primary/10 sm:w-[75%] sm:rounded-l-[5rem] lg:w-[54%] lg:rounded-l-[8rem] dark:bg-primary/15"
          />
          {HERO_DOTS_TOP}
          {HERO_DOTS_BOTTOM}

          <div className="relative z-10 mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12 xl:gap-16">
              {/* Left Copy Column */}
              <div className="flex min-w-0 flex-col items-start lg:col-span-5">
                <div className="mb-4 inline-flex items-center rounded-full border border-primary/30 bg-lightprimary px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-primary shadow-xs sm:mb-5 sm:text-xs dark:border-primary/35 dark:bg-primary/15 dark:text-primary">
                  <span>Crowdfunding Platform</span>
                </div>

                <h1
                  id="about-hero-heading"
                  className="text-[40px] font-black leading-[1.08] tracking-tight text-heading sm:text-[40px] md:text-[40px] lg:text-[30px] xl:text-[30px]"
                >
                  Making Fundraising{" "}
                  <span className="text-primary dark:text-primary">
                    Accessible
                  </span>
                  , Trusted, and Global
                </h1>

                <p className="mt-4 max-w-[58ch] text-[15.5px] leading-[1.68] text-muted-foreground sm:mt-5 sm:text-[17px]">
                  Hiilbox helps individuals, families, and organizations across
                  Somali communities, the Horn of Africa, and the global
                  diaspora turn challenges into opportunities—combining verified
                  campaigns, local mobile money, and international card
                  donations on one transparent platform.
                </p>

                {/* Responsive Action Buttons */}
                <div className="mt-7 flex w-full flex-col gap-3.5 sm:mt-8 sm:w-auto sm:flex-row sm:flex-wrap">
                  <StartCampaignButton
                    label="Start Your Campaign"
                    leadingIcon={null}
                    trailingIcon="solar:arrow-right-bold"
                    trailingIconClassName="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1"
                    className="group inline-flex min-h-[50px] cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-7 py-3.5 text-[15.5px] font-bold text-white shadow-lg shadow-primary/25 transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70 sm:text-base dark:shadow-none"
                  />

                  <Link
                    href="/campaigns"
                    className="group inline-flex  items-center justify-center gap-2 rounded-full border-2 border-primary bg-card px-7 py-3.5 text-base font-bold text-primary transition hover:bg-lightprimary sm:text-sm dark:bg-transparent dark:text-primary dark:hover:bg-primary/15"
                  >
                    <span>Explore Campaigns</span>
                    <Icon
                      icon="solar:arrow-right-bold"
                      className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1"
                    />
                  </Link>
                </div>
              </div>

              {/* Right Hero Illustration */}
              <div className="relative z-10 flex w-full min-w-0 justify-center lg:col-span-7 lg:justify-end">
                <img
                  src={HERO_IMAGE_URL}
                  alt="Verified Somali and global fundraising campaigns receiving community donations on Hiilbox"
                  width={680}
                  height={510}
                  fetchPriority="high"
                  decoding="async"
                  className="h-auto w-full max-w-[680px] object-contain drop-shadow-2xl transition-transform duration-500 lg:hover:-translate-y-1.5"
                />
              </div>
            </div>
          </div>
        </section>

        {/* =====================================================
            2. WHY PEOPLE CHOOSE HIILBOX — SUBTLE SURFACE SECTION
               Preserves original 6 illustrated split cards on bg-card
        ===================================================== */}
        <section
          aria-labelledby="why-choose-heading"
          className="relative w-full overflow-hidden border-t border-border bg-surface-subtle py-14 sm:py-20 lg:py-24 dark:bg-dark [content-visibility:auto] [contain-intrinsic-size:1px_820px]"
        >
          {/* Soft ambient glow accents */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary opacity-[0.07] blur-[110px] dark:opacity-20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-[420px] w-[420px] translate-x-1/2 translate-y-1/2 rounded-full bg-primary opacity-[0.09] blur-[110px] dark:opacity-10"
          />

          <div className="relative z-10 mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8">
            {/* Centered Header */}
            <div className="mx-auto mb-10 flex max-w-3xl flex-col items-center text-center sm:mb-14">
              <div className="mb-4 inline-flex items-center rounded-full border border-primary/25 bg-lightprimary px-4 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.16em] text-primary sm:px-5 sm:text-xs dark:border-primary/35 dark:bg-primary/20 dark:text-primary">
                Why people choose HiilBox
              </div>

              <h2
                id="why-choose-heading"
                className="text-[26px] font-black leading-[1.13] tracking-tight text-heading sm:text-[34px] md:text-[40px] lg:text-[44px]"
              >
                Built on trust, transparency, and{" "}
                <span className="text-primary dark:text-primary">
                  accountability
                </span>
              </h2>

              <p className="mt-4 max-w-2xl text-[15px] leading-[1.68] text-muted-foreground sm:text-[17px]">
                We are committed to creating a safe, transparent, and reliable
                crowdfunding platform that empowers communities and connects
                them with global support.
              </p>

              <div className="mt-5 h-1.5 w-10 rounded-full bg-primary" />
            </div>

            {/* 6 Illustrated Horizontal Split Cards */}
            <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
              {TRUST_PILLARS.map((pillar) => (
                <article
                  key={pillar.id}
                  className="group relative flex min-h-[206px] items-center justify-between gap-3 overflow-hidden rounded-[1.5rem] border border-border bg-card p-5 text-card-foreground shadow-[0_10px_28px_-12px_var(--color-shadow-md)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-[0_18px_36px_-12px_var(--color-shadow-lg)] sm:min-h-[224px] sm:gap-4 sm:p-6"
                >
                  {/* Left Text Column */}
                  <div className="relative z-10 min-w-0 flex-1">
                    <div className="mb-2.5 flex items-center gap-2.5 sm:gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-primary/25 bg-lightprimary text-primary sm:h-10 sm:w-10 dark:border-primary/35 dark:bg-primary/20 dark:text-primary">
                        <Icon
                          icon={pillar.icon}
                          className="text-lg sm:text-xl"
                        />
                      </span>
                      <h3 className="text-[16.5px] font-bold leading-snug text-heading sm:text-[18px]">
                        {pillar.title}
                      </h3>
                    </div>

                    <p className="text-[13.5px] leading-[1.62] text-muted-foreground sm:text-[14.5px]">
                      {pillar.description}
                    </p>
                  </div>

                  {/* Right Dedicated Illustration Stage */}
                  <div
                    aria-hidden="true"
                    className="relative z-0 flex h-[96px] w-[92px] shrink-0 items-center justify-center min-[390px]:h-[108px] min-[390px]:w-[104px] sm:h-[116px] sm:w-[114px] lg:h-[100px] lg:w-[96px] xl:h-[116px] xl:w-[114px]"
                  >
                    {pillar.illustration}
                  </div>
                </article>
              ))}
            </div>
            <div className="mx-auto mb-10 flex max-w-3xl flex-col items-center text-center sm:mb-14">
              <p className="mt-10 text-center text-sm text-muted-foreground">
                Want to see how campaign verification and withdrawals work?{" "}
                <Link
                  href="/how-it-works"
                  className="font-semibold text-primary underline-offset-4 hover:underline dark:text-primary"
                >
                  Read how Hiilbox works
                </Link>{" "}
                or{" "}
                <Link
                  href="/contact"
                  className="font-semibold text-primary underline-offset-4 hover:underline dark:text-primary"
                >
                  contact our support team
                </Link>
                .
              </p>
            </div>
          </div>
        </section>

        {/* =====================================================
            3. PAYMENT & PAYOUTS — MAIN SURFACE SECTION
        ===================================================== */}
        <section
          aria-labelledby="payments-heading"
          className="relative w-full overflow-hidden border-y border-border bg-background py-14 sm:py-20 lg:py-24 [content-visibility:auto] [contain-intrinsic-size:1px_760px]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-[440px] w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-lightprimary opacity-65 blur-[100px] dark:bg-primary/10"
          />

          <div className="relative z-10 mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8">
            <div className="mb-12 grid grid-cols-1 items-center gap-10 sm:mb-16 lg:mb-20 lg:grid-cols-12 lg:gap-14">
              {/* Left Narrative */}
              <div className="flex min-w-0 flex-col items-start lg:col-span-5">
                <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-lightprimary px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-primary sm:mb-5 sm:px-5 sm:text-xs dark:border-primary/35 dark:bg-primary/15 dark:text-primary">
                  <Icon icon="solar:wallet-bold" className="h-4 w-4" />
                  <span>Payment &amp; Payouts</span>
                </div>

                <h2
                  id="payments-heading"
                  className="text-[26px] font-black leading-[1.12] tracking-tight text-heading sm:text-[34px] md:text-[40px] lg:text-[38px] xl:text-[42px]"
                >
                  Multiple Payment Options,{" "}
                  <span className="text-primary dark:text-primary">
                    Directly to You
                  </span>
                </h2>

                <p className="mt-4 max-w-[54ch] text-[15px] leading-[1.68] text-muted-foreground sm:mt-5 sm:text-[17px]">
                  HiilBox securely receives and tracks donations across local
                  mobile money wallets and international cards, transferring net
                  collected funds directly to your verified local bank account
                  or mobile wallet when you request a withdrawal.
                </p>

                <div className="mt-7 w-full sm:w-auto">
                  <StartCampaignButton
                    label="Start a Campaign"
                    leadingIcon={null}
                    trailingIcon="solar:arrow-right-bold"
                    trailingIconClassName="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1"
                    className="group inline-flex min-h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-7 py-3.5 text-[15.5px] font-bold text-white shadow-lg shadow-primary/25 transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto sm:text-base dark:shadow-none"
                  />
                </div>

                {/* Self-contained light-green avatar badges (opaque bg-card base prevents overlap bleed) */}
                <div className="mt-7 flex items-center gap-3">
                  <div className="flex -space-x-2.5" aria-hidden="true">
                    {SUPPORTER_BADGES.map((badge) => (
                      <span
                        key={badge.initials}
                        className="relative flex h-9 w-9 overflow-hidden rounded-full border-2 border-background bg-card shadow-xs sm:h-10 sm:w-10"
                      >
                        <span
                          className={`flex h-full w-full items-center justify-center text-xs font-extrabold ${badge.tintClass} ${badge.textClass}`}
                        >
                          {badge.initials}
                        </span>
                      </span>
                    ))}
                  </div>
                  <p className="text-xs font-bold text-heading sm:text-sm">
                    Trusted by{" "}
                    <span className="text-primary dark:text-primary">
                      organizers &amp; donors
                    </span>{" "}
                    worldwide
                  </p>
                </div>
              </div>

              {/* Right Payment Flow Diagram */}
              <div className="flex w-full min-w-0 justify-center lg:col-span-7 lg:justify-end">
                <img
                  src={PAYMENT_FLOW_IMAGE_URL}
                  alt="Hiilbox secure donation and payout flow connecting mobile money wallets and bank cards to verified fundraisers"
                  width={660}
                  height={440}
                  loading="lazy"
                  decoding="async"
                  className="h-auto w-full max-w-[660px] object-contain"
                />
              </div>
            </div>

            {/* 4-Column Payment Feature Strip */}
            <div className="grid grid-cols-1 gap-4 rounded-[1.75rem] border border-border bg-surface-subtle p-5 shadow-[0_4px_20px_-10px_var(--color-shadow-light)] sm:grid-cols-2 sm:gap-6 sm:rounded-[2rem] sm:p-7 lg:grid-cols-4 dark:bg-dark">
              {PAYMENT_HIGHLIGHTS.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-3.5 p-1.5 sm:gap-4 sm:p-2"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-card shadow-xs sm:h-12 sm:w-12 dark:border-primary/25 dark:bg-primary/15">
                    <Icon
                      icon={item.icon}
                      className="text-xl text-primary sm:text-2xl dark:text-primary"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-heading sm:text-[17px]">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground sm:text-[14.5px]">
                      {item.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =====================================================
            4. OUR CATEGORIES / WHO WE SERVE — SUBTLE SURFACE SECTION
               8 horizontal split cards + circular photo + organic blob
        ===================================================== */}
        <section
          aria-labelledby="who-we-serve-heading"
          className="relative w-full overflow-hidden bg-surface-subtle py-14 sm:py-20 lg:py-24 dark:bg-dark [content-visibility:auto] [contain-intrinsic-size:1px_960px]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 h-[520px] w-[520px] -translate-y-1/2 translate-x-1/2 rounded-full bg-primary opacity-[0.06] blur-[120px] dark:opacity-15"
          />

          <div className="relative z-10 mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8">
            {/* Centered Header */}
            <div className="mx-auto mb-10 flex max-w-2xl flex-col items-center text-center sm:mb-14">
              <div className="mb-4 inline-flex items-center rounded-full border border-primary/25 bg-lightprimary px-4 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.16em] text-primary sm:px-5 sm:text-xs dark:border-primary/35 dark:bg-primary/20 dark:text-primary">
                OUR CATEGORIES
              </div>

              <h2
                id="who-we-serve-heading"
                className="text-[28px] font-black leading-[1.12] tracking-tight text-heading sm:text-[36px] md:text-[42px] lg:text-[44px]"
              >
                Who <span className="text-primary dark:text-primary">We Serve</span>
              </h2>

              <p className="mt-3.5 text-[15px] leading-[1.68] text-muted-foreground sm:text-[17px]">
                HiilBox supports a wide range of fundraising needs, connecting
                generosity to where it matters most.
              </p>

              <div className="mt-5 h-1.5 w-10 rounded-full bg-primary" />
            </div>

            {/* 8 Category Split Cards */}
            <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
              {CAUSE_CATEGORIES.map((cat) => (
                <Link
                  key={cat.slug}
                  href={`/campaigns?category=${cat.slug}`}
                  className="group relative flex min-h-[214px] items-center justify-between gap-3 overflow-hidden rounded-[1.75rem] border border-border bg-card p-5 text-card-foreground shadow-[0_10px_28px_-12px_var(--color-shadow-md)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_18px_38px_-12px_var(--color-shadow-lg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:min-h-[234px] sm:rounded-[2rem] sm:p-6"
                >
                  {/* Left Column: Icon + Title + Description + Circular Arrow */}
                  <div className="relative z-10 flex min-w-0 flex-1 flex-col justify-between self-stretch pr-1">
                    <div>
                      <div className="mb-2.5 flex items-center gap-2.5 sm:gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-primary/25 bg-lightprimary text-primary sm:h-10 sm:w-10 dark:border-primary/35 dark:bg-primary/20 dark:text-primary">
                          <Icon
                            icon={cat.icon}
                            className="text-lg sm:text-xl"
                          />
                        </span>
                        <h3 className="whitespace-pre-line text-[16.5px] font-bold leading-[1.22] text-heading transition-colors group-hover:text-primary sm:text-[18px] dark:group-hover:text-primary">
                          {cat.title}
                        </h3>
                      </div>

                      <p className="mb-4 text-[13.5px] leading-[1.6] text-muted-foreground sm:text-[14.5px]">
                        {cat.description}
                      </p>
                    </div>

                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-lightprimary text-primary transition-all duration-200 group-hover:translate-x-0.5 group-hover:bg-primary group-hover:text-white sm:h-9 sm:w-9 dark:bg-primary/15 dark:text-primary dark:group-hover:bg-primary dark:group-hover:text-white">
                      <Icon
                        icon="solar:arrow-right-bold"
                        className="text-sm sm:text-base"
                      />
                    </span>
                  </div>

                  {/* Right Column: Morphing Organic Emerald Blob + Circular Photo */}
                  <div className="relative z-0 -mr-8 flex h-[116px] w-[116px] shrink-0 items-center justify-center min-[380px]:h-[134px] min-[380px]:w-[134px] sm:-mr-9 sm:h-[152px] sm:w-[152px] lg:h-[132px] lg:w-[132px] xl:h-[156px] xl:w-[156px]">
                    <div
                      aria-hidden="true"
                      style={{
                        borderRadius: "60% 40% 30% 70% / 60% 30% 70% 40%",
                      }}
                      className="absolute inset-0 scale-110 bg-primary/15 transition-transform duration-500 group-hover:scale-125 dark:bg-primary/25"
                    />
                    <div className="relative h-full w-full overflow-hidden rounded-full border-[3px] border-card bg-lightprimary shadow-md dark:border-border">
                      <img
                        src={cat.image}
                        alt={`${cat.title.replace("\n", " ")} crowdfunding campaigns on Hiilbox`}
                        width={156}
                        height={156}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* =====================================================
            5. CLOSING CTA
        ===================================================== */}
        <div className="w-full border-t border-border bg-background">
          <MakeADifferenceCTA />
        </div>
      </main>
    </ThemeShell>
  );
}