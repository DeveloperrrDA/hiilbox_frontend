"use client";

import React, {
  useState,
  useEffect,
  useContext,
  useRef,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import Notification from "./Notification";
import Profile from "./Profile";
import { CustomizerContext } from "@/app/context/CustomizerContext";
import { Language } from "./Language";
import FullLogo from "../../shared/logo/FullLogo";
import MobileHeaderItems from "./MobileHeaderItems";
import HorizontalMenu from "../../horizontal/header/HorizontalMenu";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import Sidebar from "@/app/(DashboardLayout)/layout/vertical/sidebar/Sidebar";
import { useSidebar } from "@/components/ui/sidebar";
import Messages from "./Messages";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";

interface HeaderPropsType {
  layoutType: string;
}

const MOBILE_MENU_GAP_PX = 12;

const Header = ({ layoutType }: HeaderPropsType) => {
  const [isSticky, setIsSticky] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [menuTopPx, setMenuTopPx] = useState(84);
  const [mounted, setMounted] = useState(false);

  const headerRef = useRef<HTMLElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);

  const { setOpenMobile, openMobile } = useSidebar();

  const { setIsCollapse, isCollapse, isLayout, setActiveMode, activeMode } =
    useContext(CustomizerContext);

  const pathname = usePathname();

  const computeMenuTop = useCallback(() => {
    if (typeof window === "undefined") return 84;
    const headerBottom =
      headerRef.current?.getBoundingClientRect().bottom ?? 0;
    const navBottom = navRef.current?.getBoundingClientRect().bottom ?? 0;
    const actualBottom = Math.max(headerBottom, navBottom);
    return Math.max(Math.round(actualBottom) + MOBILE_MENU_GAP_PX, 78);
  }, []);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Close mobile drawers/popovers on route change
  useEffect(() => {
    if (openMobile) {
      setOpenMobile(false);
    }
    setMobileMenuOpen(false);
  }, [pathname, setOpenMobile]);

  useEffect(() => {
    const handleScroll = () => {
      setIsSticky(window.scrollY > 50);
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  // Keep top spacing synced to actual header bottom while open, and close on Escape / xl resize
  useEffect(() => {
    if (!mobileMenuOpen) return;

    const syncPosition = () => {
      setMenuTopPx(computeMenuTop());
    };

    syncPosition();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };

    const mediaQuery = window.matchMedia("(min-width: 1280px)");
    const handleMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener("scroll", syncPosition, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", syncPosition, { passive: true });
    window.addEventListener("keydown", handleKeyDown);
    mediaQuery.addEventListener("change", handleMediaChange);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && headerRef.current) {
      observer = new ResizeObserver(syncPosition);
      observer.observe(headerRef.current);
    }

    return () => {
      window.removeEventListener("scroll", syncPosition, true);
      window.removeEventListener("resize", syncPosition);
      window.removeEventListener("keydown", handleKeyDown);
      mediaQuery.removeEventListener("change", handleMediaChange);
      observer?.disconnect();
    };
  }, [mobileMenuOpen, computeMenuTop]);

  if (!mounted) return null;

  const toggleMode = () => {
    setActiveMode(activeMode === "light" ? "dark" : "light");
  };

  const handleOpenMobileSidebar = () => {
    setMobileMenuOpen(false);
    setOpenMobile(!openMobile);
  };

  const handleToggleMobileActions = () => {
    if (openMobile) {
      setOpenMobile(false);
    }
    setMobileMenuOpen((prev) => {
      const next = !prev;
      if (next) {
        setMenuTopPx(computeMenuTop());
      }
      return next;
    });
  };

  const backdropTopPx = Math.max(menuTopPx - MOBILE_MENU_GAP_PX, 0);

  const mobileActionsOverlay = mobileMenuOpen ? (
    <>
      {/* Backdrop starts right below the header so header buttons stay crisp and clickable */}
      <div
        style={{ top: `${backdropTopPx}px` }}
        className="fixed inset-x-0 bottom-0 z-[990] bg-black/15 backdrop-blur-[1px] xl:hidden"
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-label="Quick actions"
        style={{ top: `${menuTopPx}px` }}
        className="fixed right-3 z-[995] box-border w-auto max-w-[calc(100vw-1.5rem)] rounded-2xl border border-ld bg-white p-2.5 shadow-[0_16px_40px_rgba(15,23,42,0.18)] dark:bg-darkgray dark:shadow-[0_16px_40px_rgba(0,0,0,0.5)] xl:hidden animate-in fade-in zoom-in-95 duration-150"
      >
        <MobileHeaderItems onAction={() => setMobileMenuOpen(false)} />
      </div>
    </>
  ) : null;

  return (
    <>
      {/* Prevent iOS horizontal viewport expansion & ensure child dropdowns stack above z-[995] */}
      <style>{`
        html, body {
          overflow-x: clip;
        }
        [data-radix-popper-content-wrapper] {
          z-index: 1005 !important;
        }
        @media (max-width: 639px) {
          [data-radix-popper-content-wrapper] {
            min-width: 0 !important;
            max-width: calc(100vw - 16px) !important;
          }
          [data-radix-popper-content-wrapper] > * {
            max-width: calc(100vw - 16px) !important;
            box-sizing: border-box !important;
          }
        }
      `}</style>

      <header
        ref={headerRef}
        className={`sticky top-0 z-40 w-full max-w-full overflow-x-clip transition-colors duration-200 ${
          isSticky || mobileMenuOpen
            ? "bg-white/95 dark:bg-dark/95 shadow-sm backdrop-blur-md"
            : "bg-transparent"
        }`}
      >
        <nav
          ref={navRef}
          className={`rounded-none bg-transparent dark:bg-transparent py-3.5 sm:py-4 px-4 sm:px-7.5 ${
            layoutType === "horizontal" ? "container mx-auto" : ""
          } ${isLayout === "full" ? "!max-w-full" : ""}`}
        >
          <div className="mx-auto flex items-center justify-between gap-2">
            {/* Mobile Left Sidebar Hamburger */}
            <button
              type="button"
              onClick={handleOpenMobileSidebar}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-black/60 transition-colors hover:bg-lightprimary hover:text-primary dark:text-white xl:hidden"
            >
              <Icon icon="solar:hamburger-menu-line-duotone" height={21} />
            </button>

            {/* Desktop Left Sidebar Collapse / Logo */}
            <div className="hidden xl:block">
              <div className="relative flex items-center gap-3">
                {layoutType === "horizontal" ? (
                  <div className="me-3">
                    <FullLogo />
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label="Toggle sidebar collapse"
                    onClick={() => {
                      setIsCollapse(
                        isCollapse === "full-sidebar"
                          ? "mini-sidebar"
                          : "full-sidebar"
                      );
                    }}
                    className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-lightprimary hover:text-primary"
                  >
                    <Icon
                      icon="solar:hamburger-menu-line-duotone"
                      height={21}
                    />
                  </button>
                )}
              </div>
            </div>

            {/* Mobile Centered Logo */}
            <div className="flex min-w-0 flex-1 items-center justify-center xl:hidden">
              <div className="max-w-full truncate">
                <FullLogo />
              </div>
            </div>

            {/* Desktop Right Toolbar */}
            <div className="hidden xl:block">
              <div className="flex items-center gap-3">
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="font-semibold"
                >
                  <Link href="/">
                    <Icon icon="solar:home-2-line-duotone" height={18} />
                    Home
                  </Link>
                </Button>

                <button
                  type="button"
                  onClick={toggleMode}
                  aria-label={
                    activeMode === "light"
                      ? "Switch to dark mode"
                      : "Switch to light mode"
                  }
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-darklink transition-colors hover:bg-lightprimary hover:text-primary dark:text-white dark:hover:bg-darkminisidebar dark:hover:text-primary"
                >
                  <Icon
                    icon={
                      activeMode === "light"
                        ? "solar:moon-line-duotone"
                        : "solar:sun-bold-duotone"
                    }
                    width="20"
                  />
                </button>

                <Language />
                <Messages />
                <Notification />
                <Profile />
              </div>
            </div>

            {/* Mobile Right Quick-Actions Toggle */}
            <button
              type="button"
              onClick={handleToggleMobileActions}
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle quick actions"
              className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors xl:hidden ${
                mobileMenuOpen
                  ? "bg-lightprimary text-primary"
                  : "text-black/70 hover:bg-lightprimary hover:text-primary dark:text-white"
              }`}
            >
              <Icon
                icon={mobileMenuOpen ? "tabler:x" : "tabler:dots"}
                height={21}
              />
            </button>
          </div>
        </nav>

        {/* Horizontal Menu (Desktop) */}
        {layoutType === "horizontal" ? (
          <div className="hidden xl:block xl:border-y xl:border-ld">
            <div
              className={`${isLayout === "full" ? "w-full px-6" : "container"}`}
            >
              <HorizontalMenu />
            </div>
          </div>
        ) : null}
      </header>

      {/* Portaled Mobile Floating Quick-Actions Popover */}
      {typeof document !== "undefined" &&
        mobileActionsOverlay &&
        createPortal(mobileActionsOverlay, document.body)}

      {/* Mobile Left Navigation Sidebar Sheet */}
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          side="left"
          className="w-[280px] sm:w-[320px] max-w-[85vw] overflow-x-hidden p-0"
        >
          <VisuallyHidden>
            <SheetTitle>Navigation Menu</SheetTitle>
          </VisuallyHidden>
          <Sidebar />
        </SheetContent>
      </Sheet>
    </>
  );
};

export default Header;