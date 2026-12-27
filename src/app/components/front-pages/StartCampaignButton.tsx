"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { authFetch } from "@/lib/client-auth-fetch";
import { dashboardRole, savedDashboardUser } from "@/lib/dashboard/roles";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface StartCampaignButtonProps {
  label?: string;
  loadingLabel?: string;
  leadingIcon?: string | null;
  leadingIconClassName?: string;
  trailingIcon?: string | null;
  trailingIconClassName?: string;
  className?: string;
  loginHref?: string;
  fundraiserSignupHref?: string;
  onError?: (message: string) => void;
}

type FeedbackModalState =
  | { kind: "role_restricted"; message: string }
  | { kind: "error"; message: string }
  | null;

function clearStaleClientSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  localStorage.removeItem("auth_user");
  window.dispatchEvent(new Event("hiilbox-auth-changed"));
}

function isExplicitlyUnverifiedFundraiser(
  user: Record<string, any> | null | undefined
): boolean {
  if (!user || typeof user !== "object") return false;

  if (
    user.is_email_verified !== undefined &&
    user.is_email_verified !== null &&
    user.is_email_verified !== ""
  ) {
    const verified =
      user.is_email_verified === true ||
      Number(user.is_email_verified) === 1 ||
      String(user.is_email_verified).trim().toLowerCase() === "true";
    if (!verified) return true;
  }

  const rawStatus = String(user.growfund_user_status ?? "")
    .trim()
    .toLowerCase();
  if (rawStatus && rawStatus !== "active") {
    return true;
  }

  return false;
}

function extractDraftCampaignId(payload: any): number {
  const candidates = [
    payload?.data?.id,
    payload?.data?.campaign_id,
    payload?.campaign?.id,
    payload?.campaign_id,
    payload?.id,
  ];

  for (const candidate of candidates) {
    const parsed = Number(candidate);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.trunc(parsed);
    }
  }

  return 0;
}

