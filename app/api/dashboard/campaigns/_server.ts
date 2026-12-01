import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";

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
  return /^Bearer\s+\S+/i.test(value) ? value.trim() : null;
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
const AUTH_SOFT_REFRESH_MS = 45_000; // Refresh in background once entry is >= 45s old
const AUTH_CACHE_PREFIX = "auth:v1:";

interface CachedAuthEntry {
  userId: number;
  user: Record<string, unknown>;
  cachedAt: number;
}

const inflightRefreshes = new Map<string, Promise<void>>();

function normalizeAuthorization(tokenOrBearer: string): string | null {
  const trimmed = String(tokenOrBearer || "").trim();
  if (!trimmed) return null;
  return /^Bearer\s+\S+/i.test(trimmed) ? trimmed : `Bearer ${trimmed}`;
}

async function hashAuthHeader(authorization: string): Promise<string> {
  const bytes = new TextEncoder().encode(authorization.trim());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function authCacheKeyFor(authorization: string): Promise<string> {
  const tokenHash = await hashAuthHeader(authorization);
  return `${AUTH_CACHE_PREFIX}${tokenHash}`;
}

async function getAuthKv(): Promise<KVNamespace | null> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return ((env as { HIILBOX_CACHE?: KVNamespace }).HIILBOX_CACHE) ?? null;
  } catch {
    return null;
  }
}

async function runInBackground(task: Promise<void>) {
  try {
    const cfWorkers = await import("cloudflare:workers");
    if (typeof cfWorkers.waitUntil === "function") {
      cfWorkers.waitUntil(task);
      return;
    }
  } catch {
    // Not in Cloudflare Workers runtime (e.g., local/build evaluation)
  }
  void task;
}

function extractVerifiedUser(data: unknown): { userId: number; user: Record<string, unknown> } | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const nested = record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : null;
  const candidate = nested && ("user_id" in nested || "id" in nested) ? nested : record;

  const rawId = candidate.user_id ?? candidate.id ?? record.user_id ?? record.id;
  const userId = Number(rawId ?? 0);
  const successFlag = record.success === true || nested?.success === true || (!("success" in record) && userId > 0);

  if (!successFlag || !Number.isSafeInteger(userId) || userId <= 0) {
    return null;
  }

  return {
    userId,
    user: candidate,
  };
}

export async function cacheAuthSession(
  tokenOrBearer: string,
  payload?: unknown,
  kvOverride?: KVNamespace | null
): Promise<boolean> {
  const authorization = normalizeAuthorization(tokenOrBearer);
  if (!authorization) return false;

  const kv = kvOverride !== undefined ? kvOverride : await getAuthKv();
  if (!kv) return false;

  try {
    let verified = extractVerifiedUser(payload);

    if (!verified) {
      const { response, data } = await growfundJson(`${apiBase}/auth/me`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: authorization,
        },
      });
      if (!response.ok) return false;
      verified = extractVerifiedUser(data);
    }

    if (!verified) return false;

    const cacheKey = await authCacheKeyFor(authorization);
    const entry: CachedAuthEntry = {
      userId: verified.userId,
      user: verified.user,
      cachedAt: Date.now(),
    };

    await kv.put(cacheKey, JSON.stringify(entry), {
      expirationTtl: AUTH_CACHE_TTL_SECONDS,
    });
    return true;
  } catch (err) {
    console.warn("AUTH KV CACHE SESSION FAILED:", err);
    return false;
  }
}

export async function invalidateAuthSession(
  tokenOrBearer: string,
  kvOverride?: KVNamespace | null
): Promise<boolean> {
  const authorization = normalizeAuthorization(tokenOrBearer);
  if (!authorization) return false;

  const kv = kvOverride !== undefined ? kvOverride : await getAuthKv();
  if (!kv) return false;

  try {
    const cacheKey = await authCacheKeyFor(authorization);
    inflightRefreshes.delete(cacheKey);
    await kv.delete(cacheKey);
    return true;
  } catch (err) {
    console.warn("AUTH KV INVALIDATE SESSION FAILED:", err);
    return false;
  }
}

async function verifyAndCacheAuth(
  authorization: string,
  cacheKey: string | null,
  kv: KVNamespace | null
): Promise<
  | { ok: true; userId: number; user: Record<string, unknown> }
  | { ok: false; status: 401 | 503; message: string }
> {
  try {
    const { response, data } = await growfundJson(`${apiBase}/auth/me`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: authorization,
      },
    });

    if (!response.ok) {
      if (kv && cacheKey && (response.status === 401 || response.status === 403)) {
        await kv.delete(cacheKey).catch(() => undefined);
      }
      return {
        ok: false,
        status: response.status === 401 || response.status === 403 ? 401 : 503,
        message:
          response.status === 401 || response.status === 403
            ? "Invalid or expired login session."
            : "Unable to verify login session.",
      };
    }

    const verified = extractVerifiedUser(data);
    if (!verified) {
      return {
        ok: false,
        status: 401,
        message: "Invalid user verification response.",
      };
    }

    if (kv && cacheKey) {
      const entry: CachedAuthEntry = {
        userId: verified.userId,
        user: verified.user,
        cachedAt: Date.now(),
      };
      await kv.put(cacheKey, JSON.stringify(entry), {
        expirationTtl: AUTH_CACHE_TTL_SECONDS,
      });
    }

    return { ok: true, userId: verified.userId, user: verified.user };
  } catch {
    return {
      ok: false,
      status: 503,
      message: "Authentication service unavailable.",
    };
  }
}

function scheduleBackgroundAuthRefresh(
  authorization: string,
  cacheKey: string,
  kv: KVNamespace
) {
  if (inflightRefreshes.has(cacheKey)) return;

  const task = (async () => {
    try {
      const { response, data } = await growfundJson(`${apiBase}/auth/me`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: authorization,
        },
      });

      if (response.status === 401 || response.status === 403) {
        await kv.delete(cacheKey);
        return;
      }

      const verified = extractVerifiedUser(data);
      if (response.ok && verified) {
        const entry: CachedAuthEntry = {
          userId: verified.userId,
          user: verified.user,
          cachedAt: Date.now(),
        };
        await kv.put(cacheKey, JSON.stringify(entry), {
          expirationTtl: AUTH_CACHE_TTL_SECONDS,
        });
      }
    } catch (err) {
      console.warn("BACKGROUND AUTH REFRESH FAILED:", err);
    } finally {
      inflightRefreshes.delete(cacheKey);
    }
  })();

  inflightRefreshes.set(cacheKey, task);
  void runInBackground(task);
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
    cacheKey = await authCacheKeyFor(authorization);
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
        const ageMs = Date.now() - Number(cached.cachedAt || 0);
        if (ageMs >= AUTH_SOFT_REFRESH_MS) {
          scheduleBackgroundAuthRefresh(authorization, cacheKey, kv);
        }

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

  const verified = await verifyAndCacheAuth(authorization, cacheKey, kv);

  if (!verified.ok) {
    return {
      error: NextResponse.json(
        { success: false, message: verified.message },
        { status: verified.status }
      ),
    } as const;
  }

  return {
    authorization,
    userId: verified.userId,
    user: verified.user,
  } as const;
}

export async function getSystemToken(_origin?: string) {
  if (!apiKey) throw new Error("GROWFUND_CLIENT_API_KEY is not configured.");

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