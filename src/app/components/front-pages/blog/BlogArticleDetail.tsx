"use client";

import React, {
  FormEvent,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Icon } from "@iconify/react";
import type {
  BlogPostType,
  BlogType,
} from "@/app/(DashboardLayout)/types/apps/blog";
import {
  BlogContext,
  BlogContextProps,
} from "@/app/context/BlogContext/index";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { savedDashboardUser } from "@/lib/dashboard/roles";
import StartCampaignButton from "@/app/components/front-pages/StartCampaignButton";
import BlogPageCard from "./BlogPageCard";

export interface BlogArticleDetailProps {
  slug?: string;
}

interface ArticleHeadingItem {
  id: string;
  text: string;
  level: 2 | 3;
}

const SITE_URL = "https://hiilbox.com";
const LOGO_URL = "https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp";
const DEFAULT_SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";

const HTML_TAG_REGEX = /<[^>]*>/g;
const WHITESPACE_REGEX = /\s+/g;

const FULL_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
});

// Hoist static loading skeleton outside component (vercel-react-best-practices: rendering-hoist-jsx)
const ARTICLE_DETAIL_SKELETON = (
  <div
    aria-busy="true"
    aria-label="Loading article"
    className="container-1218 mx-auto px-4 py-10 sm:px-6 sm:py-14"
  >
    <div className="max-w-3xl space-y-4">
      <div className="h-4 w-40 animate-pulse rounded bg-surface-subtle dark:bg-dark" />
      <div className="h-6 w-28 animate-pulse rounded-full bg-surface-subtle dark:bg-dark" />
      <div className="h-10 w-full animate-pulse rounded-xl bg-surface-subtle dark:bg-dark" />
      <div className="h-10 w-4/5 animate-pulse rounded-xl bg-surface-subtle dark:bg-dark" />
      <div className="flex items-center gap-3 pt-3">
        <div className="h-11 w-11 animate-pulse rounded-full bg-surface-subtle dark:bg-dark" />
        <div className="space-y-2">
          <div className="h-3.5 w-32 animate-pulse rounded bg-surface-subtle dark:bg-dark" />
          <div className="h-3 w-24 animate-pulse rounded bg-surface-subtle dark:bg-dark" />
        </div>
      </div>
    </div>

    <div className="mt-8 aspect-[16/9] max-h-[500px] w-full animate-pulse rounded-3xl bg-surface-subtle dark:bg-dark" />

    <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-8">
        <div className="h-4 w-full animate-pulse rounded bg-surface-subtle dark:bg-dark" />
        <div className="h-4 w-11/12 animate-pulse rounded bg-surface-subtle dark:bg-dark" />
        <div className="h-4 w-full animate-pulse rounded bg-surface-subtle dark:bg-dark" />
        <div className="h-4 w-3/4 animate-pulse rounded bg-surface-subtle dark:bg-dark" />
      </div>
      <div className="hidden lg:col-span-4 lg:block">
        <div className="h-52 w-full animate-pulse rounded-2xl bg-surface-subtle dark:bg-dark" />
      </div>
    </div>
  </div>
);

function stripHtml(raw: unknown): string {
  if (!raw) return "";
  return String(raw)
    .replace(HTML_TAG_REGEX, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&ndash;/gi, "–")
    .replace(/&mdash;/gi, "—")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCharCode(Number(dec))
    )
    .replace(WHITESPACE_REGEX, " ")
    .trim();
}

function toTitleSlug(rawTitle: unknown): string {
  return stripHtml(rawTitle)
    .toLowerCase()
    .replace(/ /g, "-")
    .replace(/[^\w-]+/g, "");
}

