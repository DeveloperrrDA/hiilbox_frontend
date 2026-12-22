"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { register } from "@/lib/auth";
import FullLogo from "@/app/(DashboardLayout)/layout/shared/logo/FullLogo";
import { Icon } from "@iconify/react";
import SocialButtons from "@/app/auth/authforms/SocialButtons";
import SignupSidebarPart from "@/app/auth/auth1/SignupSidebarPart";

const TURNSTILE_SITE_KEY = (
  process.env.NEXT_PUBLIC_KYC_TURNSTILE_SITE_KEY || ""
).trim();

interface TurnstileRenderOptions {
  sitekey: string;
  action?: string;
  theme?: "light" | "dark" | "auto";
  size?: "normal" | "compact" | "flexible";
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
}

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: TurnstileRenderOptions
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

function getTurnstile(): TurnstileApi | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { turnstile?: TurnstileApi }).turnstile;
}

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (getTurnstile()) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]'
    );

    if (existing) {
      if (getTurnstile()) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => {
          turnstileScriptPromise = null;
          reject(new Error("Failed to load Cloudflare Turnstile."));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error("Failed to load Cloudflare Turnstile."));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export default function SignupPage() {
  const router = useRouter();
  const [userType, setUserType] = useState<"donor" | "fundraiser">("donor");

  useEffect(() => {
    const type = new URLSearchParams(window.location.search).get("type");
    if (type === "fundraiser") setUserType("fundraiser");
  }, []);

  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    username: "",
    email: "",
    password: "",
    password_confirmation: "",
  });

  const [turnstileToken, setTurnstileToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [showPassword] = useState(false);

  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  // Custom vertical card scrollbar state & refs
  const [scrollMetrics, setScrollMetrics] = useState({
    canScroll: false,
    thumbHeightPct: 100,
    thumbTopPct: 0,
  });
  const [isScrollbarActive, setIsScrollbarActive] = useState(false);
  const [isTrackHovered, setIsTrackHovered] = useState(false);
  const [isDraggingThumb, setIsDraggingThumb] = useState(false);

  const cardScrollRef = useRef<HTMLDivElement | null>(null);
  const cardContentRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const hideScrollbarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const isTouchingCardRef = useRef(false);

  const resetTurnstile = useCallback(() => {
    setTurnstileToken("");
    const api = getTurnstile();
    if (api && widgetIdRef.current) {
      try {
        api.reset(widgetIdRef.current);
      } catch {
        // Ignore reset errors if widget was unmounted
      }
    }
  }, []);

  const updateScrollMetrics = useCallback(() => {
    const el = cardScrollRef.current;
    if (!el) return;

    const { clientHeight, scrollHeight, scrollTop } = el;
    const maxScroll = scrollHeight - clientHeight;
    const canScroll = maxScroll > 2;

    if (!canScroll) {
      setScrollMetrics((prev) =>
        !prev.canScroll
          ? prev
          : { canScroll: false, thumbHeightPct: 100, thumbTopPct: 0 }
      );
      return;
    }

    const visibleRatio = clientHeight / scrollHeight;
    const thumbHeightPct = Math.max(16, Math.min(100, visibleRatio * 100));
    const progress = Math.min(1, Math.max(0, scrollTop / maxScroll));
    const thumbTopPct = progress * (100 - thumbHeightPct);

    setScrollMetrics({
      canScroll: true,
      thumbHeightPct,
      thumbTopPct,
    });
  }, []);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !turnstileContainerRef.current) return;

    let cancelled = false;

    const mountWidget = () => {
      const api = getTurnstile();
      const container = turnstileContainerRef.current;
      if (cancelled || !api || !container) return;

      if (widgetIdRef.current) {
        try {
          api.remove(widgetIdRef.current);
        } catch {
          // Ignore cleanup errors
        }
        widgetIdRef.current = null;
      }
      container.innerHTML = "";

      const isDark = document.documentElement.classList.contains("dark");

      widgetIdRef.current = api.render(container, {
        sitekey: TURNSTILE_SITE_KEY,
        action: "signup",
        theme: isDark ? "dark" : "light",
        size: "flexible",
        callback: (token: string) => {
          if (!cancelled) {
            setTurnstileToken(token);
            setError("");
            updateScrollMetrics();
          }
        },
        "expired-callback": () => {
          if (!cancelled) {
            setTurnstileToken("");
          }
        },
        "error-callback": () => {
          if (!cancelled) {
            setTurnstileToken("");
            setError(
              "Security check could not be completed. Please refresh and try again."
            );
          }
        },
      });

      updateScrollMetrics();
    };

    loadTurnstileScript()
      .then(mountWidget)
      .catch(() => {
        if (!cancelled) {
          setError("Unable to load security verification. Please refresh.");
        }
      });

    let lastDark = document.documentElement.classList.contains("dark");
    const observer = new MutationObserver(() => {
      const nextDark = document.documentElement.classList.contains("dark");
      if (nextDark !== lastDark) {
        lastDark = nextDark;
        setTurnstileToken("");
        mountWidget();
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => {
      cancelled = true;
      observer.disconnect();
      const api = getTurnstile();
      if (api && widgetIdRef.current) {
        try {
          api.remove(widgetIdRef.current);
        } catch {
          // Ignore cleanup errors
        }
        widgetIdRef.current = null;
      }
    };
  }, [updateScrollMetrics]);

  const scheduleScrollbarHide = useCallback((delayMs = 1100) => {
    if (hideScrollbarTimerRef.current) {
      clearTimeout(hideScrollbarTimerRef.current);
    }
    hideScrollbarTimerRef.current = setTimeout(() => {
      if (!isTouchingCardRef.current) {
        setIsScrollbarActive(false);
      }
    }, delayMs);
  }, []);

  const revealScrollbar = useCallback(
    (keepOpen = false) => {
      if (hideScrollbarTimerRef.current) {
        clearTimeout(hideScrollbarTimerRef.current);
      }
      setIsScrollbarActive(true);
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

  useEffect(() => {
    const scrollEl = cardScrollRef.current;
    const contentEl = cardContentRef.current;
    if (!scrollEl) return;

    updateScrollMetrics();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateScrollMetrics);
      return () => window.removeEventListener("resize", updateScrollMetrics);
    }

    const observer = new ResizeObserver(() => {
      updateScrollMetrics();
    });

    observer.observe(scrollEl);
    if (contentEl) observer.observe(contentEl);

    return () => observer.disconnect();
  }, [updateScrollMetrics, error, success, userType]);

  // Jump to clicked position on custom vertical scrollbar track
  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = cardScrollRef.current;
    const track = trackRef.current;
    if (!container || !track || !scrollMetrics.canScroll) return;

    revealScrollbar(false);
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return;

    const clickPct = ((e.clientY - rect.top) / rect.height) * 100;
    const travelRange = Math.max(1, 100 - scrollMetrics.thumbHeightPct);
    const targetProgress = Math.min(
      1,
      Math.max(0, (clickPct - scrollMetrics.thumbHeightPct / 2) / travelRange)
    );

    container.scrollTo({
      top: targetProgress * (container.scrollHeight - container.clientHeight),
      behavior: "smooth",
    });
  };

  // Drag vertical scrollbar thumb smoothly on mobile & desktop
  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();

    const container = cardScrollRef.current;
    const track = trackRef.current;
    if (!container || !track || !scrollMetrics.canScroll) return;

    setIsDraggingThumb(true);
    if (hideScrollbarTimerRef.current) {
      clearTimeout(hideScrollbarTimerRef.current);
    }

    const startY = e.clientY;
    const startScrollTop = container.scrollTop;
    const thumbHeightPct = scrollMetrics.thumbHeightPct;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const trackHeight = track.getBoundingClientRect().height;
      if (trackHeight <= 0) return;

      const thumbPx = (thumbHeightPct / 100) * trackHeight;
      const usableTrackPx = Math.max(1, trackHeight - thumbPx);
      const maxScroll = container.scrollHeight - container.clientHeight;
      const deltaY = moveEvent.clientY - startY;

      container.scrollTop =
        startScrollTop + (deltaY / usableTrackPx) * maxScroll;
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

  function updateField(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (form.password !== form.password_confirmation) {
      setError("Passwords do not match.");
      return;
    }

    if (!TURNSTILE_SITE_KEY) {
      setError("Security verification key is missing.");
      return;
    }

    if (!turnstileToken) {
      setError(
        "Please complete the security verification before creating your account."
      );
      return;
    }

    setLoading(true);

    try {
      const result = await register({
        user_type: userType,
        ...form,
        turnstile_token: turnstileToken,
      });

      if (!result.success) {
        throw new Error(result.message || "Registration failed.");
      }

      if (result.access_token) {
        localStorage.setItem("access_token", result.access_token);
      }
      if (result.refresh_token) {
        localStorage.setItem("refresh_token", result.refresh_token);
      }

      const userId = Number(result.user_id || 0);
      localStorage.setItem(
        "auth_user",
        JSON.stringify({
          id: userId,
          user_id: userId,
          username: result.username || form.username,
          email: result.email || form.email,
          first_name: form.first_name,
          last_name: form.last_name,
          roles: [userType],
        })
      );
      window.dispatchEvent(new Event("hiilbox-auth-changed"));

      if (userType === "fundraiser") {
        setSuccess("Account created. Continue to verification.");
        router.push(
          `/signup/fundraiser-kyc?fundraiser_id=${encodeURIComponent(String(userId))}`
        );
        return;
      }

      setSuccess("Your donor account has been created successfully.");
      router.push("/dashboard");
    } catch (err) {
      resetTurnstile();
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setLoading(false);
    }
  }

  const showCustomScrollbar =
    scrollMetrics.canScroll &&
    (isScrollbarActive || isTrackHovered || isDraggingThumb);

  return (
    <main className="relative h-[100dvh] w-full overflow-hidden bg-white dark:bg-dark lg:bg-[#021f12] dark:lg:bg-[#01160d] transition-colors">
      {/* ========================================================
          RIGHT SIDE: ANIMATED SIDEBAR (Desktop Background)
      ======================================================== */}
      <div className="hidden lg:block absolute inset-y-0 right-0 w-1/2">
        <SignupSidebarPart />
      </div>

      {/* Main Grid Workspace - Locked to Dynamic Viewport Height */}
      <div className="relative z-10 grid h-full min-h-0 w-full grid-cols-12 gap-0 lg:px-12 xl:px-24">
        {/* ========================================================
            LEFT SIDE: FLOATING FORM CARD
        ======================================================== */}
        <div className="z-20 col-span-12 flex h-full min-h-0 items-center justify-center p-2.5 sm:p-4 lg:col-span-6 lg:p-0 xl:col-span-5">
          {/* Outer Card Shell (Clips rounded corners & hosts right-edge custom scrollbar) */}
          <div
            onTouchStart={() => {
              isTouchingCardRef.current = true;
              updateScrollMetrics();
              revealScrollbar(true);
            }}
            onTouchMove={() => {
              updateScrollMetrics();
              revealScrollbar(true);
            }}
            onTouchEnd={() => {
              isTouchingCardRef.current = false;
              scheduleScrollbarHide(1100);
            }}
            onTouchCancel={() => {
              isTouchingCardRef.current = false;
              scheduleScrollbarHide(1100);
            }}
            onWheel={() => {
              updateScrollMetrics();
              revealScrollbar(false);
            }}
            onPointerDown={() => {
              updateScrollMetrics();
              revealScrollbar(false);
            }}
            className="relative flex h-full max-h-full w-full flex-col overflow-hidden rounded-2xl bg-white shadow-none transition-colors dark:bg-darkgray lg:h-auto lg:max-h-[90dvh] lg:max-w-[650px] lg:rounded-3xl lg:border lg:border-white/10 lg:shadow-[0_20px_60px_rgba(0,0,0,0.4)] dark:lg:border-gray-800 dark:lg:shadow-[0_20px_60px_rgba(0,0,0,0.65)]"
          >
            {/* Inner Scrollable Card Viewport (Native scrollbar hidden) */}
            <div
              ref={cardScrollRef}
              onScroll={() => {
                updateScrollMetrics();
                revealScrollbar(isTouchingCardRef.current);
              }}
              className="flex min-h-0 w-full flex-1 flex-col justify-start overflow-y-auto overscroll-y-contain px-5 py-5 sm:p-10 lg:p-8 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              <div ref={cardContentRef} className="flex flex-col">
                <div className="mb-5 sm:mb-6 shrink-0 pt-1 lg:pt-0">
                  <Link
                    href="/"
                    className="mb-3 sm:mb-5 inline-flex items-center origin-left scale-[0.76] sm:scale-90 lg:scale-100 transition-transform"
                  >
                    <FullLogo />
                  </Link>
                  <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0F1F17] dark:text-white">
                    Create your account
                  </h1>
                  <p className="mt-1.5 sm:mt-2 text-sm text-[#687280] dark:text-gray-400">
                    Join Hiilbox and help create meaningful impact through
                    trusted crowdfunding.
                  </p>
                </div>

                {/* One Row, Two Columns on Both Mobile & Desktop */}
                <div className="mb-5 sm:mb-6 shrink-0">
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => setUserType("donor")}
                      className={`relative rounded-xl border p-2.5 sm:p-3 text-left transition-all duration-200 ${
                        userType === "donor"
                          ? "border-[#01A14B] bg-[#01A14B]/5 dark:bg-[#01A14B]/15"
                          : "border-gray-200 dark:border-gray-700 bg-white dark:bg-dark/60 hover:border-[#01A14B]/50 dark:hover:border-[#01A14B]/60"
                      }`}
                    >
                      {userType === "donor" && (
                        <div className="absolute top-2 right-2 text-[#01A14B] dark:text-[#12C48B]">
                          <Icon
                            icon="solar:check-circle-bold"
                            className="text-base sm:text-lg"
                          />
                        </div>
                      )}
                      <div
                        className={`mb-2 flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg ${
                          userType === "donor"
                            ? "bg-[#01A14B] text-white"
                            : "bg-gray-100 dark:bg-white/10 text-gray-500 dark:text-gray-300"
                        }`}
                      >
                        <Icon
                          icon="solar:heart-bold"
                          className="text-base sm:text-lg"
                        />
                      </div>
                      <span className="mb-0.5 block text-[13px] sm:text-sm font-bold text-[#0F1F17] dark:text-white">
                        Donor
                      </span>
                      <span className="block text-[11px] leading-tight text-[#687280] dark:text-gray-400">
                        Donate to campaigns.
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setUserType("fundraiser")}
                      className={`relative rounded-xl border p-2.5 sm:p-3 text-left transition-all duration-200 ${
                        userType === "fundraiser"
                          ? "border-[#01A14B] bg-[#01A14B]/5 dark:bg-[#01A14B]/15"
                          : "border-gray-200 dark:border-gray-700 bg-white dark:bg-dark/60 hover:border-[#01A14B]/50 dark:hover:border-[#01A14B]/60"
                      }`}
                    >
                      {userType === "fundraiser" && (
                        <div className="absolute top-2 right-2 text-[#01A14B] dark:text-[#12C48B]">
                          <Icon
                            icon="solar:check-circle-bold"
                            className="text-base sm:text-lg"
                          />
                        </div>
                      )}
                      <div
                        className={`mb-2 flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg ${
                          userType === "fundraiser"
                            ? "bg-[#01A14B] text-white"
                            : "bg-gray-100 dark:bg-white/10 text-gray-500 dark:text-gray-300"
                        }`}
                      >
                        <Icon
                          icon="solar:hand-money-bold"
                          className="text-base sm:text-lg"
                        />
                      </div>
                      <span className="mb-0.5 block text-[13px] sm:text-sm font-bold text-[#0F1F17] dark:text-white">
                        Fundraiser
                      </span>
                      <span className="block text-[11px] leading-tight text-[#687280] dark:text-gray-400">
                        Create &amp; manage.
                      </span>
                    </button>
                  </div>
                </div>

                {error && (
                  <div className="mb-4 shrink-0 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-600 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                    {error}
                  </div>
                )}
                {success && (
                  <div className="mb-4 shrink-0 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                    {success}
                  </div>
                )}

                <SocialButtons
  mode="signup"
  userType={userType}
  title="Or register with email"
