import React from "react";
import type { Metadata } from "next";
import ThemeShell from "@/components/theme/ThemeShell";
import { BlogProvider } from "@/app/context/BlogContext";
import BlogArticleDetail from "@/app/components/front-pages/blog/BlogArticleDetail";
import MakeADifferenceCTA from "@/app/components/front-pages/MakeADifferenceCTA";

const SITE_URL = "https://hiilbox.com";
const DEFAULT_SHARE_IMAGE =
  "https://hiilbox.com/images/front-pages/Crowdfunding%203d%20box%20-%20Hiilbox.webp";

const MAX_TITLE_LENGTH = 60;
const TITLE_SUFFIX = " - Blog | Hiilbox"; // 17 chars

const MAX_DESCRIPTION_LENGTH = 158;
const DESCRIPTION_SUFFIX = " — Read on the Hiilbox Blog."; // 28 chars

const LOWERCASE_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "from",
  "in",
  "into",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

interface BlogDetailPageProps {
  params?: Promise<{ slug?: string }> | { slug?: string };
}

interface ServerArticleMeta {
  title: string;
  excerpt?: string;
  image?: string;
  publishedTime?: string;
  modifiedTime?: string;
  authorName?: string;
  categoryName?: string;
}

function stripHtmlTags(raw: unknown): string {
  if (!raw) return "";
  return String(raw)
    .replace(/<[^>]*>/g, " ")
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
    .replace(/\s+/g, " ")
    .trim();
}

function truncateAtWordBoundary(text: string, maxChars: number): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxChars) return cleaned;
  if (maxChars <= 1) return cleaned.slice(0, maxChars);

  const budget = maxChars - 1;
  const probe = cleaned.slice(0, budget + 1);
  const lastSpace = probe.lastIndexOf(" ");

  const cut =
    lastSpace >= Math.floor(budget * 0.6)
      ? probe.slice(0, lastSpace)
      : cleaned.slice(0, budget);

  return `${cut.replace(/[\s,.;:\-–—|/!?]+$/, "")}…`;
}

