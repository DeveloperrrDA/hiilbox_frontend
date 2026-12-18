"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { logout } from "@/lib/auth";
import {
  dashboardRole,
  type DashboardRole,
} from "@/lib/dashboard/roles";
import FundraiserKycNotice from "./FundraiserKycNotice";

function clearClientAuthSession(token?: string | null) {
  if (token) {
    void logout(token).catch(() => {});
  }
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  localStorage.removeItem("auth_user");
  window.dispatchEvent(new Event("hiilbox-auth-changed"));
}

function isVerifiedFundraiser(user: Record<string, any>): boolean {
  const emailVerified =
    user?.is_email_verified === true ||
    Number(user?.is_email_verified) === 1 ||
    String(user?.is_email_verified ?? "").trim().toLowerCase() === "true";

  if (!emailVerified) return false;

  // If growfund_user_status is also present on /me, require "active"
  const rawStatus = String(user?.growfund_user_status ?? "")
    .trim()
    .toLowerCase();
  if (rawStatus && rawStatus !== "active") {
    return false;
  }

  return true;
}

export default function DashboardAccessGuard({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const [access, setAccess] = useState<{
    pathname: string;
    role: DashboardRole;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function resolveUser() {
      setAccess(null);

      const loginUrl = `/login?next=${encodeURIComponent(pathname)}`;
      const token = localStorage.getItem("access_token");

      if (!token) {
        router.replace(loginUrl);
        return;
      }

      try {
        const response = await fetch("/api/dashboard/me", {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
        });

        if (!response.ok) {
          if (!cancelled) {
            clearClientAuthSession();
            router.replace(loginUrl);
          }
          return;
        }

        const json: unknown = await response.json();

        if (
          !json ||
          typeof json !== "object" ||
          !("data" in json) ||
          !json.data ||
          typeof json.data !== "object"
        ) {
          throw new Error("Invalid authentication response");
        }

        if (cancelled) return;

        const user = json.data as Record<string, any>;
        const resolvedRole = dashboardRole(user);

        if (resolvedRole === "guest") {
          clearClientAuthSession(token);
          router.replace(loginUrl);
          return;
        }

        // Log out unverified fundraisers immediately
        if (resolvedRole === "fundraiser" && !isVerifiedFundraiser(user)) {
          clearClientAuthSession(token);
          router.replace("/login");
          return;
        }

        const adminOnly = [
          "/dashboard/fundraisers",
          "/dashboard/withdrawals",
        ];

        const fundraiserOnly = [
          "/dashboard/fundraiser-wallet",
          "/dashboard/campaigns",
          "/dashboard/donations",
          "/dashboard/donors",
          "/dashboard/analytics",
          "/dashboard/my-giving",
        ];

        const donorOnly = ["/dashboard/my-donations"];

        const matchesRoute = (route: string) =>
          pathname === route || pathname.startsWith(`${route}/`);

        if (adminOnly.some(matchesRoute) && resolvedRole !== "admin") {
          router.replace("/dashboard");
          return;
        }

        if (
          fundraiserOnly.some(matchesRoute) &&
          !["fundraiser", "admin"].includes(resolvedRole)
        ) {
          router.replace("/dashboard");
          return;
        }

        if (
          donorOnly.some(matchesRoute) &&
          !["donor", "admin"].includes(resolvedRole)
        ) {
          router.replace("/dashboard");
          return;
        }

        localStorage.setItem("auth_user", JSON.stringify(user));
        window.dispatchEvent(new Event("hiilbox-auth-changed"));

        setAccess({
          pathname,
          role: resolvedRole,
        });
      } catch {
        if (!cancelled) {
          router.replace(loginUrl);
        }
      }
    }

    void resolveUser();

    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  if (!access || access.pathname !== pathname) {
    return (
      <div className="flex min-h-[60vh] w-full flex-col items-center justify-center p-6">
        <div className="inline-flex items-center gap-3 rounded-2xl border border-ld bg-white px-5 py-3.5 shadow-sm dark:bg-darkgray">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary dark:bg-primary/20">
            <Icon
              icon="solar:refresh-line-duotone"
              className="h-5 w-5 animate-spin"
            />
          </span>
          <span className="text-sm font-medium text-dark dark:text-white">
            Checking access…
          </span>
        </div>
      </div>
    );
  }

  return (
    <>
      {children}
      {access.role === "fundraiser" && <FundraiserKycNotice />}
    </>
  );
}