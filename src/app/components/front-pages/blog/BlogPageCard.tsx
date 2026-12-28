"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { Icon } from "@iconify/react";
import { BlogPostType } from "@/app/(DashboardLayout)/types/apps/blog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export interface BlogPageCardProps {
  post: BlogPostType;
  index?: number;
  searchQuery?: string;
}

const HTML_TAG_REGEX = /<[^>]*>/g;
const WHITESPACE_REGEX = /\s+/g;

const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function buildBlogPostHref(post: BlogPostType): string {
  const explicitHref = (post as any)?.href || (post as any)?.url;
  if (typeof explicitHref === "string" && explicitHref.trim()) {
    return explicitHref.trim();
  }

  const rawTitle = String(post?.title ?? "").trim();
  const slug =
    typeof (post as any)?.slug === "string" && (post as any).slug.trim()
      ? (post as any).slug.trim()
      : rawTitle
          .toLowerCase()
          .replace(/ /g, "-")
          .replace(/[^\w-]+/g, "");

  return `/frontend-pages/blog/detail/${slug}`;
}

export function stripBlogHtml(raw: unknown): string {
  if (!raw) return "";
  return String(raw)
    .replace(HTML_TAG_REGEX, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(WHITESPACE_REGEX, " ")
    .trim();
}

export function extractBlogExcerpt(
  post: BlogPostType,
  maxChars = 150
): string {
  const candidate = stripBlogHtml(
    (post as any)?.excerpt ??
      (post as any)?.summary ??
      (post as any)?.description ??
      post?.content ??
      ""
  );
  const cleanTitle = stripBlogHtml(post?.title);

  if (!candidate || candidate.toLowerCase() === cleanTitle.toLowerCase()) {
    return "";
  }

  if (candidate.length <= maxChars) return candidate;

  const probe = candidate.slice(0, maxChars + 1);
  const lastSpace = probe.lastIndexOf(" ");
  const cut =
    lastSpace >= Math.floor(maxChars * 0.6)
      ? probe.slice(0, lastSpace)
      : candidate.slice(0, maxChars);

  return `${cut.replace(/[\s,.;:\-–—|/!?]+$/, "")}…`;
}

export function estimateBlogReadMinutes(post: BlogPostType): number {
  const text = stripBlogHtml(
    `${post?.title ?? ""} ${(post as any)?.description ?? ""} ${post?.content ?? ""}`
  );
  if (!text) return 2;
  const words = text.split(WHITESPACE_REGEX).filter(Boolean).length;
  return Math.max(2, Math.min(25, Math.ceil(words / 190)));
}

export function formatBlogDate(rawDate: unknown): {
  label: string;
  iso?: string;
} {
  if (!rawDate) return { label: "Recent" };
  const parsed = rawDate instanceof Date ? rawDate : new Date(String(rawDate));
  if (Number.isNaN(parsed.getTime())) {
    return { label: "Recent" };
  }
  return {
    label: DATE_FORMATTER.format(parsed),
    iso: parsed.toISOString(),
  };
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function HighlightBlogMatch({
  text,
  query,
}: {
  text: string;
  query?: string;
}) {
  const trimmed = (query ?? "").trim();
  if (trimmed.length < 2) return <>{text}</>;

  const parts = text.split(new RegExp(`(${escapeRegExp(trimmed)})`, "gi"));
  return (
    <>
      {parts.map((part, idx) =>
        part.toLowerCase() === trimmed.toLowerCase() ? (
          <mark
            key={idx}
            className="rounded-xs bg-lightprimary px-0.5 text-primary dark:bg-primary/30 dark:text-primary"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

const BlogPageCard = ({ post, searchQuery = "" }: BlogPageCardProps) => {
  const {
    coverImg,
    title,
    view,
    comments,
    category,
    author,
    createdAt,
  }: any = post;

  const cleanTitle = stripBlogHtml(title) || "Untitled article";
  const href = buildBlogPostHref(post);
  const excerpt = extractBlogExcerpt(post, 145);
  const readMinutes = estimateBlogReadMinutes(post);
  const { label: dateLabel, iso: dateIso } = formatBlogDate(createdAt);
  const authorName = String(author?.name ?? "").trim() || "Hiilbox Editorial";
  const authorInitial = authorName.charAt(0).toUpperCase();
  const categoryLabel = String(category ?? "").trim() || "Updates";
  const viewCount = Number(view ?? 0);
  const commentCount = Array.isArray(comments) ? comments.length : 0;
  const hasCover = typeof coverImg === "string" && coverImg.trim().length > 0;

  return (
    <article
      itemScope
      itemType="https://schema.org/BlogPosting"
      className="col-span-12 flex md:col-span-6 lg:col-span-4"
    >
      <div className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)] transition-colors duration-200 hover:border-primary/45">
        {/* 16:10 Clean Photography Frame */}
        <Link
          href={href}
          aria-label={cleanTitle}
          className="relative block aspect-[16/10] w-full overflow-hidden bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:bg-dark"
        >
          {hasCover ? (
            <Image
              src={coverImg}
              alt={cleanTitle}
              fill
              sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 380px"
              className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-lightprimary text-primary dark:bg-primary/15 dark:text-primary">
              <Icon
                icon="solar:document-text-line-duotone"
                className="h-10 w-10 opacity-75"
              />
            </div>
          )}
        </Link>

        {/* Editorial Body */}
        <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
          <div>
            {/* Category + Read Time */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                itemProp="articleSection"
                className="inline-flex items-center rounded-full border border-primary/20 bg-lightprimary px-3 py-0.5 text-xs font-semibold text-primary dark:border-primary/30 dark:bg-primary/15 dark:text-primary"
              >
                {categoryLabel}
              </span>
              <span className="text-xs font-medium text-muted-foreground">
                {readMinutes} min read
              </span>
            </div>

            {/* Article H3 Headline */}
            <h3
              itemProp="headline"
              className="mt-3.5 text-lg font-bold leading-snug tracking-tight text-heading transition-colors group-hover:text-primary sm:text-[19px] dark:group-hover:text-primary"
            >
              <Link
                href={href}
                className="line-clamp-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <HighlightBlogMatch text={cleanTitle} query={searchQuery} />
              </Link>
            </h3>

            {/* Optional 2-Line Excerpt */}
            {excerpt ? (
              <p
                itemProp="description"
                className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground"
              >
                <HighlightBlogMatch text={excerpt} query={searchQuery} />
              </p>
            ) : null}
          </div>

          {/* Author Byline, Date & Engagement Metadata */}
          <div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-4">
            <div
              itemProp="author"
              itemScope
              itemType="https://schema.org/Person"
              className="flex min-w-0 items-center gap-2.5"
            >
              <Avatar className="h-8 w-8 shrink-0 border border-border">
                {author?.avatar ? (
                  <AvatarImage src={author.avatar} alt={authorName} />
                ) : null}
                <AvatarFallback className="bg-lightprimary text-xs font-bold text-primary dark:bg-primary/20 dark:text-primary">
                  {authorInitial}
                </AvatarFallback>
              </Avatar>

              <div className="min-w-0">
                <p
                  itemProp="name"
                  className="truncate text-xs font-semibold text-heading"
                >
                  {authorName}
                </p>
                {dateIso ? (
                  <time
                    itemProp="datePublished"
                    dateTime={dateIso}
                    className="block text-[11px] text-muted-foreground"
                  >
                    {dateLabel}
                  </time>
                ) : (
                  <span className="block text-[11px] text-muted-foreground">
                    {dateLabel}
                  </span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3 text-xs font-medium text-muted-foreground tabular-nums">
              {viewCount > 0 ? (
                <span
                  title={`${viewCount.toLocaleString()} views`}
                  className="inline-flex items-center gap-1"
                >
                  <Icon
                    icon="solar:eye-linear"
                    className="h-3.5 w-3.5 shrink-0"
                  />
                  <span>{viewCount.toLocaleString()}</span>
                </span>
              ) : null}

              <span
                title={`${commentCount} ${
                  commentCount === 1 ? "comment" : "comments"
                }`}
                className="inline-flex items-center gap-1"
              >
                <Icon
                  icon="solar:chat-round-line-linear"
                  className="h-3.5 w-3.5 shrink-0"
                />
                <span>{commentCount}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};

export default BlogPageCard;