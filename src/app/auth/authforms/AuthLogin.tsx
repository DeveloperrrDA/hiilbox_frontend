"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import SocialButtons from "./SocialButtons";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { login } from "@/lib/auth";
import { useRouter } from "next/navigation";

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

export default function AuthLogin() {
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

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
        action: "login",
        theme: isDark ? "dark" : "light",
        size: "flexible",
        callback: (token: string) => {
          if (!cancelled) {
            setTurnstileToken(token);
            setError("");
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
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }

    if (!TURNSTILE_SITE_KEY) {
      setError("Security verification key is missing.");
      return;
    }

    if (!turnstileToken) {
      setError("Please complete the security verification before signing in.");
      return;
    }

    setLoading(true);

    try {
      const response = await login({
        username,
        password,
        turnstile_token: turnstileToken,
      });
      if (!response.success) throw new Error("Login failed.");

      localStorage.setItem("access_token", response.access_token);
      localStorage.setItem("refresh_token", response.refresh_token);
      localStorage.setItem("auth_user", JSON.stringify(response.user));

      window.scrollTo(0, 0);
      router.push("/dashboard");
    } catch (err) {
      resetTurnstile();
      setError(
        err instanceof Error
          ? err.message
          : "Unable to log in. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <style>{`
        @media (pointer: coarse), (max-width: 767px) {
          input,
          select,
          textarea {
            font-size: 16px !important;
            touch-action: manipulation;
          }
        }
      `}</style>

     <SocialButtons
  mode="login"
  title="Or sign in with email"
/>

<form onSubmit={handleSubmit} className="space-y-5">
        {/* Email / Username Group */}
        <div className="space-y-2">
          <Label
            htmlFor="username"
            className="text-sm font-semibold text-gray-800 dark:text-gray-200"
          >
            Email or Username
          </Label>
          <Input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            required
            placeholder="Enter your email or username"
            style={{ fontSize: "16px" }}
            className="h-12 px-4 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent focus-visible:ring-1 focus-visible:ring-[#01A14B] focus-visible:border-[#01A14B] shadow-none transition-colors"
          />
        </div>

        {/* Password Group */}
        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <Label
              htmlFor="password"
              className="text-sm font-semibold text-gray-800 dark:text-gray-200"
            >
              Password
            </Label>
            <Link
              href="/forgot-password"
              className="text-xs font-bold text-[#01A14B] hover:text-[#018b41] transition-colors"
            >
              Forgot Password?
            </Link>
          </div>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            placeholder="••••••••••••"
            style={{ fontSize: "16px" }}
            className="h-12 px-4 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent focus-visible:ring-1 focus-visible:ring-[#01A14B] focus-visible:border-[#01A14B] shadow-none transition-colors"
          />
        </div>

        {/* Remember Me */}
        <div className="flex items-center gap-2 pt-0.5">
          <Checkbox
            id="accept"
            className="border-gray-300 dark:border-gray-600 data-[state=checked]:bg-[#01A14B] data-[state=checked]:border-[#01A14B] rounded shadow-none h-4 w-4"
          />
          <Label
            htmlFor="accept"
            className="text-sm font-medium text-gray-600 dark:text-gray-400 cursor-pointer select-none"
          >
            Remember this device
          </Label>
        </div>

        {/* Cloudflare Turnstile Widget */}
        {TURNSTILE_SITE_KEY ? (
          <div className="w-full max-w-full min-h-[65px] pt-1 overflow-x-hidden">
            <div ref={turnstileContainerRef} className="w-full max-w-full" />
          </div>
        ) : (
          <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/10 px-4 py-3 text-xs font-medium text-amber-700 dark:text-amber-400">
            Turnstile site key is not configured (`NEXT_PUBLIC_KYC_TURNSTILE_SITE_KEY`).
          </div>
        )}

        {/* Error State */}
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400"
          >
            {error}
          </div>
        )}

        {/* Submit Button */}
        <Button
          type="submit"
          disabled={loading || (Boolean(TURNSTILE_SITE_KEY) && !turnstileToken)}
          className="w-full h-12 rounded-lg bg-[#01A14B] hover:bg-[#018b41] text-white font-bold text-[15px] shadow-none transition-transform hover:-translate-y-0.5 active:translate-y-0 disabled:hover:translate-y-0 mt-1"
        >
          {loading ? "Signing in..." : "Sign in"}
        </Button>
      </form>
    </>
  );
}