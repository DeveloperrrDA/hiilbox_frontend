"use client";

import Link from "next/link";
import { Icon } from "@iconify/react";
import FullLogo from "@/app/(DashboardLayout)/layout/shared/logo/FullLogo";

const FUNDRAISE_LINKS = [
  { key: "start", title: "Start a HiilBox", link: "/signup?type=fundraiser" },
  { key: "explore", title: "Explore Campaigns", link: "/campaigns" },
  { key: "how-it-works", title: "How it works", link: "/how-it-works" },
  { key: "dashboard", title: "My Dashboard", link: "/dashboard" },
];

const COMPANY_LINKS = [
  { key: "about", title: "About HiilBox", link: "/about" },
  { key: "help", title: "Help Center", link: "/help" },
  { key: "blogs", title: "Blogs", link: "/blogs" },
  { key: "contact", title: "Contact Us", link: "/frontend-pages/contact" },
];

const SOCIAL_LINKS = [
  {
    key: "facebook",
    label: "Facebook",
    href: "https://facebook.com",
    icon: "tabler:brand-facebook",
  },
  {
    key: "x",
    label: "X (Twitter)",
    href: "https://x.com",
    icon: "tabler:brand-x",
  },
  {
    key: "instagram",
    label: "Instagram",
    href: "https://instagram.com",
    icon: "tabler:brand-instagram",
  },
  {
    key: "youtube",
    label: "YouTube",
    href: "https://youtube.com",
    icon: "tabler:brand-youtube",
  },
];

const PAYMENT_METHOD_LOGOS = [
  {
    key: "zaad",
    name: "Zaad",
    logo: "https://cdn.hiilbox.com/2026/06/Zaad-Payment-Method.webp",
  },
  {
    key: "edahab",
    name: "eDahab",
    logo: "https://cdn.hiilbox.com/2026/06/eDahab-Payment-Method.webp",
  },
  {
    key: "evc-plus",
    name: "EVC Plus",
    logo: "https://cdn.hiilbox.com/2026/06/EVC-Plus-Payment-Method.webp",
  },
  {
    key: "jeeb",
    name: "Jeeb",
    logo: "https://cdn.hiilbox.com/2026/06/Jeeb-Payment-Method.webp",
  },
  {
    key: "kaash-plus",
    name: "Kaash Plus",
    logo: "https://cdn.hiilbox.com/2026/06/Kaash-Plus-Payment-Method.webp",
  },
  {
    key: "sahal",
    name: "Sahal",
    logo: "https://cdn.hiilbox.com/2026/06/Sahal-Payment-Method.webp",
  },
  {
    key: "my-cash",
    name: "My Cash",
    logo: "https://cdn.hiilbox.com/2026/06/My-Cash-Payment-Method.webp",
  },
  {
    key: "premier-wallet",
    name: "Premier Wallet",
    logo: "https://cdn.hiilbox.com/2026/06/Premier-Wallet-Payment-Method.webp",
  },
  {
    key: "apple-pay",
    name: "Apple Pay",
    logo: "https://cdn.hiilbox.com/2026/06/Apple-Pay-Payment-Method.webp",
  },
  {
    key: "google-pay",
    name: "Google Pay",
    logo: "https://cdn.hiilbox.com/2026/06/Google-Pay-Payment-Method.webp",
  },
  {
    key: "mastercard",
    name: "MasterCard",
    logo: "https://cdn.hiilbox.com/2026/06/MasterCard-Payment-Method.webp",
  },
  {
    key: "visa",
    name: "Visa",
    logo: "https://cdn.hiilbox.com/2026/06/Visa-Payment-Method.webp",
  },
];

const PAYMENT_MARQUEE_CSS = `
@keyframes hiilbox-payment-marquee {
  0% { transform: translate3d(0, 0, 0); }
  100% { transform: translate3d(-50%, 0, 0); }
}
.hiilbox-payment-track {
  animation: hiilbox-payment-marquee 26s linear infinite;
}
.hiilbox-payment-track:hover {
  animation-play-state: paused;
}
@media (prefers-reduced-motion: reduce) {
  .hiilbox-payment-track {
    animation-duration: 55s;
  }
}
`;