/>

<form onSubmit={handleSubmit} className="shrink-0 space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="first_name"
                        className="text-sm font-semibold text-[#0F1F17] dark:text-gray-200"
                      >
                        First name
                      </label>
                      <input
                        id="first_name"
                        type="text"
                        required
                        autoComplete="given-name"
                        placeholder="John"
                        value={form.first_name}
                        onChange={(e) =>
                          updateField("first_name", e.target.value)
                        }
                        className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 text-sm text-[#0F1F17] shadow-none transition-colors placeholder:text-gray-400 focus-visible:border-[#01A14B] focus-visible:ring-1 focus-visible:ring-[#01A14B] dark:border-gray-700 dark:bg-dark/60 dark:text-white dark:placeholder:text-gray-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="last_name"
                        className="text-sm font-semibold text-[#0F1F17] dark:text-gray-200"
                      >
                        Last name
                      </label>
                      <input
                        id="last_name"
                        type="text"
                        required
                        autoComplete="family-name"
                        placeholder="Doe"
                        value={form.last_name}
                        onChange={(e) =>
                          updateField("last_name", e.target.value)
                        }
                        className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 text-sm text-[#0F1F17] shadow-none transition-colors placeholder:text-gray-400 focus-visible:border-[#01A14B] focus-visible:ring-1 focus-visible:ring-[#01A14B] dark:border-gray-700 dark:bg-dark/60 dark:text-white dark:placeholder:text-gray-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="username"
                      className="text-sm font-semibold text-[#0F1F17] dark:text-gray-200"
                    >
                      Username
                    </label>
                    <input
                      id="username"
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="Choose a unique username"
                      value={form.username}
                      onChange={(e) => updateField("username", e.target.value)}
                      className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 text-sm text-[#0F1F17] shadow-none transition-colors placeholder:text-gray-400 focus-visible:border-[#01A14B] focus-visible:ring-1 focus-visible:ring-[#01A14B] dark:border-gray-700 dark:bg-dark/60 dark:text-white dark:placeholder:text-gray-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="email"
                      className="text-sm font-semibold text-[#0F1F17] dark:text-gray-200"
                    >
                      Email address
                    </label>
                    <input
                      id="email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={form.email}
                      onChange={(e) => updateField("email", e.target.value)}
                      className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 text-sm text-[#0F1F17] shadow-none transition-colors placeholder:text-gray-400 focus-visible:border-[#01A14B] focus-visible:ring-1 focus-visible:ring-[#01A14B] dark:border-gray-700 dark:bg-dark/60 dark:text-white dark:placeholder:text-gray-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="relative space-y-1.5">
                      <label
                        htmlFor="password"
                        className="text-sm font-semibold text-[#0F1F17] dark:text-gray-200"
                      >
                        Password
                      </label>
                      <input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="new-password"
                        placeholder="••••••••"
                        value={form.password}
                        onChange={(e) =>
                          updateField("password", e.target.value)
                        }
                        className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 text-sm text-[#0F1F17] shadow-none transition-colors placeholder:text-gray-400 focus-visible:border-[#01A14B] focus-visible:ring-1 focus-visible:ring-[#01A14B] dark:border-gray-700 dark:bg-dark/60 dark:text-white dark:placeholder:text-gray-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="password_confirmation"
                        className="text-sm font-semibold text-[#0F1F17] dark:text-gray-200"
                      >
                        Confirm password
                      </label>
                      <input
                        id="password_confirmation"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="new-password"
                        placeholder="••••••••"
                        value={form.password_confirmation}
                        onChange={(e) =>
                          updateField("password_confirmation", e.target.value)
                        }
                        className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 text-sm text-[#0F1F17] shadow-none transition-colors placeholder:text-gray-400 focus-visible:border-[#01A14B] focus-visible:ring-1 focus-visible:ring-[#01A14B] dark:border-gray-700 dark:bg-dark/60 dark:text-white dark:placeholder:text-gray-500"
                      />
                    </div>
                  </div>

                  {/* Cloudflare Turnstile Widget */}
                  {TURNSTILE_SITE_KEY ? (
                    <div className="w-full min-h-[65px] pt-1">
                      <div ref={turnstileContainerRef} className="w-full" />
                    </div>
                  ) : (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-700 dark:border-amber-900/50 dark:bg-amber-900/10 dark:text-amber-400">
                      Turnstile site key is not configured (`NEXT_PUBLIC_KYC_TURNSTILE_SITE_KEY`).
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={
                      loading ||
                      (Boolean(TURNSTILE_SITE_KEY) && !turnstileToken)
                    }
                    className="mt-2 h-12 w-full rounded-lg bg-[#01A14B] text-[15px] font-bold text-white shadow-none transition-transform hover:-translate-y-0.5 hover:bg-[#018b41] disabled:opacity-70 disabled:hover:translate-y-0"
                  >
                    {loading
                      ? "Creating account..."
                      : userType === "fundraiser"
                        ? "Create fundraiser account"
                        : "Create donor account"}
                  </button>
                </form>

                {/* Footer Sign-In & Return Links (Matched to Login Page) */}
                <div className="mt-6 shrink-0 space-y-3.5 border-t border-gray-100 pt-5 pb-1 dark:border-gray-800">
                  <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 text-sm dark:border-gray-800 dark:bg-dark/60">
                    <span className="text-gray-600 dark:text-gray-400">
                      Already have an account?
                    </span>
                    <Link
                      href="/login"
                      className="group inline-flex items-center gap-1 font-bold text-[#01A14B] transition-colors hover:text-[#018b41] dark:text-[#12C48B] dark:hover:text-[#10b981]"
                    >
                      <span className="underline-offset-4 group-hover:underline">
                        Sign in
                      </span>
                      <svg
                        className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M5 12h14" />
                        <path d="m12 5 7 7-7 7" />
                      </svg>
                    </Link>
                  </div>

                  <div className="flex justify-center">
                    <Link
                      href="/"
                      className="group inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white"
                    >
                      <svg
                        className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                      <span>Back to Homepage</span>
                    </Link>
                  </div>
                </div>
              </div>
            </div>

            {/* Custom Styled Vertical Pill Scrollbar (Visible Only on Interaction) */}
            {scrollMetrics.canScroll && (
              <div
                aria-hidden="true"
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") {
                    setIsTrackHovered(true);
                  }
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") {
                    setIsTrackHovered(false);
                  }
                }}
                className={`absolute right-1 sm:right-1.5 top-3 bottom-3 z-30 flex w-2.5 items-center justify-center transition-opacity duration-300 ${
                  showCustomScrollbar
                    ? "opacity-100"
                    : "pointer-events-none opacity-0"
                }`}
              >
                <div
                  ref={trackRef}
                  onPointerDown={handleTrackPointerDown}
                  className="relative h-full w-1.5 cursor-pointer overflow-hidden rounded-full bg-gray-200/85 dark:bg-white/10"
                >
                  <div
                    onPointerDown={handleThumbPointerDown}
                    style={{
                      height: `${scrollMetrics.thumbHeightPct}%`,
                      top: `${scrollMetrics.thumbTopPct}%`,
                    }}
                    className={`absolute inset-x-0 rounded-full transition-colors duration-150 ${
                      isDraggingThumb
                        ? "cursor-grabbing bg-[#018b41] dark:bg-emerald-300"
                        : "cursor-grab bg-[#01A14B]/85 hover:bg-[#01A14B] dark:bg-[#12C48B]/85 dark:hover:bg-[#12C48B]"
                    }`}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}