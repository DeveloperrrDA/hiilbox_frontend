import React from "react";
import ThemeShell from "@/components/theme/ThemeShell";
import type { Metadata } from "next";
import FrontEndBreadcrumb from "@/app/(DashboardLayout)/layout/shared/breadcrumb/FrontBreadcrumb";
import CenteredCTA from "@/app/components/front-pages/CenteredCTA";
import BlogDetailData from "@/app/components/apps/blog/detail";
import { BlogProvider } from "@/app/context/BlogContext";
export const metadata: Metadata = {
  title: "Front-Blog Details",
};
const page = () => {
  return (
    
    <ThemeShell>
      <FrontEndBreadcrumb title="Our most recent articles" link="Blog Details" />
      <div className="bg-lightgray dark:bg-darkgray">
        <div className="container-1218 mx-auto pb-12">
          <BlogProvider>
            <BlogDetailData />
          </BlogProvider>
        </div>
      </div>
      <CenteredCTA />
    </ThemeShell>
  );
};

export default page;
