"use client";
import React, { useState, useEffect } from "react";
import { Icon } from "@iconify/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "@teispace/next-themes";
import { Button } from "@/components/ui/button";

import FullLogo from "@/app/(DashboardLayout)/layout/shared/logo/FullLogo";
import MobileMenu from "./MobileMenu";
import { useHiilboxAuth } from "@/hooks/useHiilboxAuth";

const ABOUT_MENU_LINKS: Array<{ label: string; href: string; icon: string }> = [
  { label: "About HiilBox", href: "/about", icon: "tabler:info-circle" },
  { label: "How it works", href: "/how-it-works", icon: "tabler:bulb" },
  { label: "Help Center", href: "/help", icon: "tabler:lifebuoy" },
  { label: "Blogs", href: "/blogs", icon: "tabler:notes" },
];

const ThemeSwitcher = () => {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted && resolvedTheme === "dark";

  return (
    <button
      type="button"
      disabled={!mounted}
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className="relative z-20 flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-gray-300 bg-white text-gray-900 transition-colors hover:border-[#01A14B] hover:text-[#01A14B] dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:hover:text-[#01A14B]"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {isDark ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2" />
            <path d="M12 20v2" />
            <path d="m4.93 4.93 1.42 1.42" />
            <path d="m17.65 17.65 1.42 1.42" />
            <path d="M2 12h2" />
            <path d="M20 12h2" />
            <path d="m6.35 17.65-1.42 1.42" />
            <path d="m19.07 4.93-1.42 1.42" />
          </>
        ) : (
          <path d="M20.985 12.486a9 9 0 1 1-9.473-9.472 7 7 0 0 0 9.473 9.472Z" />
        )}
      </svg>
    </button>
  );
};

const FrontHeader = () => {
  const [isSticky, setIsSticky] = useState(false);
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");

  const handleSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const query = searchQuery.trim();
    if (!query) return;

    router.push(`/campaigns?search=${encodeURIComponent(query)}`);
  };

  const { loggedIn, logout } = useHiilboxAuth();

  useEffect(() => {
    const handleScroll = () => {
      setIsSticky(window.scrollY > 50);
    };

    window.addEventListener("scroll", handleScroll);
    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  const navClass =
    "text-sm font-semibold text-dark dark:text-white transition-colors hover:text-primary dark:hover:text-primary";

  return (
    <>
      <header
        className={`top-0 z-50 ${
          isSticky
            ? "bg-white dark:bg-dark shadow-md fixed w-full py-4 lg:py-5"
            : "bg-lightgray dark:bg-darkgray py-4 lg:py-9"
        }`}
      >
        <div className="container-1218 mx-auto relative flex items-center justify-between gap-2 sm:gap-4">
          {/* MOBILE SEARCH */}
          <Link
            href="/campaigns"
            aria-label="Search campaigns"
            title="Search campaigns"
            className="inline-flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full text-dark dark:text-white hover:bg-gray-200 dark:hover:bg-white/10 transition-colors xl:hidden"
          >
            <Icon icon="tabler:search" className="text-[22px] sm:text-2xl" />
          </Link>

          {/* LEFT NAVIGATION (DESKTOP) */}
          <div className="hidden xl:flex items-center gap-8">
            {/* SEARCH CAMPAIGNS HOVER MENU */}
            <div className="group relative py-4 -my-4">
              <Link
                href="/campaigns"
                className={`${navClass} inline-flex items-center gap-2`}
              >
                <Icon icon="tabler:search" className="text-xl" />
                Search Campaigns
              </Link>

              {/* Hover search field */}
              <div className="invisible absolute left-0 top-full z-50 w-[340px] pt-4 opacity-0 translate-y-1 transition-all duration-200 group-hover:visible group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:visible group-focus-within:opacity-100 group-focus-within:translate-y-0">
                <form
                  onSubmit={handleSearch}
                  role="search"
                  className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white p-3 shadow-xl dark:border-gray-700 dark:bg-darkgray"
                >
                  <Icon
                    icon="tabler:search"
                    className="text-xl text-gray-400"
                  />

                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search campaigns..."
                    aria-label="Search campaigns"
                    className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 outline-none placeholder:text-gray-400 dark:text-white"
                  />

                  <button
                    type="submit"
                    className="rounded-lg bg-[#01A14B] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#018d42]"
                  >
                    Search
                  </button>
                </form>
              </div>
            </div>

            {/* ABOUT DROPDOWN (4 ITEMS ONLY) */}
            <div className="group relative py-4 -my-4">
              <button
                type="button"
                className={`${navClass} font-bold flex items-center gap-1`}
              >
                <span className="font-bold">About</span>
                <svg
                  className="h-4 w-4 font-bold opacity-70"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
              </button>

              <div className="absolute left-0 top-[100%] pt-6 invisible opacity-0 transition-all duration-200 group-hover:visible group-hover:opacity-100 group-hover:translate-y-1 z-50">
                <div className="w-[420px] rounded-2xl bg-white dark:bg-darkgray p-7 shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.5)] border border-gray-100 dark:border-gray-800">
                  <div className="flex items-center gap-2.5 mb-5">
                    <Icon
                      icon="tabler:info-circle"
                      className="text-xl text-[#01A14B] shrink-0"
                    />
                    <span className="text-base font-semibold text-dark dark:text-white">
                      How it works, help, and more
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-6 gap-y-4">
                    {ABOUT_MENU_LINKS.map(({ label, href, icon }) => (
                      <Link
                        key={href}
                        href={href}
                        className="group/link flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-[15px] text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5 hover:text-[#01A14B] dark:hover:text-[#34D399] font-medium transition-colors"
                      >
                        <Icon
                          icon={icon}
                          className="shrink-0 text-[19px] text-[#01A14B] dark:text-[#34D399]"
                        />
                        <span>{label}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* CENTERED LOGO (Reduced on mobile so it sits cleanly between search & right icons) */}
          <div className="absolute left-1/2 z-0 -translate-x-1/2">
            <div className="origin-center scale-[0.76] sm:scale-[0.88] xl:scale-100 transition-transform">
              <FullLogo />
            </div>
          </div>

          {/* RIGHT NAVIGATION (DESKTOP) */}
          <div className="relative z-10 ml-auto hidden xl:flex items-center gap-3">
            <ThemeSwitcher />
            <Button
              asChild
              className="bg-transparent font-bold border border-1 border-dark dark:border-white text-dark dark:text-white hover:text-white hover:bg-[#018d42] hover:border-[#018d42] transition-colors"
            >
              <Link href="/signup?type=fundraiser">Start a HiilBox</Link>
            </Button>

            {loggedIn ? (
              <>
                <Button asChild className="font-bold">
                  <Link href="/dashboard">Dashboard</Link>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  className="font-bold"
                  onClick={logout}
                >
                  Logout
                </Button>
              </>
            ) : (
              <Button
                asChild
                className="bg-transparent font-bold border border-1 border-dark dark:border-white text-dark dark:text-white hover:text-white hover:bg-[#018d42] hover:border-[#018d42] transition-colors"
              >
                <Link href="/login">Login</Link>
              </Button>
            )}
          </div>

          {/* MOBILE THEME SWITCHER + HAMBURGER MENU */}
          <div className="relative z-10 ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2 xl:hidden">
            <ThemeSwitcher />
            <MobileMenu />
          </div>
        </div>
      </header>
    </>
  );
};

export default FrontHeader;