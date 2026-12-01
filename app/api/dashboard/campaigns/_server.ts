import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";

const configuredApiBase = (process.env.NEXT_PUBLIC_WORDPRESS_API_URL || "").replace(/\/$/, "");
const wordpressBase = (process.env.NEXT_PUBLIC_WORDPRESS_URL || "https://cms.hiilbox.com").replace(/\/$/, "");
// Accept either the full GFCM namespace URL or a WordPress/wp-json base URL.
export const apiBase = configuredApiBase
  ? (/\/growfund-currency-manager\/v1$/i.test(configuredApiBase)
      ? configuredApiBase
      : `${configuredApiBase.replace(/\/wp-json$/i, "")}/wp-json/growfund-currency-manager/v1`)
  : `${wordpressBase}/wp-json/growfund-currency-manager/v1`;
const apiKey = process.env.GROWFUND_CLIENT_API_KEY;

export function bearer(req: NextRequest) {
  const value = req.headers.get("authorization") || "";
  return /^Bearer\s+\S+/i.test(value) ? value : null;
}

export async function growfundJson(url: string, init: RequestInit) {
  try {
    const response = await fetch(url, { ...init, cache: "no-store" });
    const data = await response.json().catch(() => ({ success: false, message: "Invalid response from GrowFund." }));
    return { response, data };
  } catch (error) {
    const message = error instanceof Error ? error.message : "GrowFund is temporarily unreachable.";
    return { response: new Response(null, { status: 503 }), data: { success: false, message } };
  }
}

const AUTH_CACHE_TTL_SECONDS = 60; // Cloudflare KV minimum expirationTtl is 60s
const AUTH_CACHE_PREFIX = "auth:v1:";

interface CachedAuthEntry {
  userId: number;
  user: Record<string, unknown>;
  cachedAt: number;
}

async function hashAuthHeader(authorization: string): Promise<string> {
  const bytes = new TextEncoder().encode(authorization.trim());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function getAuthKv(): Promise<KVNamespace | null> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return ((env as { HIILBOX_CACHE?: KVNamespace }).HIILBOX_CACHE) ?? null;
  } catch {
    return null;
  }
}

export async function requireUser(req: NextRequest) {
  const authorization = bearer(req);

  if (!authorization) {
    return {
      error: NextResponse.json(
        { success: false, message: "Authentication required." },
        { status: 401 }
      ),
    } as const;
  }

  let cacheKey: string | null = null;
  let kv: KVNamespace | null = null;

  try {
    const tokenHash = await hashAuthHeader(authorization);
    cacheKey = `${AUTH_CACHE_PREFIX}${tokenHash}`;
    kv = await getAuthKv();

    if (kv) {
      const cached = (await kv.get(cacheKey, "json")) as CachedAuthEntry | null;
      if (
        cached &&
        Number.isSafeInteger(cached.userId) &&
        cached.userId > 0 &&
        cached.user &&
        typeof cached.user === "object"
      ) {
        return {
          authorization,
          userId: cached.userId,
          user: cached.user,
        } as const;
      }
    }
  } catch (err) {
    console.warn("AUTH KV CACHE READ FAILED, FALLING BACK TO ORIGIN:", err);
  }

  try {
    const { response, data } = await growfundJson(
      `${apiBase}/auth/me`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: authorization,
        },
      }
    );
    console.log("GROWFUND AUTH DIAGNOSTIC", {
      status: response.status,
      success: (data as { success?: boolean })?.success,
      hasRoles: Array.isArray(
        (data as { roles?: unknown })?.roles
      ),
      roles: (data as { roles?: unknown })?.roles,
      role: (data as { role?: unknown })?.role,
    });

    if (!response.ok) {
      return {
        error: NextResponse.json(
          {
            success: false,
            message:
              response.status === 401 || response.status === 403
                ? "Invalid or expired login session."
                : "Unable to verify login session.",
          },
          {
            status:
              response.status === 401 || response.status === 403
                ? 401
                : 503,
          }
        ),
      } as const;
    }

    const userId = Number((data as { user_id?: number | string })?.user_id ?? 0);

    if (
      (data as { success?: boolean })?.success !== true ||
      !Number.isSafeInteger(userId) ||
      userId <= 0
    ) {
      return {
        error: NextResponse.json(
          {
            success: false,
            message: "Invalid user verification response.",
          },
          { status: 401 }
        ),
      } as const;
    }

    if (kv && cacheKey) {
      try {
        const entry: CachedAuthEntry = {
          userId,
          user: data as Record<string, unknown>,
          cachedAt: Date.now(),
        };
        await kv.put(cacheKey, JSON.stringify(entry), {
          expirationTtl: AUTH_CACHE_TTL_SECONDS,
        });
      } catch (err) {
        console.warn("AUTH KV CACHE WRITE FAILED:", err);
      }
    }

    return {
      authorization,
      userId,
      user: data,
    } as const;
  } catch {
    return {
      error: NextResponse.json(
        {
          success: false,
          message: "Authentication service unavailable.",
        },
        { status: 503 }
      ),
    } as const;
  }
}


