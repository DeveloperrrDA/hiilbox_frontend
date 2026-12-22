
import React from "react";
import type { Metadata } from "next";
import FrontEndBreadcrumb from "@/app/(DashboardLayout)/layout/shared/breadcrumb/FrontBreadcrumb";
import CenteredCTA from "@/app/components/front-pages/CenteredCTA";
import BlogPost from "@/app/components/front-pages/blog/BlogPost";

export const metadata: Metadata = {
  title: "Hiilbox Blog",
};

export default function BlogPage() {
  return (
    <>
      <FrontEndBreadcrumb title="Latest blog & news" link="Blog Page" />
      <div className="bg-lightgray dark:bg-darkgray">
        <BlogPost />
      </div>
      <CenteredCTA />
    </>
  );
}