function toCompactSlug(rawTitle: unknown): string {
  return stripHtml(rawTitle)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function createUniqueClientId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function countWordsAndReadTime(rawText: string): {
  wordCount: number;
  readMinutes: number;
} {
  const clean = stripHtml(rawText);
  if (!clean) return { wordCount: 0, readMinutes: 2 };
  const words = clean.split(WHITESPACE_REGEX).filter(Boolean).length;
  return {
    wordCount: words,
    readMinutes: Math.max(2, Math.min(30, Math.ceil(words / 190))),
  };
}

function formatPublishedDate(rawDate: unknown): {
  label: string;
  iso?: string;
} {
  if (!rawDate) return { label: "Recently published" };
  const parsed = rawDate instanceof Date ? rawDate : new Date(String(rawDate));
  if (Number.isNaN(parsed.getTime())) {
    return { label: "Recently published" };
  }
  return {
    label: FULL_DATE_FORMATTER.format(parsed),
    iso: parsed.toISOString(),
  };
}

function truncateExcerpt(raw: string, maxChars = 160): string {
  const clean = stripHtml(raw);
  if (clean.length <= maxChars) return clean;
  const probe = clean.slice(0, maxChars + 1);
  const lastSpace = probe.lastIndexOf(" ");
  const cut =
    lastSpace >= Math.floor(maxChars * 0.6)
      ? probe.slice(0, lastSpace)
      : clean.slice(0, maxChars);
  return `${cut.replace(/[\s,.;:\-–—|/!?]+$/, "")}…`;
}

/**
 * Normalizes CMS HTML so:
 * 1. Any accidental <h1> inside the post body becomes <h2> (preserving a single page H1).
 * 2. Every <h2> and <h3> gets a deterministic id="..." anchor for Table of Contents deep-links.
 */
function prepareArticleHtmlAndHeadings(rawHtml: string): {
  html: string;
  headings: ArticleHeadingItem[];
} {
  if (!rawHtml || !rawHtml.trim()) {
    return { html: "", headings: [] };
  }

  // Demote inner H1 tags to H2 so document heading hierarchy stays strictly valid
  const demoted = rawHtml
    .replace(/<h1(\b[^>]*)>/gi, "<h2$1>")
    .replace(/<\/h1>/gi, "</h2>");

  const headings: ArticleHeadingItem[] = [];
  const usedIds = new Set<string>();

  const processed = demoted.replace(
    /<h([23])(\b[^>]*)>([\s\S]*?)<\/h\1>/gi,
    (fullMatch, levelStr: string, attrs: string, innerHtml: string) => {
      const text = stripHtml(innerHtml);
      if (!text) return fullMatch;

      const level = Number(levelStr) === 3 ? 3 : 2;
      const existingIdMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);

      let anchorId = existingIdMatch?.[1]?.trim() || "";
      if (!anchorId) {
        const base = toCompactSlug(text) || `section-${headings.length + 1}`;
        anchorId = base;
        let suffix = 2;
        while (usedIds.has(anchorId)) {
          anchorId = `${base}-${suffix}`;
          suffix += 1;
        }
      }

      usedIds.add(anchorId);
      headings.push({ id: anchorId, text, level });

      if (existingIdMatch) {
        return `<h${level}${attrs}>${innerHtml}</h${level}>`;
      }
      return `<h${level} id="${anchorId}"${attrs}>${innerHtml}</h${level}>`;
    }
  );

  return { html: processed, headings };
}

