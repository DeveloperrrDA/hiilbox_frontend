"use client";

import { useEffect, useState } from "react";
import {
  dashboardRole,
  savedDashboardUser,
  type DashboardRole,
} from "@/lib/dashboard/roles";
import AdminDonationDetail from "@/app/components/growfund/admin/AdminDonationDetail";
import FundraiserDonationDetail from "@/app/components/growfund/fundraiser/FundraiserDonationDetail";

export interface RoleDonationDetailProps {
  donationId: number;
}

export default function RoleDonationDetail({
  donationId,
}: RoleDonationDetailProps) {
  const [role, setRole] = useState<DashboardRole | null>(null);

  useEffect(() => {
    const syncRole = () => setRole(dashboardRole(savedDashboardUser()));
    syncRole();
    window.addEventListener("hiilbox-auth-changed", syncRole);
    return () => window.removeEventListener("hiilbox-auth-changed", syncRole);
  }, []);

  if (role === null) {
    return (
      <div className="rounded-2xl border border-border bg-card px-5 py-10 text-center text-sm text-muted-foreground">
        Loading donation details…
      </div>
    );
  }

  if (role === "admin") {
    return <AdminDonationDetail donationId={donationId} />;
  }

  if (role === "fundraiser") {
    return <FundraiserDonationDetail donationId={donationId} />;
  }

  return (
    <div className="rounded-xl border border-error/30 bg-badge-error px-4 py-3 text-sm font-medium text-badge-error-text">
      Donation details are not available for this dashboard role.
    </div>
  );
}