export default function StartCampaignButton({
  label = "Start Your Campaign",
  loadingLabel = "Creating Draft…",
  leadingIcon = "solar:add-circle-bold",
  leadingIconClassName = "text-lg shrink-0",
  trailingIcon = "solar:arrow-right-bold",
  trailingIconClassName = "ml-2 shrink-0 transform transition-transform group-hover:translate-x-1",
  className = "group inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-8 py-4 text-[15px] font-bold text-white shadow-[0_4px_14px_var(--color-shadow-light)] transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70",
  loginHref = "/login",
  fundraiserSignupHref = "/signup?type=fundraiser",
  onError,
}: StartCampaignButtonProps) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [modalState, setModalState] = useState<FeedbackModalState>(null);

  async function handleStartCampaign() {
    if (creating) return;

    const accessToken =
      typeof window !== "undefined"
        ? (localStorage.getItem("access_token") || "").trim()
        : "";

    // 1. Guest / not signed in -> redirect straight to login
    if (!accessToken) {
      router.push(loginHref);
      return;
    }

    setCreating(true);
    setModalState(null);

    try {
      let currentUser: Record<string, any> | null = savedDashboardUser();
      let role = dashboardRole(currentUser);

      // 2. Hydrate user from /api/dashboard/me if cached auth_user lacks role info
      if (role === "guest") {
        const meResponse = await authFetch("/api/dashboard/me", {
          cache: "no-store",
        });

        if (meResponse.status === 401) {
          clearStaleClientSession();
          router.push(loginHref);
          return;
        }

        const meJson: any = await meResponse.json().catch(() => null);
        if (!meResponse.ok || !meJson?.data) {
          clearStaleClientSession();
          router.push(loginHref);
          return;
        }

        currentUser = meJson.data as Record<string, any>;
        localStorage.setItem("auth_user", JSON.stringify(currentUser));
        window.dispatchEvent(new Event("hiilbox-auth-changed"));
        role = dashboardRole(currentUser);
      }

      // 3. Only admin and fundraiser accounts are allowed to create campaigns
      if (role !== "admin" && role !== "fundraiser") {
        const restrictionMsg =
          "Only fundraiser and administrator accounts can create a campaign. Sign in with a fundraiser account or register as a fundraiser to get started.";
        if (onError) {
          onError(restrictionMsg);
        } else {
          setModalState({
            kind: "role_restricted",
            message: restrictionMsg,
          });
        }
        setCreating(false);
        return;
      }

      // Guard unverified/inactive fundraisers before creating an empty draft
      if (
        role === "fundraiser" &&
        isExplicitlyUnverifiedFundraiser(currentUser)
      ) {
        clearStaleClientSession();
        router.push(loginHref);
        return;
      }

      // 4. Create campaign draft and redirect to CampaignEditor (/dashboard/campaigns/[id]/edit)
      const response = await authFetch("/api/campaigns/create-draft", {
        method: "POST",
      });

      if (response.status === 401) {
        clearStaleClientSession();
        router.push(loginHref);
        return;
      }

      const data: any = await response.json().catch(() => null);

      if (response.status === 403) {
        const forbiddenMsg =
          data?.message ||
          "Only fundraiser and administrator accounts can create a campaign.";
        if (onError) {
          onError(forbiddenMsg);
        } else {
          setModalState({
            kind: "role_restricted",
            message: forbiddenMsg,
          });
        }
        setCreating(false);
        return;
      }

      if (!response.ok || data?.success === false) {
        throw new Error(data?.message || "Unable to create campaign draft.");
      }

      const campaignId = extractDraftCampaignId(data);
      if (!campaignId) {
        throw new Error(
          "Campaign creation did not return a valid campaign ID."
        );
      }

      router.push(`/dashboard/campaigns/${campaignId}/edit`);
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : "Unable to create campaign draft.";
      if (onError) {
        onError(errMsg);
      } else {
        setModalState({
          kind: "error",
          message: errMsg,
        });
      }
      setCreating(false);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={creating}
        onClick={() => void handleStartCampaign()}
        className={className}
      >
        {creating ? (
          <Icon
            icon="solar:refresh-line-duotone"
            className="shrink-0 animate-spin text-lg"
          />
        ) : leadingIcon ? (
          <Icon icon={leadingIcon} className={leadingIconClassName} />
        ) : null}

        <span>{creating ? loadingLabel : label}</span>

        {!creating && trailingIcon ? (
          <Icon icon={trailingIcon} className={trailingIconClassName} />
        ) : null}
      </button>

      <Dialog
        open={modalState !== null}
        onOpenChange={(open) => {
          if (!open) setModalState(null);
        }}
      >
        <DialogContent className="max-w-md rounded-2xl border border-border bg-popover p-6 text-popover-foreground shadow-[0_20px_44px_var(--color-shadow-lg)]">
          <DialogHeader>
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-badge-warning text-badge-warning-text">
              <Icon
                icon={
                  modalState?.kind === "role_restricted"
                    ? "solar:shield-user-line-duotone"
                    : "solar:danger-circle-line-duotone"
                }
                height={24}
              />
            </div>
            <DialogTitle className="text-lg font-bold text-heading">
              {modalState?.kind === "role_restricted"
                ? "Fundraiser account required"
                : "Unable to start campaign"}
            </DialogTitle>
          </DialogHeader>

          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {modalState?.message}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalState(null)}
              className="rounded-xl border-border bg-card text-foreground hover:bg-surface-subtle hover:text-heading"
            >
              Close
            </Button>

            {modalState?.kind === "role_restricted" ? (
              <Button
                asChild
                className="rounded-xl bg-primary font-semibold text-white hover:bg-primary-hover"
              >
                <Link
                  href={fundraiserSignupHref}
                  onClick={() => setModalState(null)}
                >
                  Register as Fundraiser
                </Link>
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => {
                  setModalState(null);
                  void handleStartCampaign();
                }}
                className="rounded-xl bg-primary font-semibold text-white hover:bg-primary-hover"
              >
                Try Again
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}