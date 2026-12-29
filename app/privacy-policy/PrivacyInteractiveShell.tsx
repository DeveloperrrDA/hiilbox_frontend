"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Icon } from "@iconify/react";

export interface TocSubheadingItem {
  id: string;
  title: string;
}

export interface TocSectionItem {
  id: string;
  number: string | null;
  title: string;
  fullTitle: string;
  subheadings: TocSubheadingItem[];
}

export interface PrivacyInteractiveShellProps {
  documentTitle: string;
  tocSections: TocSectionItem[];
  companionHref: string;
  companionLabel: string;
  children: React.ReactNode;
}

export function PrintDocumentButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface-subtle px-4 py-2 text-xs font-semibold text-heading shadow-[0_1px_2px_var(--color-shadow-light)] transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary sm:text-sm dark:bg-dark/60 dark:hover:border-primary dark:hover:bg-primary/15 dark:hover:text-primary"
    >
      <Icon
        icon="solar:printer-minimalistic-linear"
        className="h-4 w-4 text-primary"
      />
      <span>Print / Save PDF</span>
    </button>
  );
}

export function CopySectionLinkButton({
  id,
  fullTitle,
}: {
  id: string;
  fullTitle: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(() => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${window.location.pathname}#${id}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    window.history.replaceState(null, "", `#${id}`);
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, 1800);
  }, [id]);

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copy link to this section"
      aria-label={`Copy link to ${fullTitle}`}
      className="hiilbox-no-print mt-1 inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-transparent px-2 text-xs font-semibold text-muted-foreground opacity-80 transition-all hover:border-border hover:bg-surface-subtle hover:text-primary sm:opacity-0 sm:group-hover:opacity-100 dark:hover:bg-dark"
    >
      {copied ? (
        <>
          <Icon
            icon="solar:check-circle-bold"
            className="h-3.5 w-3.5 text-primary"
          />
          <span className="text-primary">Copied</span>
        </>
      ) : (
        <Icon icon="solar:link-minimalistic-2-linear" className="h-4 w-4" />
      )}
    </button>
  );
}