export const Footer = () => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="w-full overflow-x-hidden border-t border-gray-200/80 bg-[#f5f7f6] text-[#111c2d] transition-colors dark:border-gray-800 dark:bg-dark dark:text-white">
      <style dangerouslySetInnerHTML={{ __html: PAYMENT_MARQUEE_CSS }} />

      <div className="mx-auto w-full max-w-[1218px] px-4 sm:px-6">
        {/* Top Conversion Strip */}
        <div className="flex flex-col items-start justify-between gap-4 border-b border-gray-200/80 py-7 sm:flex-row sm:items-center lg:py-9 dark:border-gray-800">
          <div>
            <h3 className="text-lg font-extrabold tracking-tight text-[#111c2d] sm:text-xl dark:text-white">
              Ready to make a meaningful impact?
            </h3>
            <p className="mt-1 text-base text-gray-600 dark:text-gray-400">
              Launch a fundraiser in minutes or support a verified community
              cause today.
            </p>
          </div>

          <div className="grid w-full grid-cols-2 gap-2.5 sm:flex sm:w-auto sm:items-center sm:gap-3">
            <Link
              href="/signup?type=fundraiser"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#01A14B] px-4 py-2.5 text-center text-xs font-bold whitespace-nowrap text-white shadow-xs transition-colors hover:bg-[#018d42] sm:px-5 sm:text-sm"
            >
              <Icon icon="tabler:plus" className="shrink-0 text-base" />
              <span>Start a HiilBox</span>
            </Link>

            <Link
              href="/campaigns"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#01A14B] bg-white px-4 py-2.5 text-center text-xs font-bold whitespace-nowrap text-[#01A14B] transition-colors hover:bg-[#01A14B]/10 sm:px-5 sm:text-sm dark:border-[#34D399] dark:bg-transparent dark:text-[#34D399] dark:hover:bg-[#34D399]/10"
            >
              <Icon
                icon="tabler:heart-handshake"
                className="shrink-0 text-base"
              />
              <span>Donate now</span>
            </Link>
          </div>
        </div>

        {/* Main Footer Content */}
        <div className="grid grid-cols-1 gap-9 border-b border-gray-200/80 py-10 sm:py-12 lg:grid-cols-12 lg:gap-10 lg:py-16 dark:border-gray-800">
          {/* Column 1: Brand, Mission & Looping Payment Thumbnails */}
          <div className="min-w-0 lg:col-span-5">
            <div className="inline-flex items-center">
              <FullLogo />
            </div>

            <p className="mt-4 max-w-md text-base leading-relaxed text-gray-600 sm:text-[15px] dark:text-gray-400">
              HiilBox is a trusted Somali crowdfunding platform helping people
              raise funds for medical care, education, emergencies, and
              community projects through secure, transparent giving.
            </p>

            {/* Trust Badge */}
            <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 py-1 text-xs font-semibold text-[#018b41] dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-[#34D399]">
              <Icon
                icon="solar:shield-check-bold"
                className="h-3.5 w-3.5 shrink-0"
              />
              <span>Verified &amp; encrypted donations</span>
            </div>

            {/* Desktop Continuous Looping Payment Logos (Shows 4-5 Small Thumbnails) */}
            <div
              aria-label="Supported payment methods"
              className="mt-4 w-full max-w-[310px] sm:max-w-[370px] hidden md:block overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)] [-webkit-mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]"
            >
              <div className="hiilbox-payment-track flex w-max items-center py-0.5">
                {[0, 1].map((groupIndex) => (
                  <div
                    key={`payment-group-${groupIndex}`}
                    aria-hidden={groupIndex === 1 ? "true" : undefined}
                    className="flex shrink-0 items-center gap-2.5 pr-2.5"
                  >
                    {PAYMENT_METHOD_LOGOS.map((method) => (
                      <div
                        key={`${groupIndex}-${method.key}`}
                        title={method.name}
                        className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg border border-gray-200/90 bg-white px-2 py-1.5 shadow-2xs transition-transform duration-200 hover:scale-105 dark:border-white/15 dark:bg-white/95"
                      >
                        <img
                          src={method.logo}
                          alt={groupIndex === 0 ? method.name : ""}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-contain"
                        />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Columns 2 & 3: Navigation Links (Side-by-side 2-col on mobile) */}
          <div className="grid grid-cols-2 gap-6 sm:gap-8 lg:col-span-4 py-10 lg:py-0">
            <div>
              <h4 className="text-lg font-bold uppercase tracking-wider text-[#111c2d] dark:text-white">
                Fundraise
              </h4>
              <ul className="mt-4 space-y-2.5">
                {FUNDRAISE_LINKS.map((item) => (
                  <li key={item.key}>
                    <Link
                      href={item.link}
                      className="inline-flex items-center text-base font-medium text-gray-600 transition-colors hover:text-[#01A14B] dark:text-gray-400 dark:hover:text-[#34D399]"
                    >
                      {item.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-lg font-bold uppercase tracking-wider text-[#111c2d] dark:text-white">
                Resources
              </h4>
              <ul className="mt-4 space-y-2.5">
                {COMPANY_LINKS.map((item) => (
                  <li key={item.key}>
                    <Link
                      href={item.link}
                      className="inline-flex items-center text-base font-medium text-gray-600 transition-colors hover:text-[#01A14B] dark:text-gray-400 dark:hover:text-[#34D399]"
                    >
                      {item.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Column 4: Follow Us & Legal */}
          <div className="lg:col-span-3">
            <h4 className="text-lg font-bold uppercase tracking-wider text-[#111c2d] dark:text-white">
              Follow us
            </h4>
            <p className="mt-3 text-base text-gray-600 dark:text-gray-400">
              Stay connected with community stories, campaign milestones, and
              platform updates.
            </p>

            <div className="mt-4 flex items-center gap-2.5">
              {SOCIAL_LINKS.map((social) => (
                <a
                  key={social.key}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={social.label}
                  title={social.label}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 transition-all hover:-translate-y-0.5 hover:border-[#01A14B] hover:bg-[#01A14B] hover:text-white dark:border-gray-700 dark:bg-darkgray dark:text-gray-200 dark:hover:border-[#01A14B] dark:hover:bg-[#01A14B] dark:hover:text-white"
                >
                  <Icon icon={social.icon} className="text-lg" />
                </a>
              ))}
            </div>

            {/* Mobile Continuous Looping Payment Logos (Shows 4-5 Small Thumbnails) */}
            <div
              aria-label="Supported payment methods"
              className="mt-4 w-full max-w-[100%] sm:max-w-[370px]  md:hidden overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)] [-webkit-mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]"
            >
              <div className="hiilbox-payment-track flex w-max items-center py-0.5">
                {[0, 1].map((groupIndex) => (
                  <div
                    key={`payment-group-${groupIndex}`}
                    aria-hidden={groupIndex === 1 ? "true" : undefined}
                    className="flex shrink-0 items-center gap-2.5 pr-2.5"
                  >
                    {PAYMENT_METHOD_LOGOS.map((method) => (
                      <div
                        key={`${groupIndex}-${method.key}`}
                        title={method.name}
                        className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg border border-gray-200/90 bg-white px-2 py-1.5 shadow-2xs transition-transform duration-200 hover:scale-105 dark:border-white/15 dark:bg-white/95"
                      >
                        <img
                          src={method.logo}
                          alt={groupIndex === 0 ? method.name : ""}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-contain"
                        />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-gray-200/70 pt-4 text-sm font-medium text-gray-500 dark:border-gray-800 dark:text-gray-400">
              <Link
                href="/terms-and-conditions"
                className="transition-colors hover:text-[#01A14B] dark:hover:text-[#34D399]"
              >
                Terms &amp; Conditions 
              </Link>
              <span
                aria-hidden="true"
                className="text-gray-300 dark:text-gray-700 px-1.5"
              >
                |
              </span>
              <Link
                href="/privacy-policy"
                className="transition-colors hover:text-[#01A14B] dark:hover:text-[#34D399]"
              >
                Privacy Policy
              </Link>
            </div>
          </div>
        </div>

        {/* Bottom Copyright & Attribution Bar */}
        <div className="flex flex-col items-center justify-between gap-2.5 py-6 text-center text-xs text-gray-500 sm:flex-row sm:text-left sm:text-sm dark:text-gray-400">
          <p>
            © {currentYear}{" "}
            <span className="font-semibold text-[#111c2d] dark:text-white">
              HiilBox
            </span>
            . All rights reserved.
          </p>

          <p className="flex flex-wrap items-center justify-center gap-1">
            <span>Produced by</span>
            <Link
              href="#"
              className="font-semibold text-[#111c2d] transition-colors hover:text-[#01A14B] dark:text-white dark:hover:text-[#34D399]"
            >
              ABS Printing &amp; Software Solutions
            </Link>
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;