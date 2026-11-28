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
        className="text-sm font-semibold text-[#5a6a85]"
      >
        Sort By
      </label>

      <select
        id="campaign-sort"
        name="sort"
        value={sort}
        disabled={isPending}
        onChange={(e) => handleChange(e.target.value)}
        className="min-h-11 rounded-xl border border-[#dfe5eb] bg-white px-3 text-sm font-semibold text-[#111c2d] outline-none transition focus:border-[#01A14B] disabled:opacity-60"
      >
        <option value="created_desc">Created At — Newest First</option>
        <option value="created_asc">Created At — Oldest First</option>
        <option value="start_desc">Start Date — DESC</option>
        <option value="start_asc">Start Date — ASC</option>
        <option value="end_desc">End Date — DESC</option>
        <option value="end_asc">End Date — ASC</option>
      </select>
    </div>
  );
}