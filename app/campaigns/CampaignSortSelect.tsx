"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

interface CampaignSortSelectProps {
  sort: string;
  search?: string;
  category?: string;
}

export default function CampaignSortSelect({
  sort,
  search = "",
  category = "",
}: CampaignSortSelectProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleChange(nextSort: string) {
    const params = new URLSearchParams();

    if (search) params.set("search", search);
    if (category) params.set("category", category);
    if (nextSort && nextSort !== "created_desc") {
      params.set("sort", nextSort);
    }

    const query = params.toString();
    startTransition(() => {
      router.push(query ? `/campaigns?${query}` : "/campaigns");
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label
        htmlFor="campaign-sort"
        className="text-sm font-semibold text-muted-foreground"
      >
        Sort By
      </label>

      <select
        id="campaign-sort"
        name="sort"
        value={sort}
        disabled={isPending}
        onChange={(e) => handleChange(e.target.value)}
        className="min-h-11 cursor-pointer rounded-xl border border-border bg-card px-3 text-base font-semibold text-heading outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
      >
        <option
          value="created_desc"
          className="bg-popover text-popover-foreground"
        >
          Created At — Newest First
        </option>
        <option
          value="created_asc"
          className="bg-popover text-popover-foreground"
        >
          Created At — Oldest First
        </option>
        <option
          value="start_desc"
          className="bg-popover text-popover-foreground"
        >
          Start Date — DESC
        </option>
        <option
          value="start_asc"
          className="bg-popover text-popover-foreground"
        >
          Start Date — ASC
        </option>
        <option
          value="end_desc"
          className="bg-popover text-popover-foreground"
        >
          End Date — DESC
        </option>
        <option
          value="end_asc"
          className="bg-popover text-popover-foreground"
        >
          End Date — ASC
        </option>
      </select>
    </div>
  );
}