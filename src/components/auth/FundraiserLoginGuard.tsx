"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type LoginBlockCode =
  | "EMAIL_NOT_VERIFIED"
  | "KYC_INCOMPLETE"
  | "KYC_PENDING_APPROVAL";

type BlockedNotice = {
  code: LoginBlockCode;
  title: string;
  message: string;
};

function clearClientSession() {
  try {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("auth_user");
    sessionStorage.removeItem("access_token");
    sessionStorage.removeItem("refresh_token");
    sessionStorage.removeItem("auth_user");
    window.dispatchEvent(new Event("hiilbox-auth-changed"));
  } catch {
    // Ignore storage errors in restricted browser modes
  }
}

function hasNotApprovedMessage(payload: {
  message?: string;
  errors?: unknown[];
}): boolean {
  const texts: string[] = [];
  if (typeof payload.message === "string") {
    texts.push(payload.message);
  }
  if (Array.isArray(payload.errors)) {
    for (const item of payload.errors) {
      if (typeof item === "string") texts.push(item);
    }
  }
  return texts.some((t) =>
    t.toLowerCase().includes("your account is not approved yet")
  );
}

export default function FundraiserLoginGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [notice, setNotice] = useState<BlockedNotice | null>(null);
  const [showResendForm, setShowResendForm] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [verifySuccess, setVerifySuccess] = useState("");
  const [verifyError, setVerifyError] = useState("");

  useEffect(() => {
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await originalFetch(input, init);

      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      if (
        url.includes("/api/auth/login") &&
        (response.status === 401 || response.status === 403)
      ) {
        try {
          const cloned = response.clone();
          const payload = (await cloned.json()) as {
            success?: boolean;
            code?: string;
            title?: string;
            message?: string;
            errors?: unknown[];
            drop_session?: boolean;
            email?: string;
          };

          const msg = String(payload?.message || "").toLowerCase();
          const isEmailNotVerifiedMsg =
            msg.includes("email verification required") ||
            msg.includes("verify your email") ||
            payload?.code === "EMAIL_NOT_VERIFIED";

          if (
            (payload?.drop_session &&
              (payload.code === "EMAIL_NOT_VERIFIED" ||
                payload.code === "KYC_INCOMPLETE" ||
                payload.code === "KYC_PENDING_APPROVAL")) ||
            isEmailNotVerifiedMsg
          ) {
            clearClientSession();
            setShowResendForm(false);
            setVerifySuccess("");
            setVerifyError("");

            let initialEmail =
              typeof payload.email === "string" ? payload.email : "";
            if (!initialEmail && typeof init?.body === "string") {
              try {
                const reqBody = JSON.parse(init.body) as {
                  username?: string;
                  email?: string;
                };
                const candidate = String(
                  reqBody.email || reqBody.username || ""
                ).trim();
                if (candidate.includes("@")) {
                  initialEmail = candidate;
                }
              } catch {
                // Ignore non-JSON request bodies
              }
            }
            setVerifyEmail(initialEmail);

            const resolvedCode: LoginBlockCode = isEmailNotVerifiedMsg
              ? "EMAIL_NOT_VERIFIED"
              : (payload.code as LoginBlockCode);

            setNotice({
              code: resolvedCode,
              title:
                resolvedCode === "EMAIL_NOT_VERIFIED"
                  ? "Verify Your Email Address"
                  : payload.title || "Account Verification Required",
              message:
                payload.message ||
                "Your account requires verification before signing in.",
            });

            if (pathname !== "/login") {
              router.replace("/login");
            }
          } else if (
            payload?.success === false &&
            hasNotApprovedMessage(payload)
          ) {
            clearClientSession();
            setShowResendForm(false);
            setVerifySuccess("");
            setVerifyError("");
            setNotice({
              code: "KYC_PENDING_APPROVAL",
              title: "Account Awaiting Approval",
              message:
                "Your account is not approved yet. Contact support and enquire about platform access.",
            });

            if (pathname !== "/login") {
              router.replace("/login");
            }
          }
        } catch {
          // Ignore non-JSON payloads
        }
      }

      return response;
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, [pathname, router]);

  const handleClose = () => {
    clearClientSession();
    setNotice(null);
    setShowResendForm(false);
    setVerifySuccess("");
    setVerifyError("");
    if (pathname !== "/login") {
      router.replace("/login");
    }
  };

  const handleResendVerification = async () => {
    setVerifyError("");
    setVerifySuccess("");

    const email = verifyEmail.trim();
    if (!email || !email.includes("@")) {
      setVerifyError("Please enter a valid email address.");
      return;
    }

    setSending(true);
    try {
      const response = await fetch("/api/auth/send-verification-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || !data.success) {
        setVerifyError(
          data.message || "Failed to send verification email. Please try again."
        );
        return;
      }

      setVerifySuccess(
        data.message ||
          "Verification email has been scheduled. Please check your inbox."
      );
    } catch {
      setVerifyError("Unable to send verification email. Please try again.");
    } finally {
      setSending(false);
    }
  };

  const iconName =
    notice?.code === "EMAIL_NOT_VERIFIED"
      ? "solar:letter-unread-bold-duotone"
      : notice?.code === "KYC_INCOMPLETE"
        ? "solar:document-text-bold-duotone"
        : "solar:headphones-round-sound-bold-duotone";

  return (
    <>
      {children}

      <Dialog
        open={Boolean(notice)}
        onOpenChange={(open) => {
          if (!open) handleClose();
        }}
      >
        <DialogContent className="max-w-md rounded-2xl border border-gray-100 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-darkgray sm:p-7">
          <DialogHeader className="items-center text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
              <Icon icon={iconName} height={32} />
            </div>
            <DialogTitle className="text-xl font-extrabold text-gray-900 dark:text-white">
              {notice?.title}
            </DialogTitle>
            <DialogDescription className="pt-1.5 text-sm leading-6 text-gray-600 dark:text-gray-300">
              {notice?.code === "EMAIL_NOT_VERIFIED" ? (
                <>
                  Check your email. If there is no email,{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setShowResendForm(true);
                      setVerifyError("");
                      setVerifySuccess("");
                    }}
                    className="font-bold text-[#01A14B] underline underline-offset-4 transition-colors hover:text-[#018b41] dark:text-[#12C48B]"
                  >
                    click here
                  </button>{" "}
                  to request a new verification email.
                </>
              ) : (
                notice?.message
              )}
            </DialogDescription>
          </DialogHeader>

          {notice?.code === "EMAIL_NOT_VERIFIED" && showResendForm && (
            <div className="mt-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
              <label className="block text-left text-xs font-semibold text-gray-700 dark:text-gray-300">
                Fundraiser Email Address
                <input
                  type="email"
                  autoFocus
                  value={verifyEmail}
                  onChange={(e) => setVerifyEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 h-11 w-full rounded-xl border border-gray-300 bg-white px-3.5 text-sm text-gray-900 outline-none focus:border-[#01A14B] focus:ring-1 focus:ring-[#01A14B] dark:border-gray-700 dark:bg-dark dark:text-white"
                />
              </label>

              {verifyError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                  {verifyError}
                </div>
              )}

              {verifySuccess && (
                <div className="rounded-xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs font-medium text-green-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {verifySuccess}
                </div>
              )}
            </div>
          )}

          <DialogFooter className="mt-5 flex-col gap-2.5 sm:flex-col sm:space-x-0">
            {notice?.code === "EMAIL_NOT_VERIFIED" && showResendForm && (
              <Button
                type="button"
                disabled={sending}
                onClick={handleResendVerification}
                className="h-11 w-full rounded-xl bg-[#01A14B] font-bold text-white hover:bg-[#018b41] disabled:opacity-70"
              >
                {sending
                  ? "Sending verification email..."
                  : "Request New Verification Email"}
              </Button>
            )}

            {notice?.code === "KYC_PENDING_APPROVAL" && (
              <Button
                asChild
                className="h-11 w-full rounded-xl bg-[#01A14B] font-bold text-white hover:bg-[#018b41]"
              >
                <Link href="/contact" onClick={handleClose}>
                  Contact Support
                </Link>
              </Button>
            )}

            <Button
              type="button"
              variant={
                notice?.code === "KYC_PENDING_APPROVAL" ||
                (notice?.code === "EMAIL_NOT_VERIFIED" && showResendForm)
                  ? "outline"
                  : "default"
              }
              onClick={handleClose}
              className={
                notice?.code === "KYC_PENDING_APPROVAL" ||
                (notice?.code === "EMAIL_NOT_VERIFIED" && showResendForm)
                  ? "h-11 w-full rounded-xl border-gray-300 font-bold dark:border-gray-700"
                  : "h-11 w-full rounded-xl bg-[#01A14B] font-bold text-white hover:bg-[#018b41]"
              }
            >
              Back to Login
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}