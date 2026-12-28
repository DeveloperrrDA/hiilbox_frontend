"use client";

import React, {
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { Icon } from "@iconify/react";
import { BlogPostType } from "@/app/(DashboardLayout)/types/apps/blog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BlogContext } from "../../../context/BlogContext";
import BlogPageCard, {
  buildBlogPostHref,
  estimateBlogReadMinutes,
  extractBlogExcerpt,
  formatBlogDate,
  stripBlogHtml,
} from "./BlogPageCard";

type SortOption = "newest" | "popular" | "oldest";

interface IndexedBlogPost {
  raw: BlogPostType;
  idKey: string;
  cleanTitle: string;
  categoryLabel: string;
  authorName: string;
  searchHaystack: string;
  timestampMs: number;
  views: number;
  isFeatured: boolean;
}

const INITIAL_VISIBLE_GRID_COUNT = 9;
const LOAD_MORE_STEP = 9;

const SORT_OPTIONS: ReadonlyArray<{ value: SortOption; label: string }> = [
  { value: "newest", label: "Newest first" },
  { value: "popular", label: "Most read" },
  { value: "oldest", label: "Oldest first" },
];

// Hoist static loading skeleton JSX outside component (vercel-react-best-practices: rendering-hoist-jsx)
const BLOG_LOADING_SKELETON = (
  <div
    aria-busy="true"
    aria-label="Loading articles"
    className="space-y-10"
  >
    {/* Lead Story Skeleton */}
    <div className="grid grid-cols-1 overflow-hidden rounded-3xl border border-border bg-card lg:grid-cols-12">
      <div className="aspect-[16/10] w-full animate-pulse bg-surface-subtle lg:col-span-7 lg:aspect-auto lg:min-h-[360px] dark:bg-dark/70" />
      <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-5 lg:p-10">
        <div className="space-y-4">
          <div className="h-6 w-28 animate-pulse rounded-full bg-surface-subtle dark:bg-dark/70" />
          <div className="h-8 w-11/12 animate-pulse rounded-lg bg-surface-subtle dark:bg-dark/70" />
          <div className="h-8 w-3/4 animate-pulse rounded-lg bg-surface-subtle dark:bg-dark/70" />
          <div className="h-4 w-full animate-pulse rounded bg-surface-subtle dark:bg-dark/70" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-surface-subtle dark:bg-dark/70" />
        </div>
        <div className="mt-8 flex items-center gap-3 border-t border-border pt-5">
          <div className="h-10 w-10 animate-pulse rounded-full bg-surface-subtle dark:bg-dark/70" />
          <div className="space-y-2">
            <div className="h-3.5 w-28 animate-pulse rounded bg-surface-subtle dark:bg-dark/70" />
            <div className="h-3 w-20 animate-pulse rounded bg-surface-subtle dark:bg-dark/70" />
          </div>
        </div>
      </div>
    </div>

    {/* 3-Card Grid Skeleton */}
    <div className="grid grid-cols-12 gap-6">
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="col-span-12 overflow-hidden rounded-2xl border border-border bg-card md:col-span-6 lg:col-span-4"
        >
          <div className="aspect-[16/10] w-full animate-pulse bg-surface-subtle dark:bg-dark/70" />
          <div className="space-y-3.5 p-6">
            <div className="h-5 w-24 animate-pulse rounded-full bg-surface-subtle dark:bg-dark/70" />
            <div className="h-6 w-11/12 animate-pulse rounded bg-surface-subtle dark:bg-dark/70" />
            <div className="h-4 w-full animate-pulse rounded bg-surface-subtle dark:bg-dark/70" />
            <div className="mt-4 flex items-center gap-2.5 border-t border-border pt-4">
              <div className="h-8 w-8 animate-pulse rounded-full bg-surface-subtle dark:bg-dark/70" />
              <div className="h-3.5 w-24 animate-pulse rounded bg-surface-subtle dark:bg-dark/70" />
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
);

function parsePostTimestamp(raw: unknown): number {
  if (!raw) return 0;
  const d = raw instanceof Date ? raw : new Date(String(raw));
  const ms = d.getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function normalizeSortOption(raw: unknown): SortOption {
  if (raw === "popular" || raw === "oldest" || raw === "newest") {
    return raw;
  }
  return "newest";
}

function FeaturedLeadArticle({ post }: { post: BlogPostType }) {
  const {
    coverImg,
    title,
    view,
    comments,
    category,
    author,
    createdAt,
  }: any = post;

  const cleanTitle = stripBlogHtml(title) || "Featured article";
  const href = buildBlogPostHref(post);
  const excerpt =
    extractBlogExcerpt(post, 230) ||
    "Read the full story, field insights, and practical guidance from the Hiilbox team.";
  const readMinutes = estimateBlogReadMinutes(post);
  const { label: dateLabel, iso: dateIso } = formatBlogDate(createdAt);
  const authorName = String(author?.name ?? "").trim() || "Hiilbox Editorial";
  const authorInitial = authorName.charAt(0).toUpperCase();
  const categoryLabel = String(category ?? "").trim() || "Featured";
  const viewCount = Number(view ?? 0);
  const commentCount = Array.isArray(comments) ? comments.length : 0;
  const hasCover = typeof coverImg === "string" && coverImg.trim().length > 0;

  return (
    <section aria-labelledby="featured-story-heading" className="mb-12">
      <h2 id="featured-story-heading" className="sr-only">
        Featured story
      </h2>

      <article
        itemScope
        itemType="https://schema.org/BlogPosting"
        className="group grid grid-cols-1 overflow-hidden rounded-3xl border border-border bg-card text-card-foreground shadow-[0_12px_32px_-12px_var(--color-shadow-md)] transition-colors duration-200 hover:border-primary/45 lg:grid-cols-12"
      >
        {/* Left 7 Columns: Widescreen Lead Photograph */}
        <Link
          href={href}
          aria-label={cleanTitle}
          className="relative block aspect-[16/10] w-full overflow-hidden bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:col-span-7 lg:aspect-auto lg:min-h-[380px] dark:bg-dark"
        >
          {hasCover ? (
            <Image
              src={coverImg}
              alt={cleanTitle}
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 58vw"
              className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex h-full min-h-[260px] w-full items-center justify-center bg-lightprimary text-primary dark:bg-primary/15 dark:text-primary">
              <Icon
                icon="solar:document-text-line-duotone"
                className="h-14 w-14 opacity-75"
              />
            </div>
          )}
        </Link>

        {/* Right 5 Columns: Lead Story Editorial Dispatch */}
        <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-5 lg:p-10">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-bold text-white">
                <Icon icon="solar:star-bold" className="h-3.5 w-3.5" />
                <span>Featured story</span>
              </span>
              <span
                itemProp="articleSection"
                className="inline-flex items-center rounded-full border border-primary/25 bg-lightprimary px-3 py-1 text-xs font-semibold text-primary dark:border-primary/35 dark:bg-primary/15 dark:text-primary"
              >
                {categoryLabel}
              </span>
              <span className="text-xs font-medium text-muted-foreground">
                {readMinutes} min read
              </span>
            </div>

            <h3
              itemProp="headline"
              className="mt-4 text-2xl font-extrabold leading-[1.2] tracking-tight text-heading transition-colors group-hover:text-primary sm:text-[28px] dark:group-hover:text-primary"
            >
              <Link
                href={href}
                className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {cleanTitle}
              </Link>
            </h3>

            <p
              itemProp="description"
              className="mt-3.5 line-clamp-3 text-[15px] leading-relaxed text-muted-foreground"
            >
              {excerpt}
            </p>
          </div>

          <div className="mt-7 border-t border-border pt-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div
                itemProp="author"
                itemScope
                itemType="https://schema.org/Person"
                className="flex min-w-0 items-center gap-3"
              >
                <Avatar className="h-10 w-10 shrink-0 border border-border">
                  {author?.avatar ? (
                    <AvatarImage src={author.avatar} alt={authorName} />
                  ) : null}
                  <AvatarFallback className="bg-lightprimary text-sm font-bold text-primary dark:bg-primary/20 dark:text-primary">
                    {authorInitial}
                  </AvatarFallback>
                </Avatar>

                <div className="min-w-0">
                  <p
                    itemProp="name"
                    className="truncate text-sm font-bold text-heading"
                  >
                    {authorName}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {dateIso ? (
                      <time itemProp="datePublished" dateTime={dateIso}>
                        {dateLabel}
                      </time>
                    ) : (
                      <span>{dateLabel}</span>
                    )}
                    {viewCount > 0 ? (
                      <span className="border-l border-border pl-2 tabular-nums">
                        {viewCount.toLocaleString()} views
                      </span>
                    ) : null}
                    {commentCount > 0 ? (
                      <span className="border-l border-border pl-2 tabular-nums">
                        {commentCount}{" "}
                        {commentCount === 1 ? "comment" : "comments"}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <Link
                href={href}
                className="inline-flex items-center gap-1.5 rounded-full bg-lightprimary px-4 py-2 text-xs font-bold text-primary transition-colors hover:bg-primary hover:text-white dark:bg-primary/20 dark:text-primary dark:hover:bg-primary dark:hover:text-white"
              >
                <span>Read article</span>
                <Icon
                  icon="solar:alt-arrow-right-linear"
                  className="h-4 w-4 shrink-0"
                />
              </Link>
            </div>
          </div>
        </div>
      </article>
    </section>
  );
}

const BlogPageList = () => {
  const blogCtx = useContext(BlogContext) as any;
  const rawPosts: BlogPostType[] = Array.isArray(blogCtx?.posts)
    ? blogCtx.posts
    : [];
  const contextSortBy = normalizeSortOption(blogCtx?.sortBy);
  const contextSetSortBy: ((val: string) => void) | undefined =
    typeof blogCtx?.setSortBy === "function" ? blogCtx.setSortBy : undefined;
  const isContextLoading = Boolean(blogCtx?.isLoading);

  const [activeSort, setActiveSort] = useState<SortOption>(contextSortBy);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const deferredQuery = useDeferredValue(searchQuery);
  const [visibleGridCount, setVisibleGridCount] = useState<number>(
    INITIAL_VISIBLE_GRID_COUNT
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveSort(contextSortBy);
  }, [contextSortBy]);

  // Pre-index all posts once when rawPosts changes (includes featured posts!)
  const indexedPosts = useMemo<IndexedBlogPost[]>(() => {
    return rawPosts
      .filter((item): item is BlogPostType => Boolean(item && typeof item === "object"))
      .map((post, idx) => {
        const cleanTitle = stripBlogHtml(post.title) || "Untitled article";
        const categoryLabel = String(post.category ?? "").trim() || "Updates";
        const authorName =
          String(post.author?.name ?? "").trim() || "Hiilbox Editorial";
        const bodyPlain = stripBlogHtml(
          `${(post as any)?.description ?? ""} ${post.content ?? ""}`
        );

        return {
          raw: post,
          idKey: String(post.id ?? `${cleanTitle}-${idx}`),
          cleanTitle,
          categoryLabel,
          authorName,
          searchHaystack:
            `${cleanTitle} ${categoryLabel} ${authorName} ${bodyPlain}`.toLowerCase(),
          timestampMs: parsePostTimestamp(post.createdAt),
          views: Number(post.view ?? 0) || 0,
          isFeatured: Boolean(post.featured),
        };
      });
  }, [rawPosts]);

  // Build dynamic category pills with exact counts in a single pass
  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of indexedPosts) {
      counts.set(
        item.categoryLabel,
        (counts.get(item.categoryLabel) ?? 0) + 1
      );
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [indexedPosts]);

  const normalizedQuery = deferredQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;
  const isSearchStale = searchQuery !== deferredQuery;
  const hasActiveFilters =
    isSearching || selectedCategory !== "all" || activeSort !== "newest";

  // Reset progressive visible limit whenever filters change
  useEffect(() => {
    setVisibleGridCount(INITIAL_VISIBLE_GRID_COUNT);
  }, [normalizedQuery, selectedCategory, activeSort]);

  // Filter and immutably sort posts using native array comparison
  const filteredSortedPosts = useMemo<IndexedBlogPost[]>(() => {
    const queryTokens = normalizedQuery
      ? normalizedQuery.split(/\s+/).filter(Boolean)
      : [];

    const matching = indexedPosts.filter((item) => {
      if (
        selectedCategory !== "all" &&
        item.categoryLabel.toLowerCase() !== selectedCategory.toLowerCase()
      ) {
        return false;
      }
      if (
        queryTokens.length > 0 &&
        !queryTokens.every((tok) => item.searchHaystack.includes(tok))
      ) {
        return false;
      }
      return true;
    });

    return [...matching].sort((a, b) => {
      if (activeSort === "oldest") {
        return a.timestampMs - b.timestampMs;
      }
      if (activeSort === "popular") {
        return b.views - a.views || b.timestampMs - a.timestampMs;
      }
      return b.timestampMs - a.timestampMs;
    });
  }, [indexedPosts, selectedCategory, normalizedQuery, activeSort]);

  // Determine Featured Lead Story when viewing the default unfiltered feed
  const { leadPost, gridPosts } = useMemo(() => {
    if (hasActiveFilters || filteredSortedPosts.length === 0) {
      return {
        leadPost: null,
        gridPosts: filteredSortedPosts,
      };
    }

    const featuredCandidate =
      filteredSortedPosts.find((item) => item.isFeatured) ??
      filteredSortedPosts[0];

    return {
      leadPost: featuredCandidate ?? null,
      gridPosts: featuredCandidate
        ? filteredSortedPosts.filter(
            (item) => item.idKey !== featuredCandidate.idKey
          )
        : filteredSortedPosts,
    };
  }, [filteredSortedPosts, hasActiveFilters]);

  const handleSortChange = useCallback(
    (nextSort: SortOption) => {
      setActiveSort(nextSort);
      contextSetSortBy?.(nextSort);
    },
    [contextSetSortBy]
  );

  const handleResetAllFilters = useCallback(() => {
    setSearchQuery("");
    setSelectedCategory("all");
    handleSortChange("newest");
  }, [handleSortChange]);

  const handleClearSearch = useCallback(() => {
    setSearchQuery("");
    searchInputRef.current?.focus();
  }, []);

  const hasMoreGridPosts = gridPosts.length > visibleGridCount;

  return (
    <div className="container-1218 mx-auto px-4 py-10 sm:px-6 sm:py-12 lg:py-14">
      {/* Discovery Bar: Search Input, Category Pills & Sort Control */}
      {indexedPosts.length > 0 ? (
        <div className="mb-10 rounded-2xl border border-border bg-card p-4 shadow-[0_2px_10px_var(--color-shadow-light)] sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            {/* Search Articles Input (16px mobile text prevents iOS Safari auto-zoom) */}
            <div className="relative flex-1 lg:max-w-md">
              <Icon
                icon="solar:magnifer-linear"
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && searchQuery) {
                    setSearchQuery("");
                  }
                }}
                placeholder="Search stories, topics, or authors…"
                aria-label="Search blog articles"
                className="h-11 w-full rounded-xl border border-border bg-surface-subtle pl-10 pr-9 text-base text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/20 sm:text-sm dark:bg-dark/60 dark:focus:bg-dark [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Clear article search"
                  className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-heading dark:hover:bg-dark"
                >
                  <Icon icon="solar:close-circle-bold" className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            {/* Sort Selector */}
            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <label
                htmlFor="hiilbox-blog-sort"
                className="text-xs font-semibold text-muted-foreground"
              >
                Sort by
              </label>
              <div className="relative">
                <select
                  id="hiilbox-blog-sort"
                  value={activeSort}
                  onChange={(e) =>
                    handleSortChange(normalizeSortOption(e.target.value))
                  }
                  className="h-11 cursor-pointer appearance-none rounded-xl border border-border bg-surface-subtle py-2 pl-3.5 pr-9 text-base font-semibold text-heading outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 sm:text-sm dark:bg-dark/60"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      className="bg-popover text-popover-foreground"
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
                <Icon
                  icon="solar:alt-arrow-down-linear"
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
              </div>
            </div>
          </div>

          {/* Horizontal Category Filter Pills */}
          {categoryOptions.length > 0 ? (
            <div
              role="tablist"
              aria-label="Filter articles by topic"
              className="mt-4 flex items-center gap-2 overflow-x-auto border-t border-border pt-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedCategory === "all"}
                onClick={() => setSelectedCategory("all")}
                className={`inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  selectedCategory === "all"
                    ? "bg-primary text-white"
                    : "border border-border bg-surface-subtle text-foreground hover:border-primary/50 hover:text-primary dark:bg-dark/50 dark:hover:text-primary"
                }`}
              >
                <span>All stories</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                    selectedCategory === "all"
                      ? "bg-white/20 text-white"
                      : "bg-card text-muted-foreground dark:bg-dark"
                  }`}
                >
                  {indexedPosts.length}
                </span>
              </button>

              {categoryOptions.map((cat) => {
                const isSelected =
                  selectedCategory.toLowerCase() === cat.name.toLowerCase();
                return (
                  <button
                    key={cat.name}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() =>
                      setSelectedCategory(isSelected ? "all" : cat.name)
                    }
                    className={`inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                      isSelected
                        ? "bg-primary text-white"
                        : "border border-border bg-surface-subtle text-foreground hover:border-primary/50 hover:text-primary dark:bg-dark/50 dark:hover:text-primary"
                    }`}
                  >
                    <span>{cat.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                        isSelected
                          ? "bg-white/20 text-white"
                          : "bg-card text-muted-foreground dark:bg-dark"
                      }`}
                    >
                      {cat.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Content Area */}
      {isContextLoading && indexedPosts.length === 0 ? (
        BLOG_LOADING_SKELETON
      ) : indexedPosts.length === 0 ? (
        <div className="rounded-3xl border border-border bg-card px-6 py-16 text-center shadow-[0_2px_10px_var(--color-shadow-light)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-lightprimary text-primary dark:bg-primary/20 dark:text-primary">
            <Icon icon="solar:document-text-linear" className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-xl font-bold text-heading">
            New stories are on the way
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            We are preparing field dispatches and fundraising guides. In the
            meantime, explore active verified campaigns across Hiilbox.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/campaigns"
              className="inline-flex min-h-[42px] items-center justify-center rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-primary-hover"
            >
              Explore verified campaigns
            </Link>
            <Link
              href="/how-it-works"
              className="inline-flex min-h-[42px] items-center justify-center rounded-full border border-border bg-surface-subtle px-5 py-2.5 text-sm font-semibold text-heading transition-colors hover:border-primary dark:bg-dark"
            >
              How Hiilbox works
            </Link>
          </div>
        </div>
      ) : filteredSortedPosts.length === 0 ? (
        <div className="rounded-3xl border border-border bg-card px-6 py-14 text-center shadow-[0_2px_10px_var(--color-shadow-light)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-lightprimary text-primary dark:bg-primary/20 dark:text-primary">
            <Icon icon="solar:magnifer-linear" className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-heading">
            {isSearching
              ? `No articles matched “${deferredQuery.trim()}”`
              : `No articles in ${selectedCategory}`}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
            Try a different search keyword or clear your active topic filter to
            browse all published stories.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-full bg-primary px-5 py-2 text-xs sm:text-sm font-bold text-white transition-colors hover:bg-primary-hover"
            >
              Show all articles
            </button>
            <Link
              href="/campaigns"
              className="inline-flex min-h-[40px] items-center justify-center rounded-full border border-border bg-surface-subtle px-5 py-2 text-xs sm:text-sm font-semibold text-heading transition-colors hover:border-primary dark:bg-dark"
            >
              Browse live campaigns
            </Link>
          </div>
        </div>
      ) : (
        <div
          style={{ opacity: isSearchStale ? 0.72 : 1 }}
          className="transition-opacity duration-150"
        >
          {/* Lead Story Spotlight (Shown on default unfiltered feed) */}
          {leadPost ? <FeaturedLeadArticle post={leadPost.raw} /> : null}

          {/* Archive Grid Section */}
          {gridPosts.length > 0 ? (
            <section aria-labelledby="blog-archive-heading">
              <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-3">
                  <h2
                    id="blog-archive-heading"
                    className="text-xl font-extrabold tracking-tight text-heading sm:text-2xl"
                  >
                    {isSearching
                      ? `Search results for “${deferredQuery.trim()}”`
                      : selectedCategory !== "all"
                        ? `${selectedCategory} articles`
                        : activeSort === "popular"
                          ? "Most read articles"
                          : activeSort === "oldest"
                            ? "Archive from the beginning"
                            : "Latest articles"}
                  </h2>
                  <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                    {filteredSortedPosts.length}{" "}
                    {filteredSortedPosts.length === 1 ? "article" : "articles"}
                  </span>
                </div>

                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="cursor-pointer text-xs font-bold text-primary underline-offset-4 hover:underline dark:text-primary"
                  >
                    Reset filters
                  </button>
                ) : null}
              </div>

              <div className="grid grid-cols-12 gap-6">
                {gridPosts.slice(0, visibleGridCount).map((item, idx) => (
                  <BlogPageCard
                    key={item.idKey}
                    post={item.raw}
                    index={idx}
                    searchQuery={isSearching ? deferredQuery : ""}
                  />
                ))}
              </div>

              {hasMoreGridPosts ? (
                <div className="mt-10 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleGridCount((prev) => prev + LOAD_MORE_STEP)
                    }
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-7 py-2.5 text-sm font-bold text-heading shadow-[0_2px_8px_var(--color-shadow-light)] transition-colors hover:border-primary hover:text-primary dark:hover:text-primary"
                  >
                    <span>Show more articles</span>
                    <Icon
                      icon="solar:alt-arrow-down-linear"
                      className="h-4 w-4"
                    />
                  </button>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Showing {Math.min(visibleGridCount, gridPosts.length)} of{" "}
                    {gridPosts.length} in this list
                  </span>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
};

export default BlogPageList