function humanizeSlug(rawSlug: string): string {
  const decoded = decodeURIComponent(rawSlug || "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!decoded) return "Community Story";

  return decoded
    .split(" ")
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (lower === "hiilbox") return "Hiilbox";
      if (
        lower === "kyc" ||
        lower === "usd" ||
        lower === "slsh" ||
        lower === "ngo"
      ) {
        return lower.toUpperCase();
      }
      if (index > 0 && LOWERCASE_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

function buildBlogSeoTitle(rawTitle: string): string {
  const cleanBase = stripHtmlTags(rawTitle) || "Community Story";
  const trimmed = truncateAtWordBoundary(
    cleanBase,
    MAX_TITLE_LENGTH - TITLE_SUFFIX.length
  );
  return `${trimmed}${TITLE_SUFFIX}`;
}

function buildBlogSeoDescription(
  rawTitle: string,
  rawExcerpt?: string
): string {
  const cleanTitle = stripHtmlTags(rawTitle) || "this article";
  const cleanExcerpt = stripHtmlTags(rawExcerpt ?? "");

  if (cleanExcerpt && cleanExcerpt.toLowerCase() !== cleanTitle.toLowerCase()) {
    const trimmedExcerpt = truncateAtWordBoundary(
      cleanExcerpt,
      MAX_DESCRIPTION_LENGTH - DESCRIPTION_SUFFIX.length
    ).replace(/\.$/, "");
    return `${trimmedExcerpt}${DESCRIPTION_SUFFIX}`;
  }

  const prefix = "Read ";
  const tail =
    " on the Hiilbox Blog — fundraising guides and verified community stories.";
  const trimmedTitle = truncateAtWordBoundary(
    cleanTitle,
    MAX_DESCRIPTION_LENGTH - prefix.length - tail.length
  );
  return `${prefix}${trimmedTitle}${tail}`;
}

async function fetchWordPressPostMeta(
  slug: string
): Promise<ServerArticleMeta | null> {
  if (!slug) return null;

  const wpBase = (
    process.env.WORDPRESS_API_URL ||
    process.env.NEXT_PUBLIC_WORDPRESS_API_URL ||
    process.env.WP_API_URL ||
    process.env.NEXT_PUBLIC_WP_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  if (!wpBase) return null;

  const endpoint = wpBase.includes("/wp-json")
    ? `${wpBase.replace(/\/wp-json.*$/, "")}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}&_embed=1`
    : `${wpBase}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}&_embed=1`;

  try {
    const res = await fetch(endpoint, {
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;

    const rows: any = await res.json();
    const post = Array.isArray(rows) ? rows[0] : null;
    if (!post) return null;

    const title = stripHtmlTags(post?.title?.rendered);
    if (!title) return null;

    const excerpt = stripHtmlTags(
      post?.excerpt?.rendered || post?.content?.rendered
    );
    const featuredMedia = post?._embedded?.["wp:featuredmedia"]?.[0];
    const author = post?._embedded?.author?.[0];
    const terms = post?._embedded?.["wp:term"]?.[0];

    return {
      title,
      excerpt: excerpt || undefined,
      image:
        typeof featuredMedia?.source_url === "string"
          ? featuredMedia.source_url
          : undefined,
      publishedTime:
        typeof post?.date_gmt === "string"
          ? `${post.date_gmt}Z`
          : undefined,
      modifiedTime:
        typeof post?.modified_gmt === "string"
          ? `${post.modified_gmt}Z`
          : undefined,
      authorName:
        typeof author?.name === "string" ? author.name : undefined,
      categoryName:
        Array.isArray(terms) && typeof terms[0]?.name === "string"
          ? terms[0].name
          : undefined,
    };
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: BlogDetailPageProps): Promise<Metadata> {
  const resolvedParams = await Promise.resolve(params);
  const rawSlug = String(resolvedParams?.slug ?? "").trim();
  const decodedSlug = decodeURIComponent(rawSlug);

  const wpMeta = await fetchWordPressPostMeta(decodedSlug);
  const plainTitle = wpMeta?.title || humanizeSlug(decodedSlug);

  const seoTitle = buildBlogSeoTitle(plainTitle);
  const seoDescription = buildBlogSeoDescription(plainTitle, wpMeta?.excerpt);
  const canonicalUrl = decodedSlug
    ? `${SITE_URL}/frontend-pages/blog/detail/${encodeURIComponent(decodedSlug)}`
    : `${SITE_URL}/blog`;
  const shareImage = wpMeta?.image || DEFAULT_SHARE_IMAGE;

  return {
    metadataBase: new URL(SITE_URL),

    title: {
      absolute: seoTitle,
    },
    description: seoDescription,

    alternates: {
      canonical: canonicalUrl,
    },

    robots: {
      index: Boolean(decodedSlug),
      follow: true,
      googleBot: {
        index: Boolean(decodedSlug),
        follow: true,
        "max-video-preview": -1,
        "max-image-preview": "large",
        "max-snippet": -1,
      },
    },

    openGraph: {
      title: seoTitle,
      description: seoDescription,
      url: canonicalUrl,
      siteName: "Hiilbox",
      locale: "en_US",
      type: "article",
      ...(wpMeta?.publishedTime
        ? { publishedTime: wpMeta.publishedTime }
        : {}),
      ...(wpMeta?.modifiedTime ? { modifiedTime: wpMeta.modifiedTime } : {}),
      ...(wpMeta?.authorName ? { authors: [wpMeta.authorName] } : {}),
      ...(wpMeta?.categoryName ? { section: wpMeta.categoryName } : {}),
      images: [
        {
          url: shareImage,
          width: 1200,
          height: 630,
          alt: `${plainTitle} — Hiilbox Blog`,
        },
      ],
    },

    twitter: {
      card: "summary_large_image",
      title: seoTitle,
      description: seoDescription,
      images: [shareImage],
    },
  };
}

export default async function BlogDetailPage({ params }: BlogDetailPageProps) {
  const resolvedParams = await Promise.resolve(params);
  const slug = decodeURIComponent(String(resolvedParams?.slug ?? "").trim());

  return (
    <ThemeShell>
      <main className="min-h-screen w-full max-w-full overflow-x-clip px-4 py-14 sm:px-6 sm:py-20 bg-background text-foreground transition-colors duration-200">
        <BlogProvider>
          <BlogArticleDetail slug={slug} />
        </BlogProvider>

        <div className="border-t border-border bg-background">
          <MakeADifferenceCTA />
        </div>
      </main>
    </ThemeShell>
  );
}