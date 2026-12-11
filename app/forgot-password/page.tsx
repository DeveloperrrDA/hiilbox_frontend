"use client";

import LeftSidebarPart from "@/app/auth/auth1/LeftSidebarPart";
import Link from "next/link";
import { useState, type FormEvent } from "react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;

    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as { message?: string };

      if (!response.ok) {
        throw new Error(data.message || "Unable to send email.");
      }

      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please try again.");
    } finally {
      setLoading(false);
    }
  }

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
                Forgot password?
              </h1>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                Enter your email address to receive a password reset link.
              </p>
            </div>

            {/* Form or Success Confirmation */}
            <div className="shrink-0">
              {success ? (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-sm text-emerald-900 dark:text-emerald-200"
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
                    <div className="space-y-2">
                      <p className="font-bold text-emerald-950 dark:text-white">
                        Check your inbox
                      </p>
                      <p className="leading-relaxed text-emerald-800 dark:text-emerald-300">
                        If an account exists, a reset link will be sent. Please
                        check your email.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSuccess(false);
                          setError("");
                        }}
                        className="inline-block pt-1 text-xs font-bold text-[#01A14B] hover:text-[#018b41] dark:text-[#12C48B] dark:hover:text-[#10b981] underline-offset-4 hover:underline transition-colors"
                      >
                        Try a different email address
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="reset_email"
                      className="block text-sm font-semibold text-gray-900 dark:text-gray-200"
                    >
                      Email address
                    </label>
                    <input
                      id="reset_email"
                      type="email"
                      required
                      maxLength={254}
                      placeholder="you@example.com"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={loading}
                      className="w-full h-11 px-4 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent dark:bg-dark/60 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:ring-1 focus:ring-[#01A14B] focus:border-[#01A14B] transition-colors disabled:opacity-60"
                    />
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
                    {loading ? "Sending..." : "Send Reset Link"}
                  </button>
                </form>
              )}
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