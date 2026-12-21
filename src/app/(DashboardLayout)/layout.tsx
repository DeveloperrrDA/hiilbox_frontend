"use client";
import React, { Activity, useContext } from "react";
import Sidebar from "./layout/vertical/sidebar/Sidebar";
import Header from "./layout/vertical/header/Header";
import { CustomizerContext } from "@/app/context/CustomizerContext";
import { SidebarProvider } from "@/components/ui/sidebar";
import DashboardAccessGuard from "@/app/components/growfund/role/DashboardAccessGuard";

export default function Layout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { activeLayout, isLayout, isCollapse } = useContext(CustomizerContext);

  return (
    <SidebarProvider>
      <DashboardAccessGuard>
        <div className="flex w-full max-w-full min-h-screen overflow-x-clip">
          <Activity mode={activeLayout === "vertical" ? "visible" : "hidden"}>
            <div className="xl:block hidden">
              <Sidebar />
            </div>
          </Activity>

          <div
            className={`body-wrapper !ms-0 w-full min-w-0 max-w-full overflow-x-clip bg-[#f1f2f5] dark:bg-dark flex flex-col transition-all duration-300 ease-in-out ${
              activeLayout === "vertical"
                ? isCollapse === "mini-sidebar"
                  ? "xl:ps-[80px]"
                  : "xl:ps-[260px]"
                : ""
            }`}
          >
            {activeLayout === "horizontal" ? (
              <Header layoutType="horizontal" />
            ) : (
              <Header layoutType="vertical" />
            )}

            <div
              className={`flex-1 min-w-0 ${
                isLayout === "full"
                  ? "w-full py-[30px] md:px-[30px] px-4 sm:px-5"
                  : "container-full px-4 sm:px-6 xl:px-0 xl:mx-10 py-[30px]"
              } ${activeLayout === "horizontal" ? "xl:mt-3" : ""}`}
            >
              {children}
            </div>
          </div>
        </div>
      </DashboardAccessGuard>
    </SidebarProvider>
  );
}