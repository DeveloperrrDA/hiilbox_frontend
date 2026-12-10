import type { Metadata } from "next";
import BreadcrumbComp from "@/app/(DashboardLayout)/layout/shared/breadcrumb/BreadcrumbComp";
import AdminStaleRecordsManager from "@/app/components/growfund/admin/AdminStaleRecordsManager";

export const metadata: Metadata = {
  title: "D1 Stale Records | GrowFund Admin",
};

export default function StaleRecordsPage() {
  return (
    <>
      <BreadcrumbComp
        title="D1 Stale Records"
        items={[
          { to: "/dashboard", title: "Dashboard" },
          { title: "D1 Stale Records" },
        ]}
      />

      <AdminStaleRecordsManager />
    </>
  );
}