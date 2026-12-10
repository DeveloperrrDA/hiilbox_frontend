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
          };

          if (
            payload?.drop_session &&
            (payload.code === "EMAIL_NOT_VERIFIED" ||
              payload.code === "KYC_INCOMPLETE" ||
              payload.code === "KYC_PENDING_APPROVAL")
          ) {
            clearClientSession();
            setNotice({
              code: payload.code,
              title: payload.title || "Account Verification Required",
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
    if (pathname !== "/login") {
      router.replace("/login");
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
              {notice?.message}
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="mt-5 flex-col gap-2.5 sm:flex-col sm:space-x-0">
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
                notice?.code === "KYC_PENDING_APPROVAL" ? "outline" : "default"
              }
              onClick={handleClose}
              className={
                notice?.code === "KYC_PENDING_APPROVAL"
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