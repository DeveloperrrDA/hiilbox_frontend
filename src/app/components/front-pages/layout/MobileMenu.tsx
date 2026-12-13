"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@iconify/react";
import { IconMenu2 } from "@tabler/icons-react";
import { useTheme } from "@teispace/next-themes";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetClose,
} from "@/components/ui/sheet";
import FullLogo from "@/app/(DashboardLayout)/layout/shared/logo/FullLogo";
import { useHiilboxAuth } from "@/hooks/useHiilboxAuth";
import { dashboardRole, savedDashboardUser } from "@/lib/dashboard/roles";

const ABOUT_MENU_LINKS: Array<{ label: string; href: string; icon: string }> = [
  { label: "About HiilBox", href: "/about", icon: "tabler:info-circle" },
  { label: "How it works", href: "/how-it-works", icon: "tabler:bulb" },
  { label: "Help Center", href: "/help", icon: "tabler:lifebuoy" },
  { label: "Blogs", href: "/blogs", icon: "tabler:notes" },
];

function resolveUserName(user: any): string {
  if (!user || typeof user !== "object") return "Account";

  const fullName = [user.first_name, user.last_name]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");

  if (fullName) return fullName;

  for (const candidate of [user.display_name, user.name, user.username]) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }

  if (typeof user.email === "string" && user.email.includes("@")) {
    return user.email.split("@")[0];
  }

  return "Account";
}

function resolveInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return "HB";
}

const DrawerThemeButton = () => {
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
      className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-gray-100 text-[#01A14B] transition-colors hover:bg-[#01A14B]/15 dark:bg-white/10 dark:text-[#34D399] dark:hover:bg-white/20"
    >
      {isDark ? (
        <Icon icon="tabler:sun" className="text-[19px]" />
      ) : (
        <Icon icon="tabler:moon-filled" className="text-[17px]" />
      )}
    </button>
  );
};

