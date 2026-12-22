import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@iconify/react";
import ThemeShell from "@/components/theme/ThemeShell";
import MakeADifferenceCTA from "@/app/components/front-pages/MakeADifferenceCTA";

export const metadata: Metadata = {
  title: "About Us | HiilBox",
  description:
    "Learn about HiilBox's mission to make fundraising accessible, trusted, and global.",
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

const HERO_IMAGE_URL =
  "https://cms.hiilbox.com/about/Fundraising_Campaigns_in_Action_Hiilbox.webp";
const PAYMENT_FLOW_IMAGE_URL =
  "https://cms.hiilbox.com/about/secure_donation_payment_flow.png";

// Hoisted decorative hero dot patterns (vercel-react-best-practices: rendering-hoist-jsx)
const HERO_DOTS_TOP = (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute right-[14%] top-10 z-0 hidden h-28 w-28 text-[#8BD3A8]/55 dark:text-[#8BD3A8]/20 md:block"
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
    className="pointer-events-none absolute bottom-10 left-[44%] z-0 hidden h-24 w-24 text-[#8BD3A8]/50 dark:text-[#8BD3A8]/15 lg:block"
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
        <div className="absolute h-20 w-20 sm:h-24 sm:w-24 rounded-full border border-dashed border-[#01A14B]/45 motion-safe:animate-[spin_26s_linear_infinite]" />
        <div className="relative z-10 flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full bg-[#E6F4EB] dark:bg-[#01A14B]/20 border border-[#01A14B]/20">
          <Icon
            icon="solar:global-bold"
            className="text-3xl sm:text-4xl text-[#01A14B] dark:text-[#6EE7B7]"
          />
        </div>
        <span className="absolute right-1.5 top-2 z-20 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white dark:border-[#121F18] bg-[#01A14B] text-[10px] text-white shadow-sm">
          <Icon icon="solar:user-bold" />
        </span>
        <span className="absolute bottom-2 left-2 z-20 flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full border-2 border-white dark:border-[#121F18] bg-[#018B41] text-[11px] text-white shadow-sm">
          <Icon icon="solar:user-bold" />
        </span>
        <span className="absolute left-0.5 top-1/2 -translate-y-1/2 z-20 flex h-4 w-4 items-center justify-center rounded-full bg-[#34D399] text-[8px] text-[#052E16] shadow-xs">
          <Icon icon="solar:user-bold" />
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
        <div className="relative z-10 flex h-20 w-16 sm:h-[88px] sm:w-[72px] rotate-6 flex-col justify-center rounded-xl border border-[#BFE4CC] bg-[#EAF6EE] p-2.5 shadow-xs dark:border-white/15 dark:bg-white/[0.07]">
          <div className="mb-2 h-1.5 w-6 rounded-full bg-[#01A14B] dark:bg-[#6EE7B7]" />
          <div className="mb-1.5 h-1.5 w-full rounded-full bg-[#01A14B]/30 dark:bg-white/30" />
          <div className="mb-1.5 h-1.5 w-3/4 rounded-full bg-[#01A14B]/25 dark:bg-white/25" />
          <div className="h-1.5 w-5/6 rounded-full bg-[#01A14B]/25 dark:bg-white/25" />
        </div>
        <div className="absolute right-0.5 bottom-1.5 z-20 flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full border-[3px] border-white bg-[#01A14B] text-white shadow-md dark:border-[#121F18]">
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
        <div className="relative z-10 flex h-20 w-[4.5rem] sm:h-[88px] sm:w-20 items-center justify-center rounded-b-xl rounded-t-full border border-[#BFE4CC] bg-[#EAF6EE] shadow-xs dark:border-white/15 dark:bg-white/[0.06]">
          <div className="absolute inset-1.5 rounded-b-lg rounded-t-full border border-white/40 bg-[#01A14B] dark:border-white/15 dark:bg-[#01A14B]/65" />
          <Icon
            icon="solar:check-circle-bold"
            className="relative z-10 text-2xl sm:text-3xl text-white"
          />
        </div>
        <Icon
          icon="solar:stars-bold"
          className="absolute right-1 top-2 text-base sm:text-lg text-[#01A14B] dark:text-[#6EE7B7]"
        />
        <Icon
          icon="solar:stars-bold"
          className="absolute bottom-2.5 left-1 text-sm sm:text-base text-[#01A14B] dark:text-[#6EE7B7]"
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
        <div className="relative z-10 flex h-16 w-[88px] sm:h-[72px] sm:w-24 flex-col justify-between rounded-xl border border-[#BFE4CC] bg-[#EAF6EE] p-2.5 shadow-xs dark:border-white/15 dark:bg-white/[0.07]">
          <div className="flex gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#01A14B] dark:bg-[#6EE7B7]" />
            <span className="h-1.5 w-1.5 rounded-full bg-[#01A14B]/60 dark:bg-[#6EE7B7]/60" />
            <span className="h-1.5 w-1.5 rounded-full bg-[#01A14B]/35 dark:bg-[#6EE7B7]/35" />
          </div>
          <div className="space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-[#01A14B]/30 dark:bg-white/40" />
            <div className="h-1.5 w-2/3 rounded-full bg-[#01A14B]/20 dark:bg-white/25" />
          </div>
        </div>
        <div className="absolute bottom-2 right-3 z-20 flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border-[3px] border-white bg-[#01A14B] text-white shadow-md dark:border-[#121F18]">
          <Icon icon="solar:add-circle-bold" className="text-base sm:text-lg" />
        </div>
        <div className="absolute bottom-0 right-0 z-30 -rotate-12 text-[#0F1F17] dark:text-[#6EE7B7]">
          <Icon
            icon="solar:cursor-bold"
            className="text-2xl sm:text-3xl drop-shadow-xs"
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
        <div className="relative z-10 flex h-20 w-[88px] sm:h-[88px] sm:w-24 items-end justify-center gap-1.5 overflow-hidden rounded-2xl border border-[#BFE4CC] bg-[#EAF6EE] p-2.5 dark:border-white/15 dark:bg-white/[0.06]">
          <span className="h-6 w-3 sm:w-3.5 rounded-t bg-[#01A14B]/40" />
          <span className="h-10 w-3 sm:w-3.5 rounded-t bg-[#01A14B]/65" />
          <span className="h-14 w-3 sm:w-3.5 rounded-t bg-[#01A14B]" />
        </div>
        <div className="absolute right-0 bottom-1.5 z-20 flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border-[3px] border-white bg-[#01A14B] text-white shadow-md dark:border-[#121F18]">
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
        <div className="relative z-10 flex h-16 w-16 sm:h-[72px] sm:w-[72px] items-center justify-center rounded-2xl rounded-br-md border border-[#01A14B]/30 bg-[#01A14B] text-white shadow-md dark:bg-[#01A14B]/60">
          <Icon icon="solar:menu-dots-bold" className="text-3xl opacity-90" />
          <div className="absolute -right-2.5 -top-2.5 flex h-9 w-9 items-center justify-center rounded-xl rounded-bl-sm border border-[#CBE8D6] bg-white text-[#01A14B] shadow-md dark:border-white/20 dark:bg-[#1A2E23] dark:text-[#6EE7B7]">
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

const SUPPORTER_BADGES: readonly { initials: string; bg: string; fg: string }[] =
  [
    { initials: "AH", bg: "bg-[#E6F4EB]", fg: "text-[#018B41]" },
    { initials: "MK", bg: "bg-[#D1FADF]", fg: "text-[#006B30]" },
    { initials: "SF", bg: "bg-[#8BD3A8]", fg: "text-[#0F1F17]" },
  ];

export default function AboutPage() {
  return (
    <ThemeShell>
      <main className="min-h-screen w-full max-w-full overflow-x-clip bg-white text-[#0F1F17] dark:bg-dark dark:text-white transition-colors duration-200">
        {/* =====================================================
            1. HERO SECTION — WHITE BG (LIGHT) / DARKGRAY (DARK)
        ===================================================== */}
        <section
          aria-labelledby="about-hero-heading"
          className="relative w-full overflow-hidden bg-white py-12 sm:py-16 md:py-20 lg:py-24 dark:bg-darkgray"
        >
          {/* Soft curved mint backdrop shape */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 z-0 h-full w-[88%] rounded-l-[3.5rem] bg-[#E6F4EB]/80 sm:w-[75%] sm:rounded-l-[5rem] lg:w-[54%] lg:rounded-l-[8rem] dark:bg-[#003D1B]/30"
          />
          {HERO_DOTS_TOP}
          {HERO_DOTS_BOTTOM}

          <div className="relative z-10 mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12 xl:gap-16">
              {/* Left Copy Column */}
              <div className="flex min-w-0 flex-col items-start lg:col-span-5">
                <div className="mb-4 sm:mb-5 inline-flex items-center rounded-full border border-[#8BD3A8]/40 bg-[#E6F4EB] px-4 py-1.5 text-[11px] sm:text-xs font-bold uppercase tracking-[0.14em] text-[#018B41] shadow-xs dark:border-[#01A14B]/30 dark:bg-[#01A14B]/15 dark:text-[#6EE7B7]">
                  <span>Crowdfunding Platform</span>
                </div>

                <h1
                  id="about-hero-heading"
                  className="text-[32px] sm:text-[42px] md:text-[48px] lg:text-[44px] xl:text-[50px] font-black leading-[1.08] tracking-tight text-[#0F1F17] dark:text-white"
                >
                  Making Fundraising{" "}
                  <span className="text-[#01A14B]">Accessible</span>, Trusted,
                  and Global
                </h1>

                <p className="mt-4 sm:mt-5 max-w-[58ch] text-[15.5px] sm:text-[17px] leading-[1.68] text-[#5B6770] dark:text-gray-300">
                  Our mission is to help people turn challenges into
                  opportunities by providing a trusted crowdfunding platform
                  where anyone can raise funds, receive donations securely, and
                  inspire support from around the world.
                </p>

                {/* Responsive Action Buttons: full-width stacked on phones, side-by-side from sm+ */}
                <div className="mt-7 sm:mt-8 flex w-full flex-col gap-3.5 sm:w-auto sm:flex-row sm:flex-wrap">
                  <Link
                    href="/signup?type=fundraiser"
                    className="group inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full bg-[#01A14B] px-7 py-3.5 text-[15.5px] sm:text-base font-bold text-white shadow-lg shadow-[#01A14B]/25 transition hover:bg-[#006B30] dark:shadow-none"
                  >
                    <span>Start Your Campaign</span>
                    <Icon
                      icon="solar:arrow-right-bold"
                      className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1"
                    />
                  </Link>

                  <Link
                    href="/campaigns"
                    className="group inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full border-2 border-[#01A14B] bg-white px-7 py-3.5 text-[15.5px] sm:text-base font-bold text-[#01A14B] transition hover:bg-[#E6F4EB] dark:bg-transparent dark:text-[#6EE7B7] dark:hover:bg-[#01A14B]/15"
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
              <div className="relative z-10 flex min-w-0 w-full justify-center lg:col-span-7 lg:justify-end">
                <img
                  src={HERO_IMAGE_URL}
                  alt="Fundraising Campaigns in Action on HiilBox"
                  fetchPriority="high"
                  decoding="async"
                  className="h-auto w-full max-w-[680px] object-contain drop-shadow-2xl transition-transform duration-500 lg:hover:-translate-y-1.5"
                />
              </div>
            </div>
          </div>
        </section>

        {/* =====================================================
            2. WHY PEOPLE CHOOSE HIILBOX — LIGHT GREY BG (LIGHT)
               Preserves original 6 illustrated split cards on white
        ===================================================== */}
        <section
          aria-labelledby="why-choose-heading"
          className="relative w-full overflow-hidden border-t border-[#EBF1ED] bg-[#F4F8F5] py-14 sm:py-20 lg:py-24 dark:border-white/5 dark:bg-dark [content-visibility:auto] [contain-intrinsic-size:1px_820px]"
        >
          {/* Soft ambient glow accents */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#01A14B] opacity-[0.07] blur-[110px] dark:opacity-20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-[420px] w-[420px] translate-x-1/2 translate-y-1/2 rounded-full bg-[#8BD3A8] opacity-[0.12] blur-[110px] dark:opacity-10"
          />

          <div className="relative z-10 mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8">
            {/* Centered Header */}
            <div className="mx-auto mb-10 sm:mb-14 flex max-w-3xl flex-col items-center text-center">
              <div className="mb-4 inline-flex items-center rounded-full border border-[#01A14B]/25 bg-[#01A14B]/10 px-4 sm:px-5 py-1.5 text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.16em] text-[#018B41] dark:border-[#01A14B]/35 dark:bg-[#01A14B]/20 dark:text-[#8BD3A8]">
                Why people choose HiilBox
              </div>

              <h2
                id="why-choose-heading"
                className="text-[26px] sm:text-[34px] md:text-[40px] lg:text-[44px] font-black leading-[1.13] tracking-tight text-[#0F1F17] dark:text-white"
              >
                Built on trust, transparency, and{" "}
                <span className="text-[#01A14B]">accountability</span>
              </h2>

              <p className="mt-4 max-w-2xl text-[15px] sm:text-[17px] leading-[1.68] text-[#5B6770] dark:text-white/70">
                We are committed to creating a safe, transparent, and reliable
                crowdfunding platform that empowers communities and connects
                them with global support.
              </p>

              <div className="mt-5 h-1.5 w-10 rounded-full bg-[#01A14B]" />
            </div>

            {/* 6 Illustrated Horizontal Split Cards (Auto-Height, Zero Overlap) */}
            <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
              {TRUST_PILLARS.map((pillar) => (
                <article
                  key={pillar.id}
                  className="group relative flex min-h-[206px] sm:min-h-[224px] items-center justify-between gap-3 sm:gap-4 overflow-hidden rounded-[1.5rem] border border-[#E1ECE4] bg-white p-5 sm:p-6 shadow-[0_10px_28px_-12px_rgba(15,31,23,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#01A14B]/45 hover:shadow-[0_18px_36px_-12px_rgba(1,161,75,0.16)] dark:border-white/10 dark:bg-white/[0.05] dark:shadow-[0_8px_32px_0_rgba(0,0,0,0.3)] dark:hover:border-white/20 dark:hover:bg-white/[0.09]"
                >
                  {/* Left Text Column */}
                  <div className="relative z-10 min-w-0 flex-1">
                    <div className="mb-2.5 flex items-center gap-2.5 sm:gap-3">
                      <span className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-[#01A14B]/25 bg-[#E6F4EB] text-[#01A14B] dark:border-[#01A14B]/35 dark:bg-[#01A14B]/20 dark:text-[#6EE7B7]">
                        <Icon
                          icon={pillar.icon}
                          className="text-lg sm:text-xl"
                        />
                      </span>
                      <h3 className="text-[16.5px] sm:text-[18px] font-bold leading-snug text-[#0F1F17] dark:text-white">
                        {pillar.title}
                      </h3>
                    </div>

                    <p className="text-[13.5px] sm:text-[14.5px] leading-[1.62] text-[#5B6770] dark:text-white/70">
                      {pillar.description}
                    </p>
                  </div>

                  {/* Right Dedicated Illustration Stage (Scales cleanly across breakpoints) */}
                  <div
                    aria-hidden="true"
                    className="relative z-0 flex h-[96px] w-[92px] min-[390px]:h-[108px] min-[390px]:w-[104px] sm:h-[116px] sm:w-[114px] lg:h-[100px] lg:w-[96px] xl:h-[116px] xl:w-[114px] shrink-0 items-center justify-center"
                  >
                    {pillar.illustration}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* =====================================================
            3. PAYMENT & PAYOUTS — WHITE BG (LIGHT)
        ===================================================== */}
        <section
          aria-labelledby="payments-heading"
          className="relative w-full overflow-hidden border-y border-[#EBF1ED] bg-white py-14 sm:py-20 lg:py-24 dark:border-gray-800 dark:bg-darkgray [content-visibility:auto] [contain-intrinsic-size:1px_760px]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-[440px] w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#E6F4EB] opacity-45 blur-[100px] dark:bg-[#01A14B]/10"
          />

          <div className="relative z-10 mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8">
            <div className="mb-12 sm:mb-16 lg:mb-20 grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-14">
              {/* Left Narrative */}
              <div className="flex min-w-0 flex-col items-start lg:col-span-5">
                <div className="mb-4 sm:mb-5 inline-flex items-center gap-2 rounded-full bg-[#E6F4EB] px-4 sm:px-5 py-1.5 text-[11px] sm:text-xs font-bold uppercase tracking-[0.12em] text-[#018B41] dark:bg-[#01A14B]/15 dark:text-[#6EE7B7]">
                  <Icon icon="solar:wallet-bold" className="h-4 w-4" />
                  <span>Payment &amp; Payouts</span>
                </div>

                <h2
                  id="payments-heading"
                  className="text-[26px] sm:text-[34px] md:text-[40px] lg:text-[38px] xl:text-[42px] font-black leading-[1.12] tracking-tight text-[#0F1F17] dark:text-white"
                >
                  Multiple Payment Options,{" "}
                  <span className="text-[#01A14B]">Directly to You</span>
                </h2>

                <p className="mt-4 sm:mt-5 max-w-[54ch] text-[15px] sm:text-[17px] leading-[1.68] text-[#5B6770] dark:text-gray-300">
                  HiilBox securely receives and tracks donations across local
                  mobile money wallets and international cards, transferring net
                  collected funds directly to your verified local bank account
                  or mobile wallet when you request a withdrawal.
                </p>

                <div className="mt-7 w-full sm:w-auto">
                  <Link
                    href="/signup?type=fundraiser"
                    className="group inline-flex min-h-[50px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#01A14B] px-7 py-3.5 text-[15.5px] sm:text-base font-bold text-white shadow-[0_8px_20px_-8px_rgba(1,161,75,0.45)] transition hover:bg-[#006B30] dark:shadow-none"
                  >
                    <span>Start a Campaign</span>
                    <Icon
                      icon="solar:arrow-right-bold"
                      className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1"
                    />
                  </Link>
                </div>

                {/* Self-contained avatar badges (no external placeholder dependency) */}
                <div className="mt-7 flex items-center gap-3">
                  <div className="flex -space-x-2.5" aria-hidden="true">
                    {SUPPORTER_BADGES.map((badge) => (
                      <span
                        key={badge.initials}
                        className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border-2 border-white dark:border-darkgray text-xs font-extrabold shadow-xs ${badge.bg} ${badge.fg}`}
                      >
                        {badge.initials}
                      </span>
                    ))}
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[#0F1F17] dark:text-white">
                    Trusted by{" "}
                    <span className="text-[#01A14B]">
                      organizers &amp; donors
                    </span>{" "}
                    worldwide
                  </p>
                </div>
              </div>

              {/* Right Payment Flow Diagram */}
              <div className="flex min-w-0 w-full justify-center lg:col-span-7 lg:justify-end">
                <img
                  src={PAYMENT_FLOW_IMAGE_URL}
                  alt="Secure Donation Payment Flow"
                  loading="lazy"
                  decoding="async"
                  className="h-auto w-full max-w-[660px] object-contain"
                />
              </div>
            </div>

            {/* 4-Column Payment Feature Strip */}
            <div className="grid grid-cols-1 gap-4 sm:gap-6 rounded-[1.75rem] sm:rounded-[2rem] border border-[#E4EEE7] bg-[#F6FAF7] p-5 sm:p-7 shadow-[0_4px_20px_-10px_rgba(0,0,0,0.04)] sm:grid-cols-2 lg:grid-cols-4 dark:border-gray-800 dark:bg-dark">
              {PAYMENT_HIGHLIGHTS.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-3.5 sm:gap-4 p-1.5 sm:p-2"
                >
                  <div className="flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-2xl bg-white shadow-xs border border-[#E2ECE5] dark:border-[#01A14B]/20 dark:bg-[#01A14B]/15">
                    <Icon
                      icon={item.icon}
                      className="text-xl sm:text-2xl text-[#01A14B] dark:text-[#6EE7B7]"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-[17px] font-bold text-[#0F1F17] dark:text-white">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-[13.5px] sm:text-[14.5px] leading-relaxed text-[#5B6770] dark:text-gray-400">
                      {item.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =====================================================
            4. OUR CATEGORIES / WHO WE SERVE — LIGHT GREY BG (LIGHT)
               Preserves original horizontal split card + circular photo
               + organic morphing blob, with zero overlap on any screen
        ===================================================== */}
        <section
          aria-labelledby="who-we-serve-heading"
          className="relative w-full overflow-hidden bg-[#F4F8F5] py-14 sm:py-20 lg:py-24 dark:bg-dark [content-visibility:auto] [contain-intrinsic-size:1px_960px]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 h-[520px] w-[520px] -translate-y-1/2 translate-x-1/2 rounded-full bg-[#01A14B] opacity-[0.06] blur-[120px] dark:opacity-15"
          />

          <div className="relative z-10 mx-auto w-full max-w-[1218px] px-4 sm:px-6 lg:px-8">
            {/* Centered Header */}
            <div className="mx-auto mb-10 sm:mb-14 flex max-w-2xl flex-col items-center text-center">
              <div className="mb-4 inline-flex items-center rounded-full border border-[#01A14B]/25 bg-[#01A14B]/10 px-4 sm:px-5 py-1.5 text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.16em] text-[#018B41] dark:border-[#01A14B]/35 dark:bg-[#01A14B]/20 dark:text-[#8BD3A8]">
                OUR CATEGORIES
              </div>

              <h2
                id="who-we-serve-heading"
                className="text-[28px] sm:text-[36px] md:text-[42px] lg:text-[44px] font-black leading-[1.12] tracking-tight text-[#0F1F17] dark:text-white"
              >
                Who <span className="text-[#01A14B]">We Serve</span>
              </h2>

              <p className="mt-3.5 text-[15px] sm:text-[17px] leading-[1.68] text-[#5B6770] dark:text-white/70">
                HiilBox supports a wide range of fundraising needs, connecting
                generosity to where it matters most.
              </p>

              <div className="mt-5 h-1.5 w-10 rounded-full bg-[#01A14B]" />
            </div>

            {/* 8 Category Split Cards (White cards on Light Grey in light mode; Glass in dark mode) */}
            <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
              {CAUSE_CATEGORIES.map((cat) => (
                <Link
                  key={cat.slug}
                  href={`/campaigns?category=${cat.slug}`}
                  className="group relative flex min-h-[214px] sm:min-h-[234px] items-center justify-between gap-3 overflow-hidden rounded-[1.75rem] sm:rounded-[2rem] border border-[#E1ECE4] bg-white p-5 sm:p-6 shadow-[0_10px_28px_-12px_rgba(15,31,23,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#01A14B]/50 hover:shadow-[0_18px_38px_-12px_rgba(1,161,75,0.16)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#01A14B] dark:border-white/10 dark:bg-white/[0.05] dark:shadow-[0_8px_32px_0_rgba(0,0,0,0.3)] dark:hover:border-white/25 dark:hover:bg-white/[0.09]"
                >
                  {/* Left Column: Icon + Title + Description + Circular Arrow */}
                  <div className="relative z-10 flex min-w-0 flex-1 flex-col justify-between self-stretch pr-1">
                    <div>
                      <div className="mb-2.5 flex items-center gap-2.5 sm:gap-3">
                        <span className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-[#01A14B]/25 bg-[#E6F4EB] text-[#01A14B] dark:border-[#01A14B]/35 dark:bg-[#01A14B]/20 dark:text-[#6EE7B7]">
                          <Icon
                            icon={cat.icon}
                            className="text-lg sm:text-xl"
                          />
                        </span>
                        <h3 className="whitespace-pre-line text-[16.5px] sm:text-[18px] font-bold leading-[1.22] text-[#0F1F17] transition-colors group-hover:text-[#018B41] dark:text-white dark:group-hover:text-[#6EE7B7]">
                          {cat.title}
                        </h3>
                      </div>

                      <p className="mb-4 text-[13.5px] sm:text-[14.5px] leading-[1.6] text-[#5B6770] dark:text-white/70">
                        {cat.description}
                      </p>
                    </div>

                    <span className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-[#E6F4EB] text-[#018B41] transition-all duration-200 group-hover:translate-x-0.5 group-hover:bg-[#01A14B] group-hover:text-white dark:bg-white/10 dark:text-white dark:group-hover:bg-[#01A14B] dark:group-hover:text-white">
                      <Icon
                        icon="solar:arrow-right-bold"
                        className="text-sm sm:text-base"
                      />
                    </span>
                  </div>

                  {/* Right Column: Morphing Organic Emerald Blob + Circular Photo (Flex-allocated so it never overlaps text) */}
                  <div className="relative z-0 -mr-8 sm:-mr-9 flex h-[116px] w-[116px] min-[380px]:h-[134px] min-[380px]:w-[134px] sm:h-[152px] sm:w-[152px] lg:h-[132px] lg:w-[132px] xl:h-[156px] xl:w-[156px] shrink-0 items-center justify-center">
                    <div
                      aria-hidden="true"
                      style={{
                        borderRadius:
                          "60% 40% 30% 70% / 60% 30% 70% 40%",
                      }}
                      className="absolute inset-0 scale-110 bg-[#01A14B]/14 transition-transform duration-500 group-hover:scale-125 dark:bg-[#01A14B]/22"
                    />
                    <div className="relative h-full w-full overflow-hidden rounded-full border-[3px] border-white bg-[#EAF5EE] shadow-md dark:border-white/20 dark:bg-white/5">
                      <img
                        src={cat.image}
                        alt={cat.title.replace("\n", " ")}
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
            5. CLOSING CTA — WHITE BG (LIGHT)
        ===================================================== */}
        <div className="w-full border-t border-[#EBF1ED] bg-white dark:border-white/5 dark:bg-darkgray">
          <MakeADifferenceCTA />
        </div>
      </main>
    </ThemeShell>
  );
}