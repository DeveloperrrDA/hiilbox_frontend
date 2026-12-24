import type { Metadata } from "next";
import RoleDonationDetail from "@/app/components/growfund/role/RoleDonationDetail";

export const metadata: Metadata = { title: "Donation Details | Hiilbox" };

export default async function DonationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RoleDonationDetail donationId={Number(id)} />;
}