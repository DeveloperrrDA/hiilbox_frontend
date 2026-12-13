"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Dialog, DialogPanel } from "@headlessui/react";
import { Icon } from "@iconify/react";
import { getYouTubeId } from "@/lib/youtube";

const HIILBOX_LOGO_URL =
  "https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp";

interface MediaItem {
  id: string;
  type: "video" | "image";
  url: string;
  thumbnail: string;
  youtubeId?: string;
}

export interface CampaignMediaSliderProps {
  video?: { url?: string | null } | null;
  images?: Array<{
    url?: string | null;
    src?: string | null;
    sizes?: {
      large?: { url?: string | null };
      medium?: { url?: string | null };
    };
  }> | null;
  title: string;
  fallbackImage?: string | null;
  fundraiserName?: string;
  fundraiserInitial?: string;
  totalDonations?: number;
  category?: string | null;
}

function formatCompactCount(num: number): string {
  if (num >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (num >= 1_000) {
    return `${(num / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return num.toLocaleString();
}

export default function CampaignMediaSlider({
  video,
  images,
  title,
  fallbackImage,
  fundraiserName,
  fundraiserInitial,
  totalDonations = 0,
  category,
}: CampaignMediaSliderProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Track whether each image is portrait/tall so we preserve full faces & documents over ambient blur
  const [portraitMap, setPortraitMap] = useState<Record<string, boolean>>({});
  // Track YouTube maxres fallback -> hqdefault if maxres returns 120px placeholder
  const [ytFallbackMap, setYtFallbackMap] = useState<Record<string, boolean>>(
    {}
  );

  // Custom filmstrip scrollbar metrics & interaction state
  const [scrollMetrics, setScrollMetrics] = useState({
    canScroll: false,
    thumbWidthPct: 100,
    thumbLeftPct: 0,
  });
  const [isMouseHovered, setIsMouseHovered] = useState(false);
  const [isTransientActive, setIsTransientActive] = useState(false);
  const [isDraggingThumb, setIsDraggingThumb] = useState(false);

  const filmstripRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const hideScrollbarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const isTouchingStripRef = useRef(false);
  const hasMountedRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);

  const mediaList = useMemo<MediaItem[]>(() => {
    const items: MediaItem[] = [];
    const seenUrls = new Set<string>();

    // 1. Add YouTube Video First (if present)
    const youtubeId = video?.url ? getYouTubeId(video.url) : null;
    if (youtubeId) {
      items.push({
        id: `yt-${youtubeId}`,
        type: "video",
        url: `https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
        thumbnail: `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg`,
        youtubeId,
      });
    }

    // 2. Deduplicated Campaign Images
    if (Array.isArray(images)) {
      images.forEach((img, idx) => {
        const rawUrl = (
          img?.url ||
          img?.src ||
          img?.sizes?.large?.url ||
          img?.sizes?.medium?.url ||
          ""
        ).trim();
        if (rawUrl && !seenUrls.has(rawUrl)) {
          seenUrls.add(rawUrl);
          items.push({
            id: `img-${idx}-${rawUrl}`,
            type: "image",
            url: rawUrl,
            thumbnail: img?.sizes?.medium?.url?.trim() || rawUrl,
          });
        }
      });
    }

    // 3. Fallback Hero Image (if not already in list)
    const cleanFallback = (fallbackImage || "").trim();
    if (cleanFallback && !seenUrls.has(cleanFallback) && items.length === 0) {
      items.push({
        id: `fallback-${cleanFallback}`,
        type: "image",
        url: cleanFallback,
        thumbnail: cleanFallback,
      });
    }

    return items;
  }, [video?.url, images, fallbackImage]);

  const safeIndex =
    mediaList.length > 0 ? Math.min(activeIndex, mediaList.length - 1) : 0;
  const activeMedia = mediaList[safeIndex];

  const updateScrollMetrics = useCallback(() => {
    const el = filmstripRef.current;
    if (!el) return;

    const { clientWidth, scrollWidth, scrollLeft } = el;
    const maxScroll = scrollWidth - clientWidth;
    const canScroll = maxScroll > 2;

    if (!canScroll) {
      setScrollMetrics((prev) =>
        !prev.canScroll
          ? prev
          : { canScroll: false, thumbWidthPct: 100, thumbLeftPct: 0 }
      );
      return;
    }

    const visibleRatio = clientWidth / scrollWidth;
    const thumbWidthPct = Math.max(18, Math.min(100, visibleRatio * 100));
    const progress = Math.min(1, Math.max(0, scrollLeft / maxScroll));
    const thumbLeftPct = progress * (100 - thumbWidthPct);

    setScrollMetrics({
      canScroll: true,
      thumbWidthPct,
      thumbLeftPct,
    });
  }, []);

  const scheduleScrollbarHide = useCallback((delayMs = 1100) => {
    if (hideScrollbarTimerRef.current) {
      clearTimeout(hideScrollbarTimerRef.current);
    }
    hideScrollbarTimerRef.current = setTimeout(() => {
      if (!isTouchingStripRef.current) {
        setIsTransientActive(false);
      }
    }, delayMs);
  }, []);

  const revealScrollbarForInteraction = useCallback(
    (keepOpen = false) => {
      if (hideScrollbarTimerRef.current) {
        clearTimeout(hideScrollbarTimerRef.current);
      }
      setIsTransientActive(true);
      if (!keepOpen) {
        scheduleScrollbarHide(1100);
      }
    },
    [scheduleScrollbarHide]
  );

  useEffect(() => {
    return () => {
      if (hideScrollbarTimerRef.current) {
        clearTimeout(hideScrollbarTimerRef.current);
      }
    };
  }, []);

  // Measure filmstrip overflow on mount & resize
  useEffect(() => {
    const el = filmstripRef.current;
    if (!el) return;

    updateScrollMetrics();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateScrollMetrics);
      return () => window.removeEventListener("resize", updateScrollMetrics);
    }

    const observer = new ResizeObserver(() => {
      updateScrollMetrics();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [mediaList.length, updateScrollMetrics]);

  const goToSlide = useCallback(
    (nextIdx: number) => {
      if (mediaList.length <= 1) return;
      const wrapped = (nextIdx + mediaList.length) % mediaList.length;
      setActiveIndex(wrapped);
      setIsVideoPlaying(false);
    },
    [mediaList.length]
  );

  const handlePrev = useCallback(() => {
    goToSlide(safeIndex - 1);
  }, [goToSlide, safeIndex]);

  const handleNext = useCallback(() => {
    goToSlide(safeIndex + 1);
  }, [goToSlide, safeIndex]);

  // Center active thumbnail inside the filmstrip without flashing scrollbar on initial page load
  useEffect(() => {
    const container = filmstripRef.current;
    const activeThumb = thumbRefs.current[safeIndex];
    if (!container || !activeThumb) return;

    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      updateScrollMetrics();
      return;
    }

    const targetLeft =
      activeThumb.offsetLeft -
      container.clientWidth / 2 +
      activeThumb.clientWidth / 2;

    isProgrammaticScrollRef.current = true;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: "smooth",
    });

    const resetTimer = setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 450);

    return () => clearTimeout(resetTimer);
  }, [safeIndex, updateScrollMetrics]);

  // Keyboard navigation when Lightbox is open
  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") handlePrev();
      if (e.key === "ArrowRight") handleNext();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, handlePrev, handleNext]);

  // Touch swipe handlers on main hero stage (ignores vertical scroll gestures)
  const onTouchStart = (e: React.TouchEvent) => {
    if (isVideoPlaying) return;
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current || isVideoPlaying) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) handleNext();
      else handlePrev();
    }
  };

  // Click on custom scrollbar track to jump
  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = filmstripRef.current;
    const track = trackRef.current;
    if (!container || !track || !scrollMetrics.canScroll) return;

    revealScrollbarForInteraction(false);
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;

    const clickPct = ((e.clientX - rect.left) / rect.width) * 100;
    const travelRange = Math.max(1, 100 - scrollMetrics.thumbWidthPct);
    const targetProgress = Math.min(
      1,
      Math.max(0, (clickPct - scrollMetrics.thumbWidthPct / 2) / travelRange)
    );

    container.scrollTo({
      left: targetProgress * (container.scrollWidth - container.clientWidth),
      behavior: "smooth",
    });
  };

  // Drag custom scrollbar thumb smoothly on desktop or touch
  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();

    const container = filmstripRef.current;
    const track = trackRef.current;
    if (!container || !track || !scrollMetrics.canScroll) return;

    setIsDraggingThumb(true);
    if (hideScrollbarTimerRef.current) {
      clearTimeout(hideScrollbarTimerRef.current);
    }

    const startX = e.clientX;
    const startScrollLeft = container.scrollLeft;
    const thumbWidthPct = scrollMetrics.thumbWidthPct;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const trackWidth = track.getBoundingClientRect().width;
      if (trackWidth <= 0) return;

      const thumbPx = (thumbWidthPct / 100) * trackWidth;
      const usableTrackPx = Math.max(1, trackWidth - thumbPx);
      const maxScroll = container.scrollWidth - container.clientWidth;
      const deltaX = moveEvent.clientX - startX;

      container.scrollLeft =
        startScrollLeft + (deltaX / usableTrackPx) * maxScroll;
    };

    const onPointerUp = () => {
      setIsDraggingThumb(false);
      scheduleScrollbarHide(900);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const resolvePosterUrl = (item: MediaItem) => {
    if (item.type === "video" && item.youtubeId) {
      return ytFallbackMap[item.youtubeId]
        ? `https://i.ytimg.com/vi/${item.youtubeId}/hqdefault.jpg`
        : item.thumbnail;
    }
    return item.url;
  };

  const handleImageLoad = (
    item: MediaItem,
    e: React.SyntheticEvent<HTMLImageElement>
  ) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;

    // YouTube returns a 120x90 placeholder when maxresdefault does not exist
    if (item.type === "video" && item.youtubeId && naturalWidth <= 120) {
      setYtFallbackMap((prev) => ({ ...prev, [item.youtubeId!]: true }));
      return;
    }

    if (naturalWidth > 0 && naturalHeight > 0) {
      const ratio = naturalWidth / naturalHeight;
      const isPortraitOrSquare = ratio < 1.28;
      setPortraitMap((prev) =>
        prev[item.id] === isPortraitOrSquare
          ? prev
          : { ...prev, [item.id]: isPortraitOrSquare }
      );
    }
  };

  // Branded Fallback if Campaign Has Zero Media
  if (!activeMedia) {
    return (
      <div className="relative mb-6 lg:mb-8 flex aspect-[4/4.3] sm:aspect-[16/9] w-full max-w-full flex-col items-center justify-center overflow-hidden lg:rounded-[22px] bg-gradient-to-br from-[#022A15] via-[#044A25] to-[#021f12] p-6 text-white">
        <img
          src={HIILBOX_LOGO_URL}
          alt="HiilBox"
          className="h-10 w-auto object-contain opacity-95"
        />
        <p className="mt-4 max-w-md text-center text-lg font-extrabold leading-snug lg:hidden">
          {title}
        </p>
      </div>
    );
  }

  const activePoster = resolvePosterUrl(activeMedia);
  const isPortrait = Boolean(portraitMap[activeMedia.id]);
  const showMobileOverlay = !isVideoPlaying;
  const showCustomScrollbar =
    scrollMetrics.canScroll &&
    (isMouseHovered || isTransientActive || isDraggingThumb);

  return (
    <>
      <div className="w-full min-w-0 max-w-full overflow-hidden select-none">
        {/* MAIN STAGE: Immersive 4:4.5 Hero on Mobile, Rounded 16:9 Cinema Stage on Desktop */}
        <div
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          className="group relative w-full aspect-[1/1] sm:aspect-[16/10] lg:aspect-[16/9] overflow-hidden rounded-none lg:rounded-[22px] bg-[#0B131E] lg:ring-1 lg:ring-black/5 dark:lg:ring-white/10 lg:shadow-[0_12px_36px_rgba(17,28,45,0.08)]"
        >
          {/* 1. Ambient Color-Matched Blurred Backdrop */}
          <img
            src={activePoster}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full scale-100 object-contain blur-2xl saturate-125 brightness-[0.68] transition-all duration-500"
          />

          {/* 2. Primary Media Layer */}
          {activeMedia.type === "video" && isVideoPlaying ? (
            <iframe
              src={activeMedia.url}
              title={title}
              className="absolute inset-0 z-20 h-full w-full border-0 bg-black"
              allowFullScreen
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            />
          ) : (
            <div
              onClick={() => {
                if (activeMedia.type === "video") {
                  setIsVideoPlaying(true);
                } else {
                  setLightboxOpen(true);
                }
              }}
              className="relative z-10 flex h-full w-full cursor-pointer items-center justify-center"
            >
              <img
                key={activeMedia.id}
                src={activePoster}
                alt={title}
                onLoad={(e) => handleImageLoad(activeMedia, e)}
                onError={() => {
                  if (activeMedia.type === "video" && activeMedia.youtubeId) {
                    setYtFallbackMap((prev) => ({
                      ...prev,
                      [activeMedia.youtubeId!]: true,
                    }));
                  }
                }}
                className={`h-full w-full transition-transform duration-500 ${
                  isPortrait
                    ? "object-contain drop-shadow-[0_12px_32px_rgba(0,0,0,0.45)]"
                    : "object-contain"
                }`}
              />

              {/* Custom Lite YouTube Play Button */}
              {activeMedia.type === "video" && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/20 transition-colors group-hover:bg-black/30">
                  <span className="relative flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center">
                    <span className="absolute inset-0 animate-ping rounded-full bg-[#01A14B]/40 duration-1000" />
                    <span className="relative flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-full border border-white/40 bg-[#01A14B]/95 text-white shadow-[0_14px_34px_rgba(1,161,75,0.5)] backdrop-blur-md transition-transform duration-200 group-hover:scale-108">
                      <Icon
                        icon="solar:play-bold"
                        className="ml-1 h-7 w-7 sm:h-8 sm:w-8"
                      />
                    </span>
                  </span>
                  <span className="mt-3 rounded-full border border-white/25 bg-black/55 px-3.5 py-1 text-xs font-bold tracking-wide text-white backdrop-blur-md">
                    Watch story video
                  </span>
                </div>
              )}
            </div>
          )}

          {/* 3. Top Bar: Mobile Organizer Pill (Left) + Counter & Fullscreen Expand (Right) */}
          {showMobileOverlay && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 bg-gradient-to-b from-black/65 via-black/25 to-transparent p-4 lg:from-black/35 lg:via-transparent lg:p-4">
              {fundraiserName ? (
                <div className="flex min-w-0 items-center gap-2.5 lg:hidden">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/35 bg-[#01A14B] text-xs font-extrabold text-white shadow-sm">
                    {fundraiserInitial ||
                      fundraiserName.charAt(0).toUpperCase()}
                  </span>
                  <p className="truncate text-[13.5px] font-semibold text-white drop-shadow-xs">
                    <span className="font-extrabold">{fundraiserName}</span> is
                    organizing
                  </p>
                </div>
              ) : (
                <span className="lg:hidden" />
              )}

              <span className="hidden lg:block" />

              {/* Top-Right Counter & Fullscreen Zoom Trigger */}
              <div className="pointer-events-auto flex shrink-0 items-center gap-2">
                {mediaList.length > 1 && (
                  <span className="rounded-full border border-white/20 bg-black/50 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-md">
                    {safeIndex + 1} / {mediaList.length}
                  </span>
                )}
                {activeMedia.type === "image" && (
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    aria-label="View full screen image"
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-md transition-all hover:bg-black/75 hover:scale-105"
                  >
                    <Icon
                      icon="solar:maximize-square-minimalistic-linear"
                      className="h-4 w-4"
                    />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 4. Mobile Bottom Cinematic Gradient: Campaign Title + Social Proof Badges + Pill Dots */}
          {showMobileOverlay && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col justify-end bg-gradient-to-t from-black/90 via-black/55 to-transparent px-4 sm:px-5 pb-4 pt-16 lg:hidden">
              <h2 className="text-center text-[21px] sm:text-2xl font-extrabold leading-snug tracking-tight text-white drop-shadow-sm line-clamp-3">
                {title}
              </h2>

              {/* Social Proof & Protection Pills */}
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                {totalDonations > 0 && (
                  <span className="rounded-md bg-black/65 px-2.5 py-1 text-xs font-extrabold text-white backdrop-blur-md">
                    {formatCompactCount(totalDonations)}{" "}
                    {totalDonations === 1 ? "donation" : "donations"}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 rounded-md bg-black/65 px-2.5 py-1 text-xs font-bold text-emerald-300 backdrop-blur-md">
                  <Icon icon="solar:shield-check-bold" className="h-3.5 w-3.5" />
                  Verified campaign
                </span>
                {category && (
                  <span className="rounded-md bg-black/65 px-2.5 py-1 text-xs font-semibold text-white/90 backdrop-blur-md">
                    {category}
                  </span>
                )}
              </div>

              {/* Mobile Pill-Dot Pagination */}
              {mediaList.length > 1 && (
                <div className="pointer-events-auto mt-3.5 flex items-center justify-center gap-1.5">
                  {mediaList.map((item, idx) => {
                    const isActive = idx === safeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          goToSlide(idx);
                        }}
                        aria-label={`Go to slide ${idx + 1}`}
                        className={`h-1.5 rounded-full transition-all duration-300 ${
                          isActive
                            ? "w-6 bg-white shadow-xs"
                            : "w-1.5 bg-white/50 hover:bg-white/80"
                        }`}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 5. Desktop Bottom Bar: Pill Dots (Bottom-Left) + Paired Circular Arrows (Bottom-Right) */}
          {mediaList.length > 1 && !isVideoPlaying && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 hidden lg:flex items-center justify-between bg-gradient-to-t from-black/65 via-black/20 to-transparent px-5 pb-4 pt-10">
              <div className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-black/35 px-3 py-1.5 backdrop-blur-md">
                {mediaList.map((item, idx) => {
                  const isActive = idx === safeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        goToSlide(idx);
                      }}
                      aria-label={`Go to slide ${idx + 1}`}
                      className={`cursor-pointer h-1.5 rounded-full transition-all duration-300 ${
                        isActive
                          ? "w-6 bg-white"
                          : "w-1.5 bg-white/50 hover:bg-white/85"
                      }`}
                    />
                  );
                })}
              </div>

              <div className="pointer-events-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePrev();
                  }}
                  aria-label="Previous media"
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-all hover:bg-[#01A14B] hover:border-[#01A14B] active:scale-95"
                >
                  <Icon icon="solar:arrow-left-linear" className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleNext();
                  }}
                  aria-label="Next media"
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-all hover:bg-[#01A14B] hover:border-[#01A14B] active:scale-95"
                >
                  <Icon icon="solar:arrow-right-linear" className="h-5 w-5" />
                </button>
              </div>
            </div>
          )}

          {/* Compact Slide Switcher Pill while Video Is Actively Playing */}
          {mediaList.length > 1 && isVideoPlaying && (
            <div className="absolute right-3 top-3 z-30 flex items-center gap-1.5 rounded-full border border-white/20 bg-black/70 px-2 py-1 backdrop-blur-md">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous slide"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white hover:bg-white/20"
              >
                <Icon icon="solar:arrow-left-linear" className="h-4 w-4" />
              </button>
              <span className="px-1 text-[11px] font-bold text-white">
                {safeIndex + 1}/{mediaList.length}
              </span>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next slide"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white hover:bg-white/20"
              >
                <Icon icon="solar:arrow-right-linear" className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* MOBILE + DESKTOP FILMSTRIP THUMBNAIL CARDS + ON-INTERACTION CUSTOM SCROLLBAR */}
        {mediaList.length > 1 && (
          <div
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") {
                setIsMouseHovered(true);
                updateScrollMetrics();
              }
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") {
                setIsMouseHovered(false);
              }
            }}
            onTouchStart={() => {
              isTouchingStripRef.current = true;
              updateScrollMetrics();
              revealScrollbarForInteraction(true);
            }}
            onTouchEnd={() => {
              isTouchingStripRef.current = false;
              scheduleScrollbarHide(1100);
            }}
            onTouchCancel={() => {
              isTouchingStripRef.current = false;
              scheduleScrollbarHide(1100);
            }}
            onWheel={() => {
              revealScrollbarForInteraction(false);
            }}
            className="mt-2.5 lg:mt-3.5 w-full min-w-0 max-w-full"
          >
            <div
              ref={filmstripRef}
              onScroll={() => {
                updateScrollMetrics();
                if (!isProgrammaticScrollRef.current) {
                  revealScrollbarForInteraction(isTouchingStripRef.current);
                }
              }}
              className="relative flex w-full min-w-0 max-w-full items-center gap-2.5 lg:gap-3 overflow-x-auto overscroll-x-contain px-4 sm:px-6 lg:px-1 py-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              {mediaList.map((item, idx) => {
                const isActive = idx === safeIndex;
                const thumbSrc =
                  item.type === "video" && item.youtubeId
                    ? ytFallbackMap[item.youtubeId]
                      ? `https://i.ytimg.com/vi/${item.youtubeId}/hqdefault.jpg`
                      : `https://i.ytimg.com/vi/${item.youtubeId}/mqdefault.jpg`
                    : item.thumbnail;

                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      thumbRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => {
                      revealScrollbarForInteraction(false);
                      goToSlide(idx);
                    }}
                    aria-label={
                      item.type === "video"
                        ? "Play campaign video"
                        : `View photo ${idx + 1}`
                    }
                    className={`group/thumb relative h-[58px] w-[86px] sm:h-[60px] sm:w-[92px] lg:h-[62px] lg:w-[96px] shrink-0 cursor-pointer overflow-hidden rounded-xl transition-all duration-200 ${
                      isActive
                        ? "ring-2 ring-[#01A14B] ring-offset-2 ring-offset-white dark:ring-offset-darkgray opacity-100 scale-[1.02]"
                        : "opacity-70 hover:opacity-100 ring-1 ring-black/10 dark:ring-white/15"
                    }`}
                  >
                    <img
                      src={thumbSrc}
                      alt={`${title} thumbnail ${idx + 1}`}
                      onLoad={updateScrollMetrics}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover/thumb:scale-105"
                    />

                    {item.type === "video" && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#01A14B] text-white shadow-md">
                          <Icon
                            icon="solar:play-bold"
                            className="ml-0.5 h-3.5 w-3.5"
                          />
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Sleek Custom Pill Scrollbar (Appears only while interacting with the cards) */}
            {scrollMetrics.canScroll && (
              <div
                aria-hidden="true"
                className={`px-4 sm:px-6 lg:px-1 pt-0.5 transition-opacity duration-300 ${
                  showCustomScrollbar
                    ? "opacity-100"
                    : "pointer-events-none opacity-0"
                }`}
              >
                <div
                  ref={trackRef}
                  onPointerDown={handleTrackPointerDown}
                  className="relative h-1 lg:h-1.5 w-full cursor-pointer overflow-hidden rounded-full bg-gray-200/85 dark:bg-white/10"
                >
                  <div
                    onPointerDown={handleThumbPointerDown}
                    style={{
                      width: `${scrollMetrics.thumbWidthPct}%`,
                      left: `${scrollMetrics.thumbLeftPct}%`,
                    }}
                    className={`absolute inset-y-0 rounded-full transition-colors duration-150 ${
                      isDraggingThumb
                        ? "cursor-grabbing bg-[#018b41] dark:bg-emerald-300"
                        : "cursor-grab bg-[#01A14B]/85 hover:bg-[#01A14B] dark:bg-emerald-400/85 dark:hover:bg-emerald-400"
                    }`}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* FULLSCREEN LIGHTBOX INSPECTOR */}
      <Dialog
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        className="relative z-[9999]"
      >
        <div
          className="fixed inset-0 bg-black/92 backdrop-blur-md"
          aria-hidden="true"
        />

        <div className="fixed inset-0 flex flex-col justify-between p-4 sm:p-6">
          <div className="flex items-center justify-between gap-4 text-white">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white/95">
                {title}
              </p>
              {mediaList.length > 1 && (
                <p className="text-xs text-white/60">
                  {safeIndex + 1} of {mediaList.length}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close fullscreen gallery"
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/25"
            >
              <Icon icon="solar:close-circle-linear" className="h-6 w-6" />
            </button>
          </div>

          <DialogPanel
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            className="relative mx-auto flex min-h-0 w-full max-w-5xl flex-1 items-center justify-center py-4"
          >
            {activeMedia.type === "video" ? (
              <div className="aspect-video w-full max-w-4xl overflow-hidden rounded-2xl bg-black shadow-2xl">
                <iframe
                  src={activeMedia.url}
                  title={title}
                  className="h-full w-full border-0"
                  allowFullScreen
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                />
              </div>
            ) : (
              <img
                src={activeMedia.url}
                alt={title}
                className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
              />
            )}

            {mediaList.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous media"
                  className="absolute left-1 sm:left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur-md transition-colors hover:bg-[#01A14B]"
                >
                  <Icon icon="solar:arrow-left-linear" className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next media"
                  className="absolute right-1 sm:right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur-md transition-colors hover:bg-[#01A14B]"
                >
                  <Icon icon="solar:arrow-right-linear" className="h-5 w-5" />
                </button>
              </>
            )}
          </DialogPanel>

          {mediaList.length > 1 && (
            <div className="mx-auto flex max-w-full items-center gap-2.5 overflow-x-auto py-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
              {mediaList.map((item, idx) => {
                const isActive = idx === safeIndex;
                const thumbSrc =
                  item.type === "video" && item.youtubeId
                    ? `https://i.ytimg.com/vi/${item.youtubeId}/mqdefault.jpg`
                    : item.thumbnail;
                return (
                  <button
                    key={`lb-${item.id}`}
                    type="button"
                    onClick={() => goToSlide(idx)}
                    className={`relative h-12 w-18 shrink-0 cursor-pointer overflow-hidden rounded-lg transition-all ${
                      isActive
                        ? "ring-2 ring-[#01A14B] opacity-100"
                        : "opacity-50 hover:opacity-85"
                    }`}
                  >
                    <img
                      src={thumbSrc}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}