const MobileMenu = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [storedUser, setStoredUser] = useState<any>(null);

  const pathname = usePathname();
  const auth = useHiilboxAuth();
  const { loggedIn, logout } = auth;

  useEffect(() => {
    const syncUser = () => setStoredUser(savedDashboardUser());
    syncUser();
    window.addEventListener("storage", syncUser);
    window.addEventListener("hiilbox-auth-changed", syncUser as EventListener);
    return () => {
      window.removeEventListener("storage", syncUser);
      window.removeEventListener(
        "hiilbox-auth-changed",
        syncUser as EventListener
      );
    };
  }, [isOpen, loggedIn]);

  const activeUser = (auth as any)?.user ?? storedUser;
  const userName = useMemo(() => resolveUserName(activeUser), [activeUser]);
  const userInitials = useMemo(() => resolveInitials(userName), [userName]);
  const role = useMemo(() => dashboardRole(activeUser), [activeUser]);
  const canCreateCampaign = role === "admin" || role === "fundraiser";

  const handleClose = () => setIsOpen(false);

  const handleLogout = () => {
    logout();
    handleClose();
  };

  return (
    <div className="flex xl:hidden">
      <Sheet open={isOpen} onOpenChange={setIsOpen}>
        <SheetTrigger asChild>
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            aria-label="Open menu"
            className="flex h-9 w-9 sm:h-10 sm:w-10 cursor-pointer items-center justify-center rounded-full border border-gray-300 bg-white text-gray-900 transition-colors hover:border-[#01A14B] hover:text-[#01A14B] dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:hover:text-[#01A14B]"
          >
            <IconMenu2 className="h-5 w-5" />
          </button>
        </SheetTrigger>

        <SheetContent
          side="left"
          className="inset-y-0 left-0 flex h-[100dvh] max-h-[100dvh] w-[92vw] max-w-[360px] flex-col justify-between gap-0 overflow-hidden rounded-r-[28px] border-r border-gray-100 bg-white p-0 dark:border-gray-800 dark:bg-darkgray [&>button]:hidden"
        >
          {/* 1. TOP HEADER (Theme Switcher + Compact Logo + Close) & DONATE CTA */}
          <div className="shrink-0 px-5 pt-5">
            <SheetHeader className="flex flex-row items-center justify-between space-y-0 p-0">
              <SheetTitle className="sr-only">Mobile Menu</SheetTitle>
              <SheetDescription className="sr-only">
                Navigation drawer for mobile devices
              </SheetDescription>

              <div className="flex items-center gap-2">
                <DrawerThemeButton />
                <div
                  onClick={handleClose}
                  className="flex items-center origin-left scale-[0.82]"
                >
                  <FullLogo />
                </div>
              </div>

              <SheetClose asChild>
                <button
                  type="button"
                  aria-label="Close menu"
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-gray-100 text-gray-800 transition-colors hover:bg-gray-200 dark:bg-white/10 dark:text-gray-200 dark:hover:bg-white/20"
                >
                  <Icon icon="tabler:x" className="text-lg" />
                </button>
              </SheetClose>
            </SheetHeader>

            {/* Featured Donate Now Row */}
            <Link
              href="/campaigns"
              onClick={handleClose}
              className="group mt-6 flex items-center gap-3.5 rounded-2xl py-1.5 transition-colors"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#01A14B] text-white shadow-xs transition-transform group-hover:scale-[1.03] group-hover:bg-[#018d42]">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <circle cx="8.5" cy="7.2" r="1.6" fill="currentColor" />
                  <circle cx="15.5" cy="7.2" r="1.6" fill="currentColor" />
                  <path
                    d="M12 14.1C10.6 12.2 9.3 11.35 7.9 11.35C6.3 11.35 5 12.6 5 14.2C5 15.8 6.3 17.05 7.9 17.05C9.3 17.05 10.6 16.2 12 14.1ZM12 14.1C13.4 16.2 14.7 17.05 16.1 17.05C17.7 17.05 19 15.8 19 14.2C19 12.6 17.7 11.35 16.1 11.35C14.7 11.35 13.4 12.2 12 14.1Z"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>

              <span className="min-w-0">
                <span className="block text-[16px] font-bold leading-snug text-[#043F21] transition-colors group-hover:text-[#01A14B] dark:text-white dark:group-hover:text-[#34D399]">
                  Donate now
                </span>
                <span className="block text-[13px] text-gray-500 dark:text-gray-400">
                  The trusted way to donate
                </span>
              </span>
            </Link>

            <div className="mt-4 border-b border-gray-200/80 dark:border-gray-800" />
          </div>

          {/* 2. MENU ITEMS (4 ITEMS FROM SCREENSHOT) */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3">
            <nav className="space-y-1.5" aria-label="Mobile navigation">
              {ABOUT_MENU_LINKS.map(({ label, href, icon }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={handleClose}
                    className={`group flex w-full items-center gap-3.5 rounded-xl px-1.5 py-2.5 text-[15px] transition-colors ${
                      active
                        ? "bg-[#01A14B]/10 font-semibold text-[#01A14B] dark:text-[#34D399]"
                        : "font-normal text-[#111c2d] hover:bg-gray-50 hover:text-[#01A14B] dark:text-gray-100 dark:hover:bg-white/5 dark:hover:text-[#34D399]"
                    }`}
                  >
                    <Icon
                      icon={icon}
                      className="shrink-0 text-[20px] text-[#01A14B] dark:text-[#34D399]"
                    />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* 3. BOTTOM ROLE-BASED ACTIONS */}
          <div className="shrink-0 px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {loggedIn ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  {canCreateCampaign ? (
                    <Link
                      href="/dashboard/campaigns"
                      onClick={handleClose}
                      className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl bg-[#01A14B] px-2.5 text-[13px] sm:text-[13.5px] font-bold whitespace-nowrap text-white shadow-xs transition-colors hover:bg-[#018d42]"
                    >
                      <Icon icon="tabler:plus" className="shrink-0 text-base" />
                      <span>New campaign</span>
                    </Link>
                  ) : (
                    <Link
                      href="/campaigns"
                      onClick={handleClose}
                      className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl bg-[#01A14B] px-2.5 text-[12.5px] sm:text-[13px] font-bold whitespace-nowrap text-white shadow-xs transition-colors hover:bg-[#018d42]"
                    >
                      <Icon
                        icon="tabler:compass"
                        className="shrink-0 text-base"
                      />
                      <span>Explore campaigns</span>
                    </Link>
                  )}

                  <Link
                    href="/dashboard"
                    onClick={handleClose}
                    className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border border-[#01A14B] bg-transparent px-2.5 text-[13px] sm:text-[13.5px] font-bold whitespace-nowrap text-[#01A14B] transition-colors hover:bg-[#01A14B]/10 dark:border-[#34D399] dark:text-[#34D399] dark:hover:bg-[#34D399]/10"
                  >
                    <Icon
                      icon="tabler:layout-grid"
                      className="shrink-0 text-[17px]"
                    />
                    <span>My dashboard</span>
                  </Link>
                </div>

                <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-gray-200/80 bg-white p-3 dark:border-gray-800 dark:bg-white/[0.03]">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#01A14B] text-xs font-bold uppercase text-white">
                      {userInitials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[11px] leading-tight text-gray-500 dark:text-gray-400">
                        You are logged in as
                      </p>
                      <p className="truncate text-[13.5px] font-bold leading-snug text-[#043F21] dark:text-white">
                        {userName}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-gray-100 px-3 py-2 text-xs font-bold text-[#043F21] transition-colors hover:bg-gray-200 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
                  >
                    <Icon
                      icon="tabler:logout-2"
                      className="text-base text-[#01A14B] dark:text-[#34D399]"
                    />
                    <span>Log out</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-gray-200/80 bg-white p-3 dark:border-gray-800 dark:bg-white/[0.03]">
                <Link
                  href="/signup?type=fundraiser"
                  onClick={handleClose}
                  className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl bg-[#01A14B] px-2.5 text-[13px] sm:text-[13.5px] font-bold whitespace-nowrap text-white shadow-xs transition-colors hover:bg-[#018d42]"
                >
                  <Icon icon="tabler:plus" className="shrink-0 text-base" />
                  <span>Start a HiilBox</span>
                </Link>

                <Link
                  href="/login"
                  onClick={handleClose}
                  className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border border-[#01A14B] bg-transparent px-2.5 text-[13px] sm:text-[13.5px] font-bold whitespace-nowrap text-[#01A14B] transition-colors hover:bg-[#01A14B]/10 dark:border-[#34D399] dark:text-[#34D399] dark:hover:bg-[#34D399]/10"
                >
                  <Icon
                    icon="tabler:login-2"
                    className="shrink-0 text-[18px]"
                  />
                  <span>Log in</span>
                </Link>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default MobileMenu;