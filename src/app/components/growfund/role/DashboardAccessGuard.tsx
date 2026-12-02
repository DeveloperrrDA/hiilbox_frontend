"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  dashboardRole,
  type DashboardRole,
} from "@/lib/dashboard/roles";
import FundraiserKycNotice from "./FundraiserKycNotice";

const ADMIN_ONLY = [
  "/dashboard/fundraisers",
  "/dashboard/withdrawals",
];

const FUNDRAISER_ONLY = [
  "/dashboard/fundraiser-wallet",
  "/dashboard/campaigns",
  "/dashboard/donations",
  "/dashboard/donors",
  "/dashboard/analytics",
  "/dashboard/my-giving",
];

const DONOR_ONLY = [
  "/dashboard/my-donations",
];

function isRouteAllowed(pathname: string, role: DashboardRole): boolean {
  if (role === "guest") return false;

  const matchesRoute = (route: string) =>
    pathname === route || pathname.startsWith(`${route}/`);

  if (ADMIN_ONLY.some(matchesRoute) && role !== "admin") {
    return false;
  }

  if (
    FUNDRAISER_ONLY.some(matchesRoute) &&
    !["fundraiser", "admin"].includes(role)
  ) {
    return false;
  }

  if (
    DONOR_ONLY.some(matchesRoute) &&
    !["donor", "admin"].includes(role)
  ) {
    return false;
  }

  return true;
}

function readCachedUser(): any | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem("auth_user");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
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
  } | null>(() => {
    if (typeof window === "undefined") return null;
    const token = localStorage.getItem("access_token");
    if (!token) return null;
    const cachedUser = readCachedUser();
    const role = dashboardRole(cachedUser);
    if (!isRouteAllowed(pathname, role)) return null;
    return { pathname, role };
  });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);

    async function resolveUser() {
      const loginUrl = `/login?next=${encodeURIComponent(pathname)}`;
      const token = localStorage.getItem("access_token");

      if (!token) {
        window.clearTimeout(timeoutId);
        setAccess(null);
        router.replace(loginUrl);
        return;
      }

      const cachedUser = readCachedUser();
      const cachedRole = dashboardRole(cachedUser);
      const hasValidOptimisticAccess = isRouteAllowed(pathname, cachedRole);

      if (hasValidOptimisticAccess) {
        setAccess((prev) =>
          prev && prev.pathname === pathname && prev.role === cachedRole
            ? prev
            : { pathname, role: cachedRole }
        );
      }

      try {
        const response = await fetch("/api/dashboard/me", {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
          signal: controller.signal,
        });

        window.clearTimeout(timeoutId);

        if (response.status === 401 || response.status === 403) {
          if (!cancelled) {
            localStorage.removeItem("access_token");
            localStorage.removeItem("auth_user");
            window.dispatchEvent(new Event("hiilbox-auth-changed"));
            setAccess(null);
            router.replace(loginUrl);
          }
          return;
        }

        if (!response.ok) {
          if (!cancelled && !hasValidOptimisticAccess) {
            setAccess(null);
            router.replace(loginUrl);
          }
          return;
        }

        const json: unknown = await response.json().catch(() => null);
        const user =
          json && typeof json === "object" && "data" in json && json.data && typeof json.data === "object"
            ? json.data
            : null;

        if (!user) {
          if (!cancelled && !hasValidOptimisticAccess) {
            localStorage.removeItem("access_token");
            localStorage.removeItem("auth_user");
            window.dispatchEvent(new Event("hiilbox-auth-changed"));
            setAccess(null);
            router.replace(loginUrl);
          }
          return;
        }

        if (cancelled) return;

        const resolvedRole = dashboardRole(user);

        if (resolvedRole === "guest") {
          localStorage.removeItem("access_token");
          localStorage.removeItem("auth_user");
          window.dispatchEvent(new Event("hiilbox-auth-changed"));
          setAccess(null);
          router.replace(loginUrl);
          return;
        }

        if (!isRouteAllowed(pathname, resolvedRole)) {
          setAccess(null);
          router.replace("/dashboard");
          return;
        }

        const serializedUser = JSON.stringify(user);
        if (localStorage.getItem("auth_user") !== serializedUser) {
          localStorage.setItem("auth_user", serializedUser);
          window.dispatchEvent(new Event("hiilbox-auth-changed"));
        }

        setAccess((prev) =>
          prev && prev.pathname === pathname && prev.role === resolvedRole
            ? prev
            : { pathname, role: resolvedRole }
        );
      } catch {
        window.clearTimeout(timeoutId);
        if (!cancelled && !hasValidOptimisticAccess) {
          setAccess(null);
          router.replace(loginUrl);
        }
      }
    }

    void resolveUser();

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [pathname, router]);

  if (!access || access.pathname !== pathname) {
    return (
      <div className="py-12 text-center text-sm text-darklink">
        Checking access…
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