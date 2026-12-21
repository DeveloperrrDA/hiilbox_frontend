"use client";

import React, { useContext } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import Notification from "./Notification";
import Profile from "./Profile";
import { Language } from "./Language";
import { CustomizerContext } from "@/app/context/CustomizerContext";
import { Button } from "@/components/ui/button";

interface MobileHeaderItemsProps {
  onAction?: () => void;
}

const MobileHeaderItems = ({ onAction }: MobileHeaderItemsProps) => {
  const { setActiveMode, activeMode } = useContext(CustomizerContext);

  const toggleMode = () => {
    setActiveMode(activeMode === "light" ? "dark" : "light");
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
      {/* Home Link */}
      <Button
        asChild
        variant="outline"
        size="sm"
        className="h-9 shrink-0 px-3 text-xs font-semibold"
        onClick={onAction}
      >
        <Link href="/">
          <Icon icon="solar:home-2-line-duotone" height={17} />
          Home
        </Link>
      </Button>

      {/* Theme Toggle */}
      <button
        type="button"
        onClick={toggleMode}
        aria-label={
          activeMode === "light"
            ? "Switch to dark mode"
            : "Switch to light mode"
        }
        className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-darklink transition-colors hover:bg-lightprimary hover:text-primary dark:text-white dark:hover:bg-darkminisidebar dark:hover:text-primary"
      >
        <Icon
          icon={
            activeMode === "light"
              ? "solar:moon-line-duotone"
              : "solar:sun-bold-duotone"
          }
          width="20"
        />
      </button>

      {/* Language Dropdown */}
      <Language />

      {/* Notification Dropdown */}
      <Notification />

      {/* Profile Dropdown */}
      <Profile />
    </div>
  );
};

export default MobileHeaderItems;