export async function getSystemToken(_origin?: string) {
  if (!apiKey) throw new Error("GROWFUND_CLIENT_API_KEY is not configured.");

  // Call GrowFund directly instead of fetching our own /api/auth/system-token route.
  // Same-origin self-fetches can return a Cloudflare HTML error page in Workers,
  // which then surfaces as "System token endpoint returned invalid JSON".
  const response = await fetch(`${apiBase}/auth/system-token`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    cache: "no-store",
  });

  const raw = await response.text();
  let data: any = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    throw new Error(`GrowFund system-token returned non-JSON (HTTP ${response.status}).`);
  }

  if (!response.ok || !data?.system_access_token) {
    throw new Error(data?.message || data?.data?.message || "Unable to obtain GrowFund system token.");
  }

  return data.system_access_token as string;
}

export function combinedHeaders(systemToken: string) {
  if (!apiKey) throw new Error("GROWFUND_CLIENT_API_KEY is not configured.");
  return { Accept: "application/json", Authorization: `Bearer ${systemToken}`, "X-API-Key": apiKey };
}

export function belongsToUser(campaign: any, userId: number) {
  const ids = [
    campaign?.author?.id,
    campaign?.author_id,
    campaign?.fundraiser?.id,
    campaign?.fundraiser_id,
    campaign?.user_id,
    campaign?.created_by,
    campaign?.owner_id,
  ].map(Number).filter(Boolean);
  return ids.includes(userId);
}

export async function getOwnedCampaign(req: NextRequest, id: string | number, userId: number) {
  const systemToken = await getSystemToken(req.nextUrl.origin);
  const { response, data } : {response: Response; data:any} = await growfundJson(`${apiBase}/campaigns/${encodeURIComponent(String(id))}`, {
    method: "GET", headers: combinedHeaders(systemToken),
  });
  if (!response.ok) return { response, data, campaign: null };
  const campaign = data?.data ?? data?.campaign ?? (data?.id ? data : null);
  return { response, data, campaign: belongsToUser(campaign, userId) ? campaign : null };
}

export async function proxyUserPost(req: NextRequest, backendPath: string, campaignId?: string | number) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  if (campaignId !== undefined) {
    const owned = await getOwnedCampaign(req, campaignId, auth.userId);
    if (!owned.response.ok) return NextResponse.json(owned.data, { status: owned.response.status });
    if (!owned.campaign) return NextResponse.json({ success: false, message: "You can only manage campaigns raised by your account." }, { status: 403 });
  }
  const body = await req.text();
  const { response, data } = await growfundJson(`${apiBase}${backendPath}`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: auth.authorization },
    body: body || undefined,
  });
  return NextResponse.json(data, { status: response.status });
}
