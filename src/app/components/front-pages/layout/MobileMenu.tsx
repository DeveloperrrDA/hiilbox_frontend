"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@iconify/react";
import { IconMenu2 } from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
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

const ABOUT_MEGA_LINKS: Array<{ label: string; href: string; icon: string }> = [
  { label: "How Hiilbox works", href: "/how-it-works", icon: "tabler:bulb" },
  { label: "About Hiilbox", href: "/about", icon: "tabler:info-circle" },
  { label: "Hiilbox Giving Guarantee", href: "/guarantee", icon: "tabler:shield-check" },
  { label: "Supported countries", href: "/countries", icon: "tabler:world" },
  { label: "Pricing", href: "/pricing", icon: "tabler:receipt-2" },
  { label: "Help Center", href: "/help", icon: "tabler:lifebuoy" },
  { label: "Hiilbox.org", href: "/foundation", icon: "tabler:heart-handshake" },
  { label: "Hiilbox Partnerships", href: "/partnerships", icon: "tabler:users-group" },
  { label: "Newsroom", href: "/newsroom", icon: "tabler:news" },
  { label: "Careers", href: "/careers", icon: "tabler:briefcase" },
];

const MobileMenu = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [activePanel, setActivePanel] = useState<"main" | "about">("main");

  const pathname = usePathname();
  const { loggedIn, logout } = useHiilboxAuth();

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open) {
      setTimeout(() => setActivePanel("main"), 200);
    }
  };

  const handleClose = () => handleOpenChange(false);

  const handleLogout = () => {
    logout();
    handleClose();
  };

  const isAboutRouteActive = ABOUT_MEGA_LINKS.some(
    (item) => pathname === item.href
  );

  return (
    <div className="flex xl:hidden">
      <Sheet open={isOpen} onOpenChange={handleOpenChange}>
        <SheetTrigger asChild>
          <button
            type="button"
            onClick={() => handleOpenChange(true)}
            aria-label="Open menu"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-gray-300 bg-white text-gray-900 transition-colors hover:border-[#01A14B] hover:text-[#01A14B] dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:hover:text-[#01A14B]"
          >
            <IconMenu2 className="h-5 w-5" />
          </button>
        </SheetTrigger>

        <SheetContent
          side="left"
          className="flex h-full w-[300px] flex-col justify-start gap-0 overflow-hidden border-r border-gray-100 bg-white p-0 sm:w-[340px] dark:border-gray-800 dark:bg-darkgray [&>button]:hidden"
        >
          {/* PERSISTENT TOP LOGO HEADER */}
          <SheetHeader className="flex shrink-0 flex-row items-center justify-between space-y-0 border-b border-gray-100 px-5 py-4 dark:border-gray-800">
            <SheetTitle className="sr-only">Mobile Menu</SheetTitle>
            <SheetDescription className="sr-only">
              Navigation drawer for mobile devices
            </SheetDescription>

            <div onClick={handleClose} className="flex items-center">
              <FullLogo />
            </div>

            <SheetClose asChild>
              <button
                type="button"
                aria-label="Close menu"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-gray-100 text-gray-600 transition-colors hover:bg-gray-200 hover:text-gray-900 dark:bg-white/10 dark:text-gray-300 dark:hover:bg-white/20 dark:hover:text-white"
              >
                <Icon icon="tabler:x" className="text-lg" />
              </button>
            </SheetClose>
          </SheetHeader>

          {/* FULL-WIDTH VIEW SWITCHER */}
          {activePanel === "main" ? (
            <div className="flex min-h-0 flex-1 flex-col justify-between overflow-y-auto px-5 py-5">
              {/* MAIN MENU: ONLY EXPLORE CAMPAIGNS & ABOUT */}
              <nav className="space-y-2" aria-label="Main mobile navigation">
                <Link
                  href="/campaigns"
                  onClick={handleClose}
                  className={`group flex w-full items-center justify-between rounded-xl px-4 py-3.5 text-[15px] font-semibold transition-colors ${
                    pathname === "/campaigns"
                      ? "bg-[#01A14B]/10 text-[#01A14B]"
                      : "text-gray-900 hover:bg-gray-100 dark:text-white dark:hover:bg-white/5"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        pathname === "/campaigns"
                          ? "bg-[#01A14B] text-white"
                          : "bg-gray-100 text-gray-600 group-hover:bg-white dark:bg-white/10 dark:text-gray-300"
                      }`}
                    >
                      <Icon icon="tabler:compass" className="text-xl" />
                    </span>
                    <span>Explore Campaigns</span>
                  </span>
                  <Icon
                    icon="tabler:chevron-right"
                    className="shrink-0 text-lg text-gray-400 transition-transform group-hover:translate-x-0.5"
                  />
                </Link>

                <button
                  type="button"
                  onClick={() => setActivePanel("about")}
                  className={`group flex w-full cursor-pointer items-center justify-between rounded-xl px-4 py-3.5 text-left transition-colors ${
                    isAboutRouteActive
                      ? "bg-[#01A14B]/10 text-[#01A14B]"
                      : "text-gray-900 hover:bg-gray-100 dark:text-white dark:hover:bg-white/5"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        isAboutRouteActive
                          ? "bg-[#01A14B] text-white"
                          : "bg-gray-100 text-gray-600 group-hover:bg-white dark:bg-white/10 dark:text-gray-300"
                      }`}
                    >
                      <Icon icon="tabler:info-circle" className="text-xl" />
                    </span>
                    <span>
                      <span className="block text-[15px] font-semibold">
                        About
                      </span>
                      <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">
                        How it works, pricing, and more
                      </span>
                    </span>
                  </span>
                  <Icon
                    icon="tabler:chevron-right"
                    className="shrink-0 text-lg text-gray-400 transition-transform group-hover:translate-x-0.5"
                  />
                </button>
              </nav>

              {/* BOTTOM CTA & AUTH FOOTER */}
              <div className="mt-6 space-y-2.5 border-t border-gray-100 pt-5 dark:border-gray-800">
                <Button
                  asChild
                  className="h-11 w-full rounded-xl bg-[#01A14B] font-bold text-white shadow-sm transition-colors hover:bg-[#018d42]"
                >
                  <Link href="/signup?type=fundraiser" onClick={handleClose}>
                    Start a HiilBox
                  </Link>
                </Button>

                {loggedIn ? (
                  <div className="grid w-full gap-2.5">
                    <Button
                      asChild
                      variant="outline"
                      className="h-11 w-full rounded-xl border-gray-300 font-bold dark:border-gray-700"
                    >
                      <Link href="/dashboard" onClick={handleClose}>
                        Dashboard
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleLogout}
                      className="h-11 w-full rounded-xl border-gray-300 font-bold text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-gray-700 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      Logout
                    </Button>
                  </div>
                ) : (
                  <Button
                    asChild
                    variant="outline"
                    className="h-11 w-full rounded-xl border-gray-300 font-bold text-gray-900 hover:border-[#01A14B] hover:text-[#01A14B] dark:border-gray-700 dark:text-white"
                  >
                    <Link href="/login" onClick={handleClose}>
                      Log in
                    </Link>
                  </Button>
                )}
              </div>
            </div>
          ) : (
            /* ABOUT SUBMENU: FULL SIDEBAR TAKEOVER BELOW LOGO */
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="shrink-0 border-b border-gray-100 bg-gray-50 px-5 py-3.5 dark:border-gray-800 dark:bg-white/5">
                <button
                  type="button"
                  onClick={() => setActivePanel("main")}
                  className="inline-flex w-full cursor-pointer items-center gap-2.5 text-sm font-bold text-gray-800 transition-colors hover:text-[#01A14B] dark:text-white dark:hover:text-[#01A14B]"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-darkgray">
                    <Icon icon="tabler:arrow-left" className="text-base" />
                  </span>
                  <span>Back to main menu</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-4">
                <div className="mb-3 flex items-center gap-2 px-3">
                  <Icon
                    icon="tabler:info-circle"
                    className="shrink-0 text-base text-[#01A14B]"
                  />
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    How it works, pricing & more
                  </p>
                </div>

                <nav className="space-y-1" aria-label="About HiilBox links">
                  {ABOUT_MEGA_LINKS.map(({ label, href, icon }) => {
                    const active = pathname === href;
                    return (
                      <Link
                        key={href}
                        href={href}
                        onClick={handleClose}
                        className={`group flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-[14.5px] font-medium transition-colors ${
                          active
                            ? "bg-[#01A14B]/10 font-semibold text-[#01A14B]"
                            : "text-gray-700 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-200 dark:hover:bg-white/5 dark:hover:text-white"
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <Icon
                            icon={icon}
                            className={`shrink-0 text-lg transition-colors ${
                              active
                                ? "text-[#01A14B]"
                                : "text-gray-400 group-hover:text-[#01A14B]"
                            }`}
                          />
                          <span>{label}</span>
                        </span>
                        <Icon
                          icon="tabler:chevron-right"
                          className={`shrink-0 text-base transition-transform group-hover:translate-x-0.5 ${
                            active
                              ? "text-[#01A14B]"
                              : "text-gray-300 dark:text-gray-600"
                          }`}
                        />
                      </Link>
                    );
                  })}
                </nav>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default MobileMenu;