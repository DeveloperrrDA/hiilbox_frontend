"use client";

import { useRef } from "react";
import Link from "next/link";

type CategoryItem = {
  label: string;
  href: string;
  active: boolean;
};

type Props = {
  items: CategoryItem[];
};

export default function CampaignCategorySlider({ items }: Props) {
  const sliderRef = useRef<HTMLDivElement>(null);

  const scroll = (direction: number) => {
    sliderRef.current?.scrollBy({
      left: direction * 300,
      behavior: "smooth",
    });
  };

  return (
    <nav
      aria-label="Campaign categories"
      className="mb-8 pt-[50px] flex min-w-0 items-center gap-2"
    >
      <button
        type="button"
        aria-label="Previous categories"
        onClick={() => scroll(-1)}
        className="shrink-0 cursor-pointer rounded-full border border-border bg-card px-3 py-2 text-foreground shadow-[0_1px_2px_var(--color-shadow-light)] transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:hover:bg-primary/20 dark:hover:text-primary"
      >
        ←
      </button>

      <div
        ref={sliderRef}
        className="flex min-w-0 flex-1 gap-3 overflow-x-auto scroll-smooth whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            className={`shrink-0 rounded-full border px-5 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              item.active
                ? "border-primary bg-primary text-white shadow-[0_2px_8px_var(--color-shadow-light)]"
                : "border-border bg-card text-foreground hover:border-primary hover:bg-lightprimary hover:text-primary dark:hover:bg-primary/20 dark:hover:text-primary"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </div>

      <button
        type="button"
        aria-label="Next categories"
        onClick={() => scroll(1)}
        className="shrink-0 cursor-pointer rounded-full border border-border bg-card px-3 py-2 text-foreground shadow-[0_1px_2px_var(--color-shadow-light)] transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:hover:bg-primary/20 dark:hover:text-primary"
      >
        →
      </button>
    </nav>
  );
}