export default function PrivacyInteractiveShell({
  documentTitle,
  tocSections,
  companionHref,
  companionLabel,
  children,
}: PrivacyInteractiveShellProps) {
  const [activeSectionId, setActiveSectionId] = useState<string>(
    tocSections[0]?.id ?? ""
  );
  const [activeSubId, setActiveSubId] = useState<string>("");
  const [expandedSections, setExpandedSections] = useState<
    Record<string, boolean>
  >({});
  const [searchQuery, setSearchQuery] = useState("");
  const [scrollProgress, setScrollProgress] = useState(0);
  const [showFloatingToc, setShowFloatingToc] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  const desktopTocListRef = useRef<HTMLDivElement | null>(null);
  const desktopItemRefs = useRef<Record<string, HTMLElement | null>>({});
  const mobileSheetListRef = useRef<HTMLDivElement | null>(null);
  const mobileItemRefs = useRef<Record<string, HTMLElement | null>>({});
  const articleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Build ordered flat list of tracked heading IDs for scroll-spy
  const trackedHeadings = useMemo(() => {
    const list: Array<{ id: string; parentId: string; isSub: boolean }> = [];
    for (const sec of tocSections) {
      list.push({ id: sec.id, parentId: sec.id, isSub: false });
      for (const sub of sec.subheadings) {
        list.push({ id: sub.id, parentId: sec.id, isSub: true });
      }
    }
    return list;
  }, [tocSections]);

  // Smooth scroll-spy + reading progress bar
  useEffect(() => {
    let ticking = false;

    const updateOnScroll = () => {
      ticking = false;
      const scrollY = window.scrollY;
      setShowFloatingToc(scrollY > 340);

      const articleEl = articleRef.current;
      if (articleEl) {
        const rect = articleEl.getBoundingClientRect();
        const articleTop = scrollY + rect.top;
        const totalReadable = Math.max(
          1,
          articleEl.offsetHeight - window.innerHeight * 0.55
        );
        const pct = Math.min(
          100,
          Math.max(
            0,
            Math.round(((scrollY - articleTop + 120) / totalReadable) * 100)
          )
        );
        setScrollProgress(pct);
      }

      const spyOffset = 150;
      let currentParent = tocSections[0]?.id ?? "";
      let currentSub = "";

      for (const item of trackedHeadings) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top;
        if (top <= spyOffset) {
          currentParent = item.parentId;
          currentSub = item.isSub ? item.id : "";
        } else {
          break;
        }
      }

      setActiveSectionId((prev) =>
        prev === currentParent ? prev : currentParent
      );
      setActiveSubId((prev) => (prev === currentSub ? prev : currentSub));
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateOnScroll);
      }
    };

    updateOnScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [tocSections, trackedHeadings]);

  // Support URL hash deep-links on initial load (e.g. /privacy-policy#cookies-analytics-and-advertising)
  useEffect(() => {
    const rawHash = window.location.hash.replace(/^#/, "").trim();
    if (!rawHash) return;
    const target = document.getElementById(rawHash);
    if (!target) return;

    const match = trackedHeadings.find((item) => item.id === rawHash);
    if (match) {
      setActiveSectionId(match.parentId);
      setActiveSubId(match.isSub ? match.id : "");
    }

    const timer = window.setTimeout(() => {
      const headerOffset = window.innerWidth < 1024 ? 124 : 96;
      const top = target.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({
        top: Math.max(0, top - headerOffset),
        behavior: "smooth",
      });
    }, 80);

    return () => window.clearTimeout(timer);
  }, [trackedHeadings]);

  // Keep active TOC item centered inside Desktop sticky sidebar
  useEffect(() => {
    const container = desktopTocListRef.current;
    const targetKey = activeSubId || activeSectionId;
    const activeEl =
      desktopItemRefs.current[targetKey] ||
      desktopItemRefs.current[activeSectionId];
    if (!container || !activeEl) return;

    const cRect = container.getBoundingClientRect();
    const eRect = activeEl.getBoundingClientRect();
    const relativeTop = eRect.top - cRect.top + container.scrollTop;
    const desiredScroll =
      relativeTop - container.clientHeight / 2 + activeEl.offsetHeight / 2;

    if (eRect.top < cRect.top + 36 || eRect.bottom > cRect.bottom - 36) {
      container.scrollTo({
        top: Math.max(0, desiredScroll),
        behavior: "smooth",
      });
    }
  }, [activeSectionId, activeSubId]);

  // Auto-scroll Mobile Bottom Sheet to active section when opened & lock background scroll
  useEffect(() => {
    if (!mobileSheetOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const timer = window.setTimeout(() => {
      const container = mobileSheetListRef.current;
      const activeEl = mobileItemRefs.current[activeSectionId];
      if (container && activeEl) {
        const target =
          activeEl.offsetTop -
          container.clientHeight / 2 +
          activeEl.offsetHeight / 2;
        container.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
      }
    }, 60);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileSheetOpen, activeSectionId]);

  const jumpToHeading = useCallback((id: string, parentId?: string) => {
    setMobileSheetOpen(false);
    if (parentId) {
      setActiveSectionId(parentId);
      setActiveSubId(id === parentId ? "" : id);
    }

    const el = document.getElementById(id);
    if (!el) return;

    const headerOffset = window.innerWidth < 1024 ? 124 : 96;
    const elementPosition = el.getBoundingClientRect().top + window.scrollY;
    window.history.replaceState(null, "", `#${id}`);
    window.scrollTo({
      top: Math.max(0, elementPosition - headerOffset),
      behavior: "smooth",
    });
  }, []);

  const toggleExpandSection = useCallback(
    (secId: string) => {
      setExpandedSections((prev) => ({
        ...prev,
        [secId]: !(prev[secId] ?? secId === activeSectionId),
      }));
    },
    [activeSectionId]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    if (!normalizedQuery) return tocSections;
    return tocSections.filter((sec) => {
      if (sec.fullTitle.toLowerCase().includes(normalizedQuery)) return true;
      return sec.subheadings.some((sub) =>
        sub.title.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [tocSections, normalizedQuery]);

  const activeSectionIndex = useMemo(() => {
    const idx = tocSections.findIndex((s) => s.id === activeSectionId);
    return idx >= 0 ? idx : 0;
  }, [tocSections, activeSectionId]);

  const activeSection = tocSections[activeSectionIndex] ?? tocSections[0];

  const ringSize = 22;
  const ringStroke = 2.5;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashoffset =
    ringCircumference - (scrollProgress / 100) * ringCircumference;

  // Portaled Mobile Searchable Bottom Sheet Drawer
  const mobileBottomSheet =
    mobileSheetOpen && mounted ? (
      <div className="fixed inset-0 z-[1000] flex flex-col justify-end lg:hidden">
        <div
          className="fixed inset-0 bg-dark/60 backdrop-blur-[2px] transition-opacity"
          onClick={() => setMobileSheetOpen(false)}
          aria-hidden="true"
        />

        <div
          role="dialog"
          aria-modal="true"
          aria-label="Table of contents"
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
          className="relative z-10 flex max-h-[82svh] w-full flex-col overflow-hidden rounded-t-[28px] border-t border-border bg-popover text-popover-foreground shadow-[0_-18px_50px_var(--color-shadow-lg)] animate-in slide-in-from-bottom duration-200"
        >
          <div className="flex justify-center pt-3 pb-1">
            <span className="h-1.5 w-11 rounded-full bg-border" />
          </div>

          <div className="flex items-center justify-between gap-3 px-5 pt-2 pb-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-heading">
                  On this page
                </span>
                <span className="rounded-full bg-lightprimary px-2.5 py-0.5 text-xs font-bold text-primary dark:bg-primary/20">
                  {scrollProgress}% read
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {documentTitle} · {tocSections.length} sections
              </p>
            </div>

            <button
              type="button"
              onClick={() => setMobileSheetOpen(false)}
              aria-label="Close table of contents"
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-surface-subtle text-muted-foreground transition-colors hover:border-primary/40 hover:text-heading dark:bg-dark"
            >
              <Icon icon="tabler:x" className="h-5 w-5" />
            </button>
          </div>

          <div className="px-5 pb-3">
            <div className="relative flex items-center">
              <Icon
                icon="solar:magnifer-linear"
                className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted-foreground"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter sections or topics..."
                style={{ fontSize: "16px" }}
                className="h-11 w-full rounded-xl border border-border bg-surface-subtle pl-10 pr-9 text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/20 dark:bg-dark dark:focus:bg-dark"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear filter"
                  className="absolute right-2.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:text-heading"
                >
                  <Icon icon="solar:close-circle-bold" className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="h-1 w-full bg-surface-subtle dark:bg-dark">
            <div
              className="h-full bg-primary transition-all duration-200"
              style={{ width: `${scrollProgress}%` }}
            />
          </div>

          <div
            ref={mobileSheetListRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-3"
          >
            {filteredSections.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                No matching sections found for &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              <ul className="space-y-1">
                {filteredSections.map((sec) => {
                  const secIdx = tocSections.findIndex((s) => s.id === sec.id);
                  const isActive = sec.id === activeSectionId;
                  const isPassed = secIdx < activeSectionIndex;
                  const showSubs =
                    sec.subheadings.length > 0 &&
                    (Boolean(normalizedQuery) ||
                      (expandedSections[sec.id] ?? isActive));

                  return (
                    <li
                      key={sec.id}
                      ref={(el) => {
                        mobileItemRefs.current[sec.id] = el;
                      }}
                    >
                      <div
                        className={`flex min-h-[46px] items-center justify-between gap-2 rounded-xl px-3 py-2 transition-colors ${
                          isActive
                            ? "bg-lightprimary text-primary dark:bg-primary/20"
                            : "text-heading hover:bg-surface-subtle dark:hover:bg-dark/60"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => jumpToHeading(sec.id, sec.id)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                        >
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold transition-colors ${
                              isActive
                                ? "bg-primary text-white shadow-xs"
                                : isPassed
                                  ? "bg-lightprimary text-primary dark:bg-primary/20"
                                  : "bg-surface-subtle text-muted-foreground dark:bg-dark"
                            }`}
                          >
                            {sec.number ? (
                              sec.number
                            ) : (
                              <Icon
                                icon="solar:hand-heart-bold"
                                className="h-3.5 w-3.5"
                              />
                            )}
                          </span>
                          <span
                            className={`text-sm leading-snug ${
                              isActive ? "font-extrabold" : "font-semibold"
                            }`}
                          >
                            {sec.title}
                          </span>
                        </button>

                        {sec.subheadings.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleExpandSection(sec.id)}
                            aria-label={`Toggle subsections for ${sec.title}`}
                            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-subtle hover:text-heading dark:hover:bg-dark"
                          >
                            <Icon
                              icon="solar:alt-arrow-down-linear"
                              className={`h-4 w-4 transition-transform duration-200 ${
                                showSubs ? "rotate-180 text-primary" : ""
                              }`}
                            />
                          </button>
                        )}
                      </div>

                      {showSubs && (
                        <ul className="mt-1 mb-2 ml-6 space-y-0.5 border-l-2 border-primary/25 pl-3">
                          {sec.subheadings
                            .filter(
                              (sub) =>
                                !normalizedQuery ||
                                sec.fullTitle
                                  .toLowerCase()
                                  .includes(normalizedQuery) ||
                                sub.title
                                  .toLowerCase()
                                  .includes(normalizedQuery)
                            )
                            .map((sub) => {
                              const isSubActive = activeSubId === sub.id;
                              return (
                                <li key={sub.id}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      jumpToHeading(sub.id, sec.id)
                                    }
                                    className={`flex min-h-[42px] w-full cursor-pointer items-center rounded-lg px-2.5 py-1.5 text-left text-[13px] leading-snug transition-colors ${
                                      isSubActive
                                        ? "bg-lightprimary font-bold text-primary dark:bg-primary/15"
                                        : "font-medium text-muted-foreground hover:text-heading"
                                    }`}
                                  >
                                    {sub.title}
                                  </button>
                                </li>
                              );
                            })}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border bg-surface-subtle px-5 py-3 dark:bg-dark/60">
            <button
              type="button"
              onClick={() => {
                setMobileSheetOpen(false);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-heading transition-colors hover:bg-card"
            >
              <Icon icon="solar:arrow-up-linear" className="h-4 w-4" />
              Back to top
            </button>

            <Link
              href={companionHref}
              onClick={() => setMobileSheetOpen(false)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-lightprimary px-3.5 text-xs font-bold text-primary transition-colors hover:bg-primary hover:text-white dark:bg-primary/20 dark:hover:bg-primary"
            >
              {companionLabel}
              <Icon icon="solar:arrow-right-linear" className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <>
      {/* ================= MOBILE STICKY "ON THIS PAGE" CONTEXT BAR ================= */}
      <div className="hiilbox-no-print sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-md lg:hidden">
        <button
          type="button"
          onClick={() => setMobileSheetOpen(true)}
          aria-expanded={mobileSheetOpen}
          className="flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-lightprimary px-2.5 py-1 text-[11px] font-extrabold text-primary dark:bg-primary/20">
              <Icon icon="solar:list-bold" className="h-3.5 w-3.5" />
              {activeSection?.number
                ? `${activeSection.number}/${tocSections.length - 1}`
                : "Intro"}
            </span>
            <span className="truncate text-[13.5px] font-bold text-heading">
              {activeSection?.title ?? "Contents"}
            </span>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface-subtle px-2.5 py-1 text-xs font-bold text-heading dark:bg-dark">
            Contents
            <Icon icon="solar:alt-arrow-down-linear" className="h-3.5 w-3.5" />
          </span>
        </button>

        <div className="h-[2.5px] w-full bg-surface-subtle dark:bg-dark">
          <div
            className="h-full bg-primary transition-all duration-150"
            style={{ width: `${scrollProgress}%` }}
          />
        </div>
      </div>

      {/* ================= MAIN 2-COLUMN WORKSPACE ================= */}
      <div className="mx-auto max-w-[1218px] px-4 py-7 sm:px-6 sm:py-10 lg:py-12">
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[305px_minmax(0,1fr)] xl:grid-cols-[325px_minmax(0,1fr)] xl:gap-11">
          {/* ---------- DESKTOP INTERACTIVE STICKY SIDEBAR TOC ---------- */}
          <aside className="hiilbox-no-print sticky top-24 hidden lg:block">
            <div className="flex max-h-[calc(100vh-7.5rem)] flex-col overflow-hidden rounded-3xl border border-border bg-card text-card-foreground shadow-[0_12px_36px_var(--color-shadow-light)]">
              <div className="border-b border-border px-5 pt-5 pb-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-extrabold tracking-tight text-heading">
                    <Icon
                      icon="solar:widget-5-bold-duotone"
                      className="h-4 w-4 text-primary"
                    />
                    Table of Contents
                  </span>
                  <span className="rounded-full bg-lightprimary px-2.5 py-0.5 text-[11px] font-extrabold text-primary dark:bg-primary/20">
                    {scrollProgress}%
                  </span>
                </div>

                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle dark:bg-dark">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-200"
                    style={{ width: `${scrollProgress}%` }}
                  />
                </div>

                <div className="relative mt-3.5 flex items-center">
                  <Icon
                    icon="solar:magnifer-linear"
                    className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted-foreground"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter sections..."
                    style={{ fontSize: "16px" }}
                    className="h-9 w-full rounded-xl border border-border bg-surface-subtle pl-9 pr-7 text-xs font-medium text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/20 dark:bg-dark dark:focus:bg-dark"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear filter"
                      className="absolute right-2 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:text-heading"
                    >
                      <Icon
                        icon="solar:close-circle-bold"
                        className="h-3.5 w-3.5"
                      />
                    </button>
                  )}
                </div>
              </div>

              <nav
                ref={desktopTocListRef}
                aria-label="Table of contents"
                className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 py-3 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border"
              >
                {filteredSections.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                    No sections match &ldquo;{searchQuery}&rdquo;
                  </p>
                ) : (
                  <ul className="space-y-0.5">
                    {filteredSections.map((sec) => {
                      const secIdx = tocSections.findIndex(
                        (s) => s.id === sec.id
                      );
                      const isActive = sec.id === activeSectionId;
                      const isPassed = secIdx < activeSectionIndex;
                      const showSubs =
                        sec.subheadings.length > 0 &&
                        (Boolean(normalizedQuery) ||
                          (expandedSections[sec.id] ?? isActive));

                      return (
                        <li key={sec.id}>
                          <div
                            ref={(el) => {
                              desktopItemRefs.current[sec.id] = el;
                            }}
                            className={`group relative flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 transition-all ${
                              isActive
                                ? "bg-lightprimary text-primary dark:bg-primary/20"
                                : "text-muted-foreground hover:bg-surface-subtle hover:text-heading dark:hover:bg-dark/60"
                            }`}
                          >
                            {isActive && (
                              <span
                                aria-hidden="true"
                                className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-primary"
                              />
                            )}

                            <button
                              type="button"
                              onClick={() => jumpToHeading(sec.id, sec.id)}
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                            >
                              <span
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-extrabold transition-colors ${
                                  isActive
                                    ? "bg-primary text-white shadow-xs"
                                    : isPassed
                                      ? "bg-lightprimary text-primary dark:bg-primary/20"
                                      : "bg-surface-subtle text-muted-foreground dark:bg-dark"
                                }`}
                              >
                                {sec.number ? (
                                  sec.number
                                ) : (
                                  <Icon
                                    icon="solar:hand-heart-bold"
                                    className="h-3.5 w-3.5"
                                  />
                                )}
                              </span>
                              <span
                                className={`truncate text-[13px] leading-snug ${
                                  isActive ? "font-extrabold" : "font-semibold"
                                }`}
                              >
                                {sec.title}
                              </span>
                            </button>

                            {sec.subheadings.length > 0 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandSection(sec.id)}
                                aria-label={`Toggle subsections for ${sec.title}`}
                                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-heading dark:hover:bg-dark"
                              >
                                <Icon
                                  icon="solar:alt-arrow-down-linear"
                                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                                    showSubs ? "rotate-180 text-primary" : ""
                                  }`}
                                />
                              </button>
                            )}
                          </div>

                          {showSubs && (
                            <ul className="mt-0.5 mb-1.5 ml-5 space-y-0.5 border-l border-primary/25 pl-2.5">
                              {sec.subheadings
                                .filter(
                                  (sub) =>
                                    !normalizedQuery ||
                                    sec.fullTitle
                                      .toLowerCase()
                                      .includes(normalizedQuery) ||
                                    sub.title
                                      .toLowerCase()
                                      .includes(normalizedQuery)
                                )
                                .map((sub) => {
                                  const isSubActive = activeSubId === sub.id;
                                  return (
                                    <li
                                      key={sub.id}
                                      ref={(el) => {
                                        desktopItemRefs.current[sub.id] = el;
                                      }}
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          jumpToHeading(sub.id, sec.id)
                                        }
                                        className={`w-full cursor-pointer rounded-lg px-2 py-1.5 text-left text-xs leading-snug transition-colors ${
                                          isSubActive
                                            ? "bg-lightprimary font-bold text-primary dark:bg-primary/15"
                                            : "font-medium text-muted-foreground hover:bg-surface-subtle hover:text-heading dark:hover:bg-dark/50"
                                        }`}
                                      >
                                        {sub.title}
                                      </button>
                                    </li>
                                  );
                                })}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </nav>

              <div className="flex items-center justify-between gap-2 border-t border-border bg-surface-subtle/70 px-4 py-3 dark:bg-dark/40">
                <button
                  type="button"
                  onClick={() =>
                    window.scrollTo({ top: 0, behavior: "smooth" })
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-muted-foreground transition-colors hover:text-primary"
                >
                  <Icon icon="solar:arrow-up-linear" className="h-3.5 w-3.5" />
                  Top
                </button>

                <Link
                  href={companionHref}
                  className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                >
                  {companionLabel}
                  <Icon
                    icon="solar:arrow-right-linear"
                    className="h-3.5 w-3.5"
                  />
                </Link>
              </div>
            </div>
          </aside>

          {/* ---------- SERVER-RENDERED LEGAL DOCUMENT SLOT ---------- */}
          <div ref={articleRef} className="w-full min-w-0">
            {children}
          </div>
        </div>
      </div>

      {/* ================= MOBILE THUMB-ZONE FLOATING TOC PILL ================= */}
      {showFloatingToc && !mobileSheetOpen && (
        <div
          style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }}
          className="hiilbox-no-print fixed right-4 bottom-5 z-40 flex items-center overflow-hidden rounded-full border border-border bg-card/95 text-heading shadow-[0_14px_34px_var(--color-shadow-lg)] ring-1 ring-primary/20 backdrop-blur-md lg:hidden animate-in fade-in slide-in-from-bottom-3 duration-200"
        >
          <button
            type="button"
            onClick={() => setMobileSheetOpen(true)}
            className="flex min-h-[46px] cursor-pointer items-center gap-2.5 pl-3.5 pr-3 text-xs font-extrabold text-heading"
          >
            <svg
              width={ringSize}
              height={ringSize}
              viewBox={`0 0 ${ringSize} ${ringSize}`}
              className="-rotate-90 shrink-0"
            >
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                className="text-border"
                strokeWidth={ringStroke}
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                className="text-primary"
                strokeWidth={ringStroke}
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashoffset}
              />
            </svg>
            <span>Contents</span>
          </button>

          <span className="h-5 w-px bg-border" aria-hidden="true" />

          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            aria-label="Scroll back to top"
            className="flex min-h-[46px] w-11 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:text-primary"
          >
            <Icon icon="solar:arrow-up-linear" className="h-4 w-4" />
          </button>
        </div>
      )}

      {mounted &&
        typeof document !== "undefined" &&
        mobileBottomSheet &&
        createPortal(mobileBottomSheet, document.body)}
    </>
  );
}