function ArticleCommentCard({
  comment,
  isReply = false,
}: {
  comment: BlogType | any;
  isReply?: boolean;
}) {
  const commenterName =
    String(
      comment?.profile?.name ??
        comment?.author?.name ??
        comment?.name ??
        "Community supporter"
    ).trim() || "Community supporter";

  const commenterAvatar = String(
    comment?.profile?.avatar ?? comment?.avatar ?? ""
  ).trim();

  const timeRaw = comment?.profile?.time ?? comment?.time ?? comment?.createdAt;
  const timeLabel = useMemo(() => {
    if (!timeRaw) return "Recently";
    const str = String(timeRaw).trim();
    if (!str) return "Recently";
    const asDate = new Date(str);
    if (!Number.isNaN(asDate.getTime()) && str.length > 6) {
      return FULL_DATE_FORMATTER.format(asDate);
    }
    return str;
  }, [timeRaw]);

  const bodyText = stripHtml(
    comment?.comment ?? comment?.content ?? comment?.text ?? ""
  );
  const replies = Array.isArray(comment?.replies) ? comment.replies : [];

  if (!bodyText) return null;

  return (
    <div
      className={
        isReply
          ? "mt-3.5 rounded-xl border border-border bg-surface-subtle p-4 dark:bg-dark/60"
          : "rounded-2xl border border-border bg-card p-5 shadow-[0_1px_4px_var(--color-shadow-light)]"
      }
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar className="h-9 w-9 shrink-0 border border-border">
            {commenterAvatar ? (
              <AvatarImage src={commenterAvatar} alt={commenterName} />
            ) : null}
            <AvatarFallback className="bg-lightprimary text-xs font-bold text-primary dark:bg-primary/20 dark:text-primary">
              {commenterName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-heading">
              {commenterName}
            </p>
            <span className="block text-xs text-muted-foreground">
              {timeLabel}
            </span>
          </div>
        </div>
      </div>

      <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-foreground">
        {bodyText}
      </p>

      {replies.length > 0 ? (
        <div className="mt-3 border-l-2 border-primary/25 pl-4">
          {replies.map((reply: any, idx: number) => (
            <ArticleCommentCard
              key={String(reply?.id ?? `reply-${idx}`)}
              comment={reply}
              isReply={true}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function BlogArticleDetail({ slug }: BlogArticleDetailProps) {
  const blogCtx = useContext(BlogContext) as BlogContextProps & {
    isLoading?: boolean;
  };
  const posts: BlogPostType[] = Array.isArray(blogCtx?.posts)
    ? blogCtx.posts
    : [];
  const setLoading = blogCtx?.setLoading;
  const addComment = blogCtx?.addComment;
  const contextIsLoading = Boolean(blogCtx?.isLoading);

  const pathName = usePathname();
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const articleBodyRef = useRef<HTMLDivElement | null>(null);

  const [initialHydrating, setInitialHydrating] = useState(
    () => posts.length === 0
  );
  const [commentName, setCommentName] = useState("");
  const [commentAvatar, setCommentAvatar] = useState("");
  const [hasSavedProfileName, setHasSavedProfileName] = useState(false);
  const [replyTxt, setReplyTxt] = useState("");
  const [commentError, setCommentError] = useState("");
  const [commentSuccess, setCommentSuccess] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Resolve target slug from server prop or pathname (handles trailing slashes cleanly)
  const activeSlug = useMemo(() => {
    const fromProp = String(slug ?? "").trim();
    if (fromProp) return decodeURIComponent(fromProp).toLowerCase();
    const lastSegment =
      (pathName || "").split("/").filter(Boolean).pop() ?? "";
    return decodeURIComponent(lastSegment).trim().toLowerCase();
  }, [slug, pathName]);

  // Match post across explicit slug, title-derived slug, compact slug, or ID
  const post = useMemo<BlogPostType | undefined>(() => {
    if (!activeSlug || posts.length === 0) return undefined;

    return posts.find((p) => {
      const explicitSlug = String((p as any)?.slug ?? "")
        .trim()
        .toLowerCase();
      if (explicitSlug && explicitSlug === activeSlug) return true;

      if (toTitleSlug(p.title) === activeSlug) return true;
      if (toCompactSlug(p.title) === activeSlug) return true;

      return String(p.id ?? "").trim().toLowerCase() === activeSlug;
    });
  }, [posts, activeSlug]);

  // Hydrate signed-in user's name for commenting so comments never impersonate the article author
  useEffect(() => {
    const saved = savedDashboardUser();
    if (!saved) return;

    const fullName = [saved.first_name, saved.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();
    const resolvedName = String(
      fullName || saved.display_name || saved.name || saved.username || ""
    ).trim();

    if (resolvedName) {
      setCommentName(resolvedName);
      setHasSavedProfileName(true);
    }

    const rawAvatar = saved.avatar_url ?? saved.avatar ?? saved.image;
    if (typeof rawAvatar === "string" && rawAvatar.trim()) {
      setCommentAvatar(rawAvatar.trim());
    }
  }, []);

  // Settle initial loading state gracefully without flashing "No Post Found" prematurely
  useEffect(() => {
    if (posts.length > 0) {
      setInitialHydrating(false);
      setLoading?.(false);
      return;
    }

    const timer = setTimeout(() => {
      setInitialHydrating(false);
      setLoading?.(false);
    }, 650);

    return () => clearTimeout(timer);
  }, [posts.length, setLoading]);

  // 60fps zero-rerender reading progress bar via passive scroll listener
  useEffect(() => {
    const updateProgress = () => {
      const bar = progressBarRef.current;
      const bodyEl = articleBodyRef.current;
      if (!bar || !bodyEl) return;

      const rect = bodyEl.getBoundingClientRect();
      const totalScrollable = Math.max(
        1,
        bodyEl.offsetHeight - window.innerHeight * 0.55
      );
      const scrolled = Math.min(
        totalScrollable,
        Math.max(0, -rect.top + window.innerHeight * 0.15)
      );
      const ratio = Math.min(1, Math.max(0, scrolled / totalScrollable));
      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    };

    updateProgress();
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
    };
  }, [post?.id]);

  const rawContent = String((post as any)?.content ?? "");
  const cleanTitle = stripHtml(post?.title) || "Article";
  const categoryLabel = String(post?.category ?? "").trim() || "Updates";
  const authorName =
    String(post?.author?.name ?? "").trim() || "Hiilbox Editorial";
  const authorInitial = authorName.charAt(0).toUpperCase();
  const { label: dateLabel, iso: dateIso } = formatPublishedDate(
    post?.createdAt
  );
  const { wordCount, readMinutes } = useMemo(
    () =>
      countWordsAndReadTime(
        `${post?.title ?? ""} ${(post as any)?.description ?? ""} ${rawContent}`
      ),
    [post, rawContent]
  );

  const { html: normalizedHtml, headings } = useMemo(
    () => prepareArticleHtmlAndHeadings(rawContent),
    [rawContent]
  );

  const canonicalSlug =
    String((post as any)?.slug ?? "").trim() ||
    toTitleSlug(post?.title) ||
    activeSlug;
  const canonicalUrl = `${SITE_URL}/frontend-pages/blog/detail/${encodeURIComponent(canonicalSlug)}`;

  // Sync exact article title into document.title once post hydrates
  useEffect(() => {
    if (!post?.title) return;
    const base = stripHtml(post.title);
    if (!base) return;
    const suffix = " - Blog | Hiilbox";
    const maxBase = 60 - suffix.length;
    const trimmed =
      base.length <= maxBase
        ? base
        : `${base.slice(0, maxBase - 1).replace(/\s+\S*$/, "")}…`;
    document.title = `${trimmed}${suffix}`;
  }, [post?.title]);

  // Related articles (prioritize same category, exclude current post, cap at 3)
  const relatedPosts = useMemo<BlogPostType[]>(() => {
    if (!post || posts.length <= 1) return [];
    const currentCategory = categoryLabel.toLowerCase();

    return posts
      .filter(
        (candidate) =>
          candidate.id !== post.id && candidate.title !== post.title
      )
      .sort((a, b) => {
        const aSameCat =
          String(a.category ?? "").trim().toLowerCase() === currentCategory
            ? 1
            : 0;
        const bSameCat =
          String(b.category ?? "").trim().toLowerCase() === currentCategory
            ? 1
            : 0;
        if (bSameCat !== aSameCat) return bSameCat - aSameCat;

        const aTime = a.createdAt ? new Date(String(a.createdAt)).getTime() : 0;
        const bTime = b.createdAt ? new Date(String(b.createdAt)).getTime() : 0;
        return bTime - aTime;
      })
      .slice(0, 3);
  }, [post, posts, categoryLabel]);

  // Build BlogPosting + BreadcrumbList JSON-LD structured data for the active article
  const articleJsonLdHtml = useMemo(() => {
    if (!post) return "";

    const descriptionText = truncateExcerpt(
      String(
        (post as any)?.excerpt ?? (post as any)?.description ?? rawContent
      ),
      158
    );
    const imageUrl =
      typeof post.coverImg === "string" && post.coverImg.trim()
        ? post.coverImg.startsWith("http")
          ? post.coverImg
          : `${SITE_URL}${post.coverImg.startsWith("/") ? "" : "/"}${post.coverImg}`
        : DEFAULT_SHARE_IMAGE;

    const schema = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BlogPosting",
          "@id": `${canonicalUrl}#article`,
          mainEntityOfPage: {
            "@type": "WebPage",
            "@id": canonicalUrl,
          },
          headline: cleanTitle,
          name: cleanTitle,
          description:
            descriptionText || `${cleanTitle} — Read on the Hiilbox Blog.`,
          image: [imageUrl],
          articleSection: categoryLabel,
          inLanguage: "en-US",
          ...(wordCount > 0 ? { wordCount } : {}),
          ...(dateIso
            ? {
                datePublished: dateIso,
                dateModified: dateIso,
              }
            : {}),
          author: {
            "@type": "Person",
            name: authorName,
          },
          publisher: {
            "@type": "Organization",
            "@id": `${SITE_URL}/#organization`,
            name: "Hiilbox",
            logo: {
              "@type": "ImageObject",
              url: LOGO_URL,
            },
          },
          isPartOf: {
            "@type": "Blog",
            "@id": `${SITE_URL}/blog#blog`,
            name: "Hiilbox Blog",
            url: `${SITE_URL}/blog`,
          },
        },
        {
          "@type": "BreadcrumbList",
          "@id": `${canonicalUrl}#breadcrumb`,
          itemListElement: [
            {
              "@type": "ListItem",
              position: 1,
              name: "Home",
              item: SITE_URL,
            },
            {
              "@type": "ListItem",
              position: 2,
              name: "Blog",
              item: `${SITE_URL}/blog`,
            },
            {
              "@type": "ListItem",
              position: 3,
              name: cleanTitle,
              item: canonicalUrl,
            },
          ],
        },
      ],
    };

    return JSON.stringify(schema).replace(/</g, "\\u003c");
  }, [
    post,
    canonicalUrl,
    cleanTitle,
    rawContent,
    categoryLabel,
    wordCount,
    dateIso,
    authorName,
  ]);

  const handleCopyLink = useCallback(async () => {
    const shareTarget =
      typeof window !== "undefined" ? window.location.href : canonicalUrl;
    try {
      await navigator.clipboard.writeText(shareTarget);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  }, [canonicalUrl]);

  const handleCommentSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!post || !post.id) return;

    const trimmedName = commentName.trim() || "Community Supporter";
    const trimmedComment = replyTxt.trim();

    if (!trimmedComment) {
      setCommentError("Write a comment before posting.");
      setCommentSuccess(false);
      return;
    }

    setCommentError("");
    const newComment = {
      id: createUniqueClientId("comm_"),
      profile: {
        id: createUniqueClientId("user_"),
        avatar: commentAvatar,
        name: trimmedName,
        time: "Just now",
      },
      comment: trimmedComment,
      replies: [],
      postId: post.id,
    };

    addComment(post.id, newComment);
    setReplyTxt("");
    setCommentSuccess(true);
  };

  // 1. Loading Skeleton (prevents premature "No Post Found" flash)
  if (!post && (contextIsLoading || initialHydrating)) {
    return ARTICLE_DETAIL_SKELETON;
  }

  // 2. Actionable Not-Found Empty State
  if (!post) {
    const recentFallback = posts.slice(0, 3);
    return (
      <div className="container-1218 mx-auto px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-xl rounded-3xl border border-border bg-card px-6 py-12 text-center shadow-[0_2px_10px_var(--color-shadow-light)] sm:px-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-lightprimary text-primary dark:bg-primary/20 dark:text-primary">
            <Icon
              icon="solar:document-text-line-duotone"
              className="h-6 w-6"
            />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-heading">
            We couldn&apos;t find that article
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
            The link may have changed or the story may have been moved. Browse
            our latest guides and community dispatches below.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/blog"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-primary-hover"
            >
              <Icon icon="solar:arrow-left-linear" className="h-4 w-4" />
              <span>Back to all articles</span>
            </Link>
            <Link
              href="/campaigns"
              className="inline-flex min-h-[42px] items-center justify-center rounded-full border border-border bg-surface-subtle px-5 py-2.5 text-sm font-semibold text-heading transition-colors hover:border-primary dark:bg-dark"
            >
              Explore live campaigns
            </Link>
          </div>
        </div>

        {recentFallback.length > 0 ? (
          <section
            aria-labelledby="fallback-recent-stories"
            className="mt-14 border-t border-border pt-12"
          >
            <h2
              id="fallback-recent-stories"
              className="mb-6 text-xl font-extrabold text-heading"
            >
              Recent articles from Hiilbox
            </h2>
            <div className="grid grid-cols-12 gap-6">
              {recentFallback.map((item, idx) => (
                <BlogPageCard
                  key={String(item.id ?? idx)}
                  post={item}
                  index={idx}
                />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    );
  }

  const viewCount = Number(post.view ?? 0) || 0;
  const commentsList = Array.isArray(post.comments) ? post.comments : [];
  const commentCount = commentsList.length;
  const hasCover =
    typeof post.coverImg === "string" && post.coverImg.trim().length > 0;

  const encodedShareUrl = encodeURIComponent(canonicalUrl);
  const encodedShareText = encodeURIComponent(`${cleanTitle} — Hiilbox Blog`);
  const whatsappHref = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${cleanTitle} ${canonicalUrl}`)}`;
  const xHref = `https://x.com/intent/tweet?url=${encodedShareUrl}&text=${encodedShareText}`;
  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodedShareUrl}`;
  const linkedinHref = `https://www.linkedin.com/sharing/share-offsite/?url=${encodedShareUrl}`;

  return (
    <div className="relative w-full bg-background text-foreground">
      {/* Structured Data */}
      {articleJsonLdHtml ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: articleJsonLdHtml }}
        />
      ) : null}

      {/* Top Viewport Reading Progress Hairline */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-40 h-0.5 bg-transparent"
      >
        <div
          ref={progressBarRef}
          style={{ transform: "scaleX(0)" }}
          className="h-full w-full origin-left bg-primary transition-transform duration-75"
        />
      </div>

      {/* =====================================================
          1. EDITORIAL ARTICLE HEADER & WIDESCREEN LEAD IMAGE
      ===================================================== */}
      <article
        itemScope
        itemType="https://schema.org/BlogPosting"
        className="w-full"
      >
        <header className="border-b border-border bg-background">
          <div className="container-1218 mx-auto px-4 pt-8 pb-8 sm:px-6 sm:pt-12 sm:pb-10">
            {/* Breadcrumb Navigation */}
            <nav aria-label="Breadcrumb" className="mb-6">
              <ol className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-medium text-muted-foreground">
                <li>
                  <Link
                    href="/"
                    className="transition-colors hover:text-primary dark:hover:text-primary"
                  >
                    Home
                  </Link>
                </li>
                <li aria-hidden="true" className="text-border">
                  /
                </li>
                <li>
                  <Link
                    href="/blog"
                    className="transition-colors hover:text-primary dark:hover:text-primary"
                  >
                    Blog
                  </Link>
                </li>
                <li aria-hidden="true" className="text-border">
                  /
                </li>
                <li className="font-semibold text-primary dark:text-primary">
                  {categoryLabel}
                </li>
              </ol>
            </nav>

            {/* Category Pill & Reading Time */}
            <div className="flex flex-wrap items-center gap-3">
              <span
                itemProp="articleSection"
                className="inline-flex items-center rounded-full border border-primary/25 bg-lightprimary px-3.5 py-1 text-xs font-bold text-primary dark:border-primary/35 dark:bg-primary/15 dark:text-primary"
              >
                {categoryLabel}
              </span>
              <span className="text-xs sm:text-sm font-medium text-muted-foreground">
                {readMinutes} min read
              </span>
            </div>

            {/* Authoritative Single H1 */}
            <h1
              itemProp="headline"
              className="mt-4 max-w-4xl text-3xl font-extrabold leading-[1.15] tracking-tight text-heading sm:text-4xl lg:text-[44px]"
            >
              {cleanTitle}
            </h1>

            {/* Author Byline, Date, Engagement & Quick Share */}
            <div className="my-6 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
              <div className="flex flex-wrap items-center gap-4">
                <div
                  itemProp="author"
                  itemScope
                  itemType="https://schema.org/Person"
                  className="flex items-center gap-3"
                >
                  <Avatar className="h-11 w-11 shrink-0 border border-border">
                    {post.author?.avatar ? (
                      <AvatarImage
                        src={post.author.avatar}
                        alt={authorName}
                      />
                    ) : null}
                    <AvatarFallback className="bg-lightprimary text-sm font-bold text-primary dark:bg-primary/20 dark:text-primary">
                      {authorInitial}
                    </AvatarFallback>
                  </Avatar>

                  <div>
                    <p
                      itemProp="name"
                      className="text-sm font-bold text-heading"
                    >
                      {authorName}
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
                      {dateIso ? (
                        <time itemProp="datePublished" dateTime={dateIso}>
                          {dateLabel}
                        </time>
                      ) : (
                        <span>{dateLabel}</span>
                      )}
                      {viewCount > 0 ? (
                        <span className="border-l border-border pl-2.5 tabular-nums">
                          {viewCount.toLocaleString()} views
                        </span>
                      ) : null}
                      <a
                        href="#article-discussion"
                        className="border-l border-border pl-2.5 font-medium transition-colors hover:text-primary dark:hover:text-primary tabular-nums"
                      >
                        {commentCount}{" "}
                        {commentCount === 1 ? "comment" : "comments"}
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact Header Share Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Share article on WhatsApp"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-3.5 text-xs font-semibold text-heading transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary dark:bg-dark dark:hover:bg-primary/15 dark:hover:text-primary"
                >
                  <Icon
                    icon="fa-brands:whatsapp"
                    className="h-3.5 w-3.5 text-primary dark:text-primary"
                  />
                  <span>WhatsApp</span>
                </a>

                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-primary hover:text-primary dark:hover:text-primary"
                >
                  <Icon
                    icon={
                      copiedLink
                        ? "solar:check-circle-bold"
                        : "solar:link-minimalistic-2-linear"
                    }
                    className="h-4 w-4 text-primary dark:text-primary"
                  />
                  <span>{copiedLink ? "Link copied" : "Copy link"}</span>
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Widescreen Hero Cover Image */}
        {hasCover ? (
          <div className="container-1218 mx-auto px-4 pt-8 sm:px-6 sm:pt-10">
            <figure className="relative aspect-[16/9] max-h-[520px] w-full overflow-hidden rounded-2xl border border-border bg-surface-subtle shadow-[0_12px_32px_-12px_var(--color-shadow-md)] sm:rounded-3xl dark:bg-dark">
              <Image
                src={post.coverImg!}
                alt={cleanTitle}
                fill
                priority
                sizes="(max-width: 1240px) 100vw, 1218px"
                className="object-cover object-center"
              />
            </figure>
          </div>
        ) : null}

        {/* =====================================================
            2. TWO-COLUMN READING WORKSPACE & STICKY RAIL
        ===================================================== */}
        <div className="container-1218 mx-auto px-4 py-10 sm:px-6 sm:py-12 lg:py-14">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-12 py-10 sm:px-6 sm:py-12 lg:py-14">
            {/* Left 8 Columns: Focused 68ch Prose + Discussion */}
            <div className="min-w-0 lg:col-span-8">
              {/* Mobile Collapsible Table of Contents (Only when 2+ headings exist) */}
              {headings.length >= 2 ? (
                <details className="mb-8 rounded-2xl border border-border bg-surface-subtle p-4 lg:hidden dark:bg-dark">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold text-heading">
                    <span className="inline-flex items-center gap-2">
                      <Icon
                        icon="solar:list-check-minimalistic-linear"
                        className="h-4 w-4 text-primary dark:text-primary"
                      />
                      <span>In this article ({headings.length})</span>
                    </span>
                    <Icon
                      icon="solar:alt-arrow-down-linear"
                      className="h-4 w-4 text-muted-foreground"
                    />
                  </summary>
                  <nav
                    aria-label="Table of contents"
                    className="mt-3 border-t border-border pt-3"
                  >
                    <ul className="space-y-2 text-sm">
                      {headings.map((h) => (
                        <li
                          key={h.id}
                          className={h.level === 3 ? "pl-3.5" : ""}
                        >
                          <a
                            href={`#${h.id}`}
                            className="block text-muted-foreground transition-colors hover:text-primary dark:hover:text-primary"
                          >
                            {h.text}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                </details>
              ) : null}

              {/* Focused Editorial Prose Body */}
              <div ref={articleBodyRef} className="max-w-[68ch]">
                {normalizedHtml ? (
                  <div
                    itemProp="articleBody"
                    className="text-base leading-[1.8] text-foreground sm:text-[17px]
                      [&_h2]:mt-10 [&_h2]:mb-4 [&_h2]:scroll-mt-24 [&_h2]:text-2xl [&_h2]:font-extrabold [&_h2]:leading-snug [&_h2]:tracking-tight [&_h2]:text-heading sm:[&_h2]:text-[26px]
                      [&_h3]:mt-8 [&_h3]:mb-3 [&_h3]:scroll-mt-24 [&_h3]:text-xl [&_h3]:font-bold [&_h3]:leading-snug [&_h3]:text-heading
                      [&_h4]:mt-6 [&_h4]:mb-2.5 [&_h4]:text-lg [&_h4]:font-bold [&_h4]:text-heading
                      [&_p]:my-5 [&_p]:leading-[1.8] [&_p]:text-foreground
                      [&_strong]:font-bold [&_strong]:text-heading
                      [&_ul]:my-5 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6
                      [&_ol]:my-5 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-6
                      [&_li]:leading-relaxed [&_li]:text-foreground
                      [&_a]:font-semibold [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4 hover:[&_a]:opacity-85 dark:[&_a]:text-primary
                      [&_blockquote]:my-7 [&_blockquote]:rounded-r-2xl [&_blockquote]:border-l-4 [&_blockquote]:border-primary [&_blockquote]:bg-surface-subtle [&_blockquote]:px-5 [&_blockquote]:py-4 [&_blockquote]:italic [&_blockquote]:text-heading dark:[&_blockquote]:bg-dark
                      [&_img]:my-7 [&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-2xl [&_img]:border [&_img]:border-border
                      [&_figure]:my-7
                      [&_figcaption]:mt-2 [&_figcaption]:text-center [&_figcaption]:text-xs [&_figcaption]:text-muted-foreground
                      [&_hr]:my-8 [&_hr]:border-border
                      [&_pre]:my-6 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:border [&_pre]:border-border [&_pre]:bg-surface-subtle [&_pre]:p-4 [&_pre]:text-sm dark:[&_pre]:bg-dark
                      [&_code]:rounded [&_code]:bg-surface-subtle [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-sm dark:[&_code]:bg-dark
                      [&_table]:my-6 [&_table]:w-full [&_table]:border-collapse [&_table]:text-sm
                      [&_th]:border [&_th]:border-border [&_th]:bg-surface-subtle [&_th]:px-3.5 [&_th]:py-2.5 [&_th]:text-left [&_th]:font-bold [&_th]:text-heading dark:[&_th]:bg-dark
                      [&_td]:border [&_td]:border-border [&_td]:px-3.5 [&_td]:py-2.5"
                    dangerouslySetInnerHTML={{ __html: normalizedHtml }}
                  />
                ) : (
                  <p className="text-base leading-relaxed text-muted-foreground">
                    Full story details will be published shortly.
                  </p>
                )}

                {/* Bottom Share & Back-to-Blog Strip */}
                <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-y border-border py-5">
                  <Link
                    href="/blog"
                    className="inline-flex items-center gap-2 text-sm font-bold text-heading transition-colors hover:text-primary dark:hover:text-primary"
                  >
                    <Icon icon="solar:arrow-left-linear" className="h-4 w-4" />
                    <span>All blog articles</span>
                  </Link>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mr-1 text-xs font-semibold text-muted-foreground">
                      Share story:
                    </span>
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Share on WhatsApp"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary dark:hover:bg-primary/20 dark:hover:text-primary"
                    >
                      <Icon icon="tabler:brand-whatsapp-filled" className="h-4 w-4" />
                    </a>
                    <a
                      href={facebookHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Share on Facebook"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary dark:hover:bg-primary/20 dark:hover:text-primary"
                    >
                      <Icon
                        icon="tabler:brand-facebook-filled"
                        className="h-3.5 w-3.5"
                      />
                    </a>
                    <a
                      href={xHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Share on X"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary dark:hover:bg-primary/20 dark:hover:text-primary"
                    >
                      <Icon
                        icon="tabler:brand-x-filled"
                        className="h-3.5 w-3.5"
                      />
                    </a>
                    <a
                      href={linkedinHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Share on LinkedIn"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary dark:hover:bg-primary/20 dark:hover:text-primary"
                    >
                      <Icon
                        icon="tabler:brand-linkedin-filled"
                        className="h-3.5 w-3.5"
                      />
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      aria-label="Copy article link"
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:border-primary hover:bg-lightprimary hover:text-primary dark:hover:bg-primary/20 dark:hover:text-primary"
                    >
                      <Icon
                        icon={
                          copiedLink
                            ? "tabler:copy-check"
                            : "tabler:copy"
                        }
                        className="h-4 w-4"
                      />
                    </button>
                  </div>
                </div>

                {/* =====================================================
                    3. COMMUNITY DISCUSSION / COMMENTS
                ===================================================== */}
                <section
                  id="article-discussion"
                  aria-labelledby="discussion-heading"
                  className="mt-12 scroll-mt-24"
                >
                  <div className="mb-6 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <h2
                        id="discussion-heading"
                        className="text-xl font-extrabold tracking-tight text-heading sm:text-2xl"
                      >
                        Community discussion
                      </h2>
                      <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-lightprimary px-2 text-xs font-bold text-primary tabular-nums dark:bg-primary/20 dark:text-primary">
                        {commentCount}
                      </span>
                    </div>
                  </div>

                  {/* Comment Composer */}
                  <form
                    onSubmit={handleCommentSubmit}
                    noValidate
                    className="rounded-2xl border border-border bg-surface-subtle p-5 sm:p-6 dark:bg-dark"
                  >
                    {!hasSavedProfileName ? (
                      <div className="mb-4">
                        <label
                          htmlFor="hiilbox-comment-name"
                          className="mb-1.5 block text-xs font-semibold text-heading"
                        >
                          Your name (optional)
                        </label>
                        <input
                          id="hiilbox-comment-name"
                          type="text"
                          value={commentName}
                          onChange={(e) => setCommentName(e.target.value)}
                          placeholder="e.g. Amina Hassan"
                          className="h-10 w-full max-w-sm rounded-xl border border-border bg-card px-3.5 text-base text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 sm:text-sm"
                        />
                      </div>
                    ) : (
                      <p className="mb-3 text-xs font-medium text-muted-foreground">
                        Commenting as{" "}
                        <strong className="font-bold text-heading">
                          {commentName}
                        </strong>
                      </p>
                    )}

                    <div>
                      <label
                        htmlFor="hiilbox-comment-body"
                        className="mb-1.5 block text-xs font-semibold text-heading"
                      >
                        Leave a comment
                      </label>
                      <Textarea
                        id="hiilbox-comment-body"
                        rows={4}
                        value={replyTxt}
                        onChange={(e) => {
                          setReplyTxt(e.target.value);
                          if (commentError) setCommentError("");
                          if (commentSuccess) setCommentSuccess(false);
                        }}
                        placeholder="Share a reflection, question, or word of encouragement…"
                        className="w-full rounded-xl border-border bg-card text-base text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-primary/20 sm:text-sm"
                      />
                    </div>

                    {commentError ? (
                      <p
                        role="alert"
                        className="mt-2.5 text-xs font-semibold text-error"
                      >
                        {commentError}
                      </p>
                    ) : null}

                    {commentSuccess ? (
                      <p
                        role="status"
                        className="mt-2.5 text-xs font-semibold text-primary dark:text-primary"
                      >
                        Your comment has been added to the discussion.
                      </p>
                    ) : null}

                    <div className="mt-4 flex justify-end">
                      <Button
                        type="submit"
                        className="rounded-full bg-primary px-6 font-bold text-white transition-colors hover:bg-primary-hover"
                      >
                        Post comment
                      </Button>
                    </div>
                  </form>

                  {/* Comments List */}
                  {commentsList.length > 0 ? (
                    <div className="mt-6 space-y-4">
                      {commentsList.map(
                        (comment: BlogType | any, idx: number) => (
                          <ArticleCommentCard
                            key={String(comment?.id ?? `comment-${idx}`)}
                            comment={comment}
                          />
                        )
                      )}
                    </div>
                  ) : (
                    <p className="mt-6 text-sm text-muted-foreground">
                      No comments yet. Start the conversation above.
                    </p>
                  )}
                </section>
              </div>
            </div>

            {/* Right 4 Columns: Quiet Sticky Companion Rail */}
            <aside
              aria-label="Article navigation and verified fundraising"
              className="lg:col-span-4"
            >
              <div className="sticky top-28 space-y-6">
                {/* Dynamic Table of Contents (Only rendered when 2+ H2/H3 headings exist) */}
                {headings.length >= 2 ? (
                  <div className="hidden rounded-2xl border border-border bg-card p-5 shadow-[0_2px_10px_var(--color-shadow-light)] lg:block">
                    <h2 className="text-sm font-extrabold text-heading">
                      In this article
                    </h2>
                    <nav aria-label="Table of contents" className="mt-3.5">
                      <ul className="space-y-2.5 border-l border-border pl-3.5 text-sm">
                        {headings.map((h) => (
                          <li
                            key={h.id}
                            className={h.level === 3 ? "pl-3" : ""}
                          >
                            <a
                              href={`#${h.id}`}
                              className="block leading-snug text-muted-foreground transition-colors hover:text-primary dark:hover:text-primary"
                            >
                              {h.text}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </nav>
                  </div>
                ) : null}

                {/* Verified Causes Action Box */}
                <div className="rounded-2xl border border-border bg-surface-subtle p-6 dark:bg-dark">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-lightprimary text-primary dark:bg-primary/20 dark:text-primary">
                    <Icon
                      icon="solar:shield-check-bold"
                      className="h-5 w-5"
                    />
                  </div>
                  <h2 className="mt-4 text-lg font-extrabold leading-snug text-heading">
                    Support or launch a verified campaign
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    Every Hiilbox organizer completes identity verification
                    before creating campaigns and receiving donations withdrawals.
                  </p>

                  <div className="mt-5 flex flex-col gap-2.5">
                    <StartCampaignButton
                      label="Start a campaign"
                      leadingIcon={null}
                      trailingIcon={null}
                      className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
                    />
                    <Link
                      href="/campaigns"
                      className="inline-flex min-h-[42px] w-full items-center justify-center rounded-full border border-border bg-card px-5 py-2.5 text-sm font-semibold text-heading transition-colors hover:border-primary hover:text-primary dark:hover:text-primary"
                    >
                      Explore verified campaigns
                    </Link>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </article>

      {/* =====================================================
          4. RELATED / MORE STORIES RECIRCULATION BAND
      ===================================================== */}
      {relatedPosts.length > 0 ? (
        <section
          aria-labelledby="more-stories-heading"
          className="border-t border-border bg-surface-subtle py-14 sm:py-16 dark:bg-dark"
        >
          <div className="container-1218 mx-auto px-4 sm:px-6">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2
                  id="more-stories-heading"
                  className="text-2xl font-extrabold tracking-tight text-heading"
                >
                  More stories from Hiilbox
                </h2>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  Continue reading practical fundraising guides and community
                  updates.
                </p>
              </div>

              <Link
                href="/blog"
                className="inline-flex items-center gap-1.5 text-sm font-bold text-primary transition-colors hover:underline dark:text-primary"
              >
                <span>View all articles</span>
                <Icon
                  icon="solar:alt-arrow-right-linear"
                  className="h-4 w-4"
                />
              </Link>
            </div>

            <div className="grid grid-cols-12 gap-6">
              {relatedPosts.map((related, idx) => (
                <BlogPageCard
                  key={String(related.id ?? `related-${idx}`)}
                  post={related}
                  index={idx}
                />
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}