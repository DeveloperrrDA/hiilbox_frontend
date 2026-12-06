import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getRecentDonations } from "@/lib/donations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RecentDonationsList = Awaited<ReturnType<typeof getRecentDonations>>;

let cachedDonations: RecentDonationsList = [];
let lastFetch = 0;
let pendingFetch: Promise<RecentDonationsList> | null = null;

const CACHE_MS = 30 * 1000;

function parseDonorName(raw: unknown): string {
  if (!raw) return "Anonymous";
  let donor: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return "Anonymous";
    try {
      donor = JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  if (typeof donor === "string") return donor.trim() || "Anonymous";
  if (!donor || typeof donor !== "object") return "Anonymous";
  const d = donor as Record<string, unknown>;
  const full = [d.first_name, d.last_name]
    .filter((p): p is string => typeof p === "string" && Boolean(p.trim()))
    .join(" ")
    .trim();
  const resolved = full || d.display_name || d.donor_name || d.name;
  return typeof resolved === "string" && resolved.trim()
    ? resolved.trim()
    : "Anonymous";
}

async function fetchRecentDonationsD1First(): Promise<RecentDonationsList> {
  // 1. D1 First
  try {
    const { env } = await getCloudflareContext({ async: true });
    const db = (env as Record<string, any> | undefined)?.growfund_db;
    if (db) {
      const { results } = await db
        .prepare(`
          SELECT id, uid, donor, amount, is_anonymous, created_at
          FROM donations
          WHERE LOWER(TRIM(COALESCE(status, ''))) = 'completed'
            AND (
              COALESCE(TRIM(payment_status), '') = ''
              OR LOWER(TRIM(payment_status)) = 'paid'
            )
          ORDER BY created_at DESC, id DESC
          LIMIT 50
        `)
        .all();

      if (Array.isArray(results) && results.length > 0) {
        return results.map((row: any, index: number) => {
          const isAnon =
            Number(row?.is_anonymous) === 1 ||
            row?.is_anonymous === true ||
            String(row?.is_anonymous ?? "").trim().toLowerCase() === "true";

          return {
            id: row?.id ?? row?.uid ?? index,
            donor_name: isAnon ? "Anonymous" : parseDonorName(row?.donor),
            is_anonymous: isAnon,
            amount: Number(row?.amount ?? 0),
            currency: "USD",
            created_at: row?.created_at ?? null,
          };
        });
      }
    }
  } catch (err) {
    console.warn("D1 recent donations failed, falling back to WP:", err);
  }

  // 2. Existing WordPress API Fallback (system token via @/lib/donations)
  return getRecentDonations();
}

export async function GET() {
  const now = Date.now();

  if (cachedDonations.length > 0 && now - lastFetch < CACHE_MS) {
    return NextResponse.json(
      { donations: cachedDonations },
      { headers: { "Cache-Control": "public, max-age=0, s-maxage=30" } }
    );
  }

  if (!pendingFetch) {
    pendingFetch = fetchRecentDonationsD1First();
  }

  try {
    const donations = await pendingFetch;
    cachedDonations = donations;
    lastFetch = Date.now();

    return NextResponse.json(
      { donations },
      { headers: { "Cache-Control": "public, max-age=0, s-maxage=30" } }
    );
  } catch (error) {
    console.error("Recent donations fetch failed:", error);

    return NextResponse.json(
      { donations: cachedDonations },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } finally {
    pendingFetch = null;
  }
}