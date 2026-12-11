"use client";

import LeftSidebarPart from "@/app/auth/auth1/LeftSidebarPart";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

function EyeIcon({ open }: { open: boolean }) {
  if (open) {
    return (
      <svg
        className="h-4 w-4"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    );
  }

  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function ResetPasswordForm() {
  const params = useSearchParams();

  const key = params.get("key") || "";
  const login = params.get("login") || "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;

    if (password.length < 8 || password !== confirmPassword) {
      setError("Passwords must match and contain at least 8 characters.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          login,
          key,
          password,
          password_confirmation: confirmPassword,
        }),
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as { message?: string };

      if (!response.ok) {
        throw new Error(data.message || "Password reset failed.");
      }

      setSuccess(true);
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!key || !login) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-700 dark:text-red-300"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-600 text-white">
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </span>
          <div className="space-y-2">
            <p className="font-bold text-red-900 dark:text-red-200">
              Invalid or expired reset link
            </p>
            <p className="leading-relaxed">
              This password reset link is missing required parameters or is no
              longer valid.
            </p>
            <Link
              href="/forgot-password"
              className="inline-block pt-1 text-xs font-bold text-[#01A14B] hover:text-[#018b41] dark:text-[#12C48B] dark:hover:text-[#10b981] underline-offset-4 hover:underline transition-colors"
            >
              Request a new link
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div
        role="status"
        className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-5 text-sm text-emerald-900 dark:text-emerald-200 space-y-4"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#01A14B] text-white">
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
          <div className="space-y-1">
            <p className="font-bold text-emerald-950 dark:text-white">
              Password updated
            </p>
            <p className="leading-relaxed text-emerald-800 dark:text-emerald-300">
              Your password has been updated successfully. You can now sign in
              with your new credentials.
            </p>
          </div>
        </div>

        <Link
          href="/login"
          className="flex items-center justify-center w-full h-11 rounded-lg bg-[#01A14B] hover:bg-[#018b41] text-white font-bold text-sm transition-colors"
        >
          Continue to Login
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <label
          htmlFor="new_password"
          className="block text-sm font-semibold text-gray-900 dark:text-gray-200"
        >
          New password
        </label>
        <div className="relative">
          <input
            id="new_password"
            type={showPassword ? "text" : "password"}
            placeholder="Enter new password"
            autoComplete="new-password"
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
            className="w-full h-11 pl-4 pr-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent dark:bg-dark/60 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:ring-1 focus:ring-[#01A14B] focus:border-[#01A14B] transition-colors disabled:opacity-60"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 flex items-center px-3.5 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 transition-colors"
          >
            <EyeIcon open={showPassword} />
          </button>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Must be at least 8 characters.
        </p>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="confirm_new_password"
          className="block text-sm font-semibold text-gray-900 dark:text-gray-200"
        >
          Confirm new password
        </label>
        <div className="relative">
          <input
            id="confirm_new_password"
            type={showConfirmPassword ? "text" : "password"}
            placeholder="Re-enter new password"
            autoComplete="new-password"
            minLength={8}
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={loading}
            className="w-full h-11 pl-4 pr-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent dark:bg-dark/60 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:ring-1 focus:ring-[#01A14B] focus:border-[#01A14B] transition-colors disabled:opacity-60"
          />
          <button
            type="button"
            onClick={() => setShowConfirmPassword((prev) => !prev)}
            aria-label={
              showConfirmPassword
                ? "Hide confirm password"
                : "Show confirm password"
            }
            className="absolute inset-y-0 right-0 flex items-center px-3.5 text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 transition-colors"
          >
            <EyeIcon open={showConfirmPassword} />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-300"
        >
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full h-12 rounded-lg bg-[#01A14B] hover:bg-[#018b41] text-white font-bold text-[15px] transition-all hover:-translate-y-0.5 disabled:opacity-60 disabled:hover:translate-y-0"
      >
        {loading ? "Updating..." : "Reset Password"}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="relative min-h-[100dvh] lg:h-screen w-full overflow-x-hidden lg:overflow-hidden bg-white dark:bg-dark lg:bg-[#021f12] dark:lg:bg-[#01160d] transition-colors">
      {/* Full-Screen Ambient Background Glows & Gradients (Desktop Only) */}
      <div className="hidden lg:block absolute inset-0 bg-gradient-to-br from-[#022A15] via-[#044A25] to-[#022A15] opacity-90 dark:opacity-95 z-0" />
      <div className="hidden lg:block absolute top-0 left-1/4 w-[800px] h-[800px] bg-[#01A14B]/30 blur-[150px] rounded-full pointer-events-none z-0" />
      <div className="hidden lg:block absolute bottom-0 right-0 w-[600px] h-[600px] bg-[#008f40]/20 blur-[120px] rounded-full pointer-events-none z-0" />

      {/* Main Grid Workspace */}
      <div className="relative z-10 w-full min-h-[100dvh] lg:h-full grid grid-cols-12 gap-0 lg:px-12 xl:px-24">
        {/* Left Side: Animated Ecosystem + Typography (Desktop Only) */}
        <div className="hidden lg:block col-span-12 lg:col-span-6 xl:col-span-7 relative h-full">
          <LeftSidebarPart />
        </div>

        {/* Right Side: Form (Full Screen on Mobile, Floating Card on Desktop) */}
        <div className="col-span-12 lg:col-span-6 xl:col-span-5 flex items-center justify-center min-h-[100dvh] lg:min-h-0 lg:h-full z-20">
          <div className="w-full min-h-[100dvh] lg:min-h-0 lg:h-auto lg:max-w-[550px] bg-white dark:bg-darkgray lg:rounded-3xl p-8 sm:p-12 lg:p-10 lg:shadow-[0_20px_60px_rgba(0,0,0,0.4)] dark:lg:shadow-[0_20px_60px_rgba(0,0,0,0.65)] lg:border border-white/10 dark:border-gray-800 flex flex-col justify-center overflow-y-auto overflow-x-hidden transition-colors">
            {/* Form Header */}
            <div className="mb-8 shrink-0">
              <div className="mb-6 scale-110 origin-left">
                <Link href="/">
                  <img
                    src="https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp"
                    alt="Hiilbox"
                    className="h-8 w-auto object-contain"
                  />
                </Link>
              </div>
              <h1 className="text-2xl font-extrabold text-gray-900 dark:text-white tracking-tight">
                Reset password
              </h1>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                Enter your new password below.
              </p>
            </div>

            {/* Form Content */}
            <div className="shrink-0">
              <Suspense
                fallback={
                  <div className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
                    Loading reset form...
                  </div>
                }
              >
                <ResetPasswordForm />
              </Suspense>
            </div>

            {/* Footer Navigation Links */}
            <div className="mt-8 pt-6 border-t border-gray-100 dark:border-gray-800 shrink-0 space-y-4">
              <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl bg-gray-50 dark:bg-dark/60 border border-gray-100 dark:border-gray-800 px-4 py-3 text-sm">
                <span className="text-gray-600 dark:text-gray-400">
                  Remembered your password?
                </span>
                <Link
                  href="/login"
                  className="group inline-flex items-center gap-1 font-bold text-[#01A14B] hover:text-[#018b41] dark:text-[#12C48B] dark:hover:text-[#10b981] transition-colors"
                >
                  <span className="underline-offset-4 group-hover:underline">
                    Back to Login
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
                  className="group inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white transition-colors"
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
      </div>
    </main>
  );
}