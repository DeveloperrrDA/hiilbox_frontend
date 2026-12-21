import AuthLogin from "@/app/auth/authforms/AuthLogin";
import LeftSidebarPart from "@/app/auth/auth1/LeftSidebarPart";
import FundraiserLoginGuard from "@/components/auth/FundraiserLoginGuard";
import Link from "next/link";

export default function LoginPage() {
  return (
    <main className="relative min-h-[100svh] lg:h-screen w-full max-w-[100vw] overflow-x-clip lg:overflow-hidden bg-white dark:bg-dark lg:bg-[#021f12] dark:lg:bg-[#01160d] transition-colors">
      {/* Full-Screen Ambient Background Glows & Gradients (Desktop Only) */}
      <div className="hidden lg:block absolute inset-0 bg-gradient-to-br from-[#022A15] via-[#044A25] to-[#022A15] opacity-90 dark:opacity-95 z-0" />
      <div className="hidden lg:block absolute top-0 left-1/4 w-[800px] h-[800px] bg-[#01A14B]/30 blur-[150px] rounded-full pointer-events-none z-0" />
      <div className="hidden lg:block absolute bottom-0 right-0 w-[600px] h-[600px] bg-[#008f40]/20 blur-[120px] rounded-full pointer-events-none z-0" />

      {/* Main Grid Workspace */}
      <div className="relative z-10 w-full min-h-[100svh] lg:h-full grid grid-cols-12 gap-0 lg:px-12 xl:px-24">
        {/* Left Side: Animated Ecosystem + Typography (Desktop Only) */}
        <div className="hidden lg:block col-span-12 lg:col-span-6 xl:col-span-7 relative h-full">
          <LeftSidebarPart />
        </div>

        {/* Right Side: Top-aligned normal flow on mobile (no keyboard jump), centered card on desktop */}
        <div className="col-span-12 lg:col-span-6 xl:col-span-5 flex items-start lg:items-center justify-center min-h-[100svh] lg:min-h-0 lg:h-full z-20">
          <div className="w-full lg:h-auto lg:max-w-[550px] bg-white dark:bg-darkgray lg:rounded-3xl px-5 pt-10 pb-10 sm:p-12 lg:p-10 lg:shadow-[0_20px_60px_rgba(0,0,0,0.4)] dark:lg:shadow-[0_20px_60px_rgba(0,0,0,0.65)] lg:border border-white/10 dark:border-gray-800 flex flex-col justify-start lg:justify-center lg:overflow-y-auto overflow-x-clip transition-colors">
            {/* Form Header */}
            <div className="mb-7 shrink-0">
              <div className="mb-6 inline-flex">
                <Link href="/" className="inline-flex items-center">
                  <img
                    src="https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp"
                    alt="Hiilbox"
                    className="h-9 w-auto object-contain"
                  />
                </Link>
              </div>
              <h1 className="text-2xl font-extrabold text-gray-900 dark:text-white tracking-tight">
                Sign in
              </h1>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                Welcome back! Access your dashboard.
              </p>
            </div>

            <div className="shrink-0">
              <FundraiserLoginGuard>
                <AuthLogin />
              </FundraiserLoginGuard>
            </div>

            {/* Footer Registration & Return Links */}
            <div className="mt-8 pt-6 border-t border-gray-100 dark:border-gray-800 shrink-0 space-y-4">
              <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl bg-gray-50 dark:bg-dark/60 border border-gray-100 dark:border-gray-800 px-4 py-3 text-sm">
                <span className="text-gray-600 dark:text-gray-400">
                  New to Hiilbox?
                </span>
                <Link
                  href="/signup"
                  className="group inline-flex items-center gap-1 font-bold text-[#01A14B] hover:text-[#018b41] dark:text-[#12C48B] dark:hover:text-[#10b981] transition-colors"
                >
                  <span className="underline-offset-4 group-hover:underline">
                    Create an account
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