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

const KV_GET_TIMEOUT_MS = 350;
const AUTH_ME_TIMEOUT_MS = 4_000;

export function bearer(req: NextRequest) {
  const value = req.headers.get("authorization") || "";
  return /^Bearer\s+\S+/i.test(value) ? value.trim() : null;
}

export async function growfundJson(url: string, init: RequestInit, timeoutMs = 0) {
  try {
    const fetchPromise = fetch(url, { ...init, cache: "no-store" });
    const response =
      timeoutMs > 0
        ? await Promise.race([
            fetchPromise,
            new Promise<Response>((_, reject) =>
              setTimeout(() => reject(new Error(`Upstream timeout after ${timeoutMs}ms`)), timeoutMs)
            ),
          ])
        : await fetchPromise;
    const data = await response.json().catch(() => ({ success: false, message: "Invalid response from GrowFund." }));
    return { response, data };
  } catch (error) {
    const message = error instanceof Error ? error.message : "GrowFund is temporarily unreachable.";
    return { response: new Response(null, { status: 503 }), data: { success: false, message } };
  }
}

const AUTH_CACHE_TTL_SECONDS = 900; // 15 minutes (Cloudflare KV minimum expirationTtl is 60s)
const AUTH_SOFT_REFRESH_MS = 300_000; // Refresh in background once entry is >= 5 minutes old
const AUTH_STALE_TTL_SECONDS = 14_400; // 4 hours fallback window on upstream 503 timeouts
const AUTH_CACHE_PREFIX = "auth:v1:";
const AUTH_STALE_PREFIX = "auth:stale:v1:";

interface CachedAuthEntry {
  userId: number;
  user: Record<string, unknown>;
  cachedAt: number;
}

type VerifyAuthResult =
  | { ok: true; userId: number; user: Record<string, unknown> }
  | { ok: false; status: 401 | 503; message: string };

const inflightRefreshes = new Map<string, Promise<void>>();
const inflightVerifications = new Map<string, Promise<VerifyAuthResult>>();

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

async function authCacheKeysFor(authorization: string): Promise<{ cacheKey: string; staleKey: string }> {
  const tokenHash = await hashAuthHeader(authorization);
  return {
    cacheKey: `${AUTH_CACHE_PREFIX}${tokenHash}`,
    staleKey: `${AUTH_STALE_PREFIX}${tokenHash}`,
  };
}

function staleKeyFromCacheKey(cacheKey: string): string {
  return cacheKey.startsWith(AUTH_CACHE_PREFIX)
    ? `${AUTH_STALE_PREFIX}${cacheKey.slice(AUTH_CACHE_PREFIX.length)}`
    : `${AUTH_STALE_PREFIX}${cacheKey}`;
}

async function writeAuthCacheEntries(
  kv: KVNamespace,
  cacheKey: string,
  entry: CachedAuthEntry
) {
  const staleKey = staleKeyFromCacheKey(cacheKey);
  const serialized = JSON.stringify(entry);
  await Promise.all([
    kv.put(cacheKey, serialized, { expirationTtl: AUTH_CACHE_TTL_SECONDS }),
    kv.put(staleKey, serialized, { expirationTtl: AUTH_STALE_TTL_SECONDS }),
  ]);
}

async function clearAuthCacheEntries(kv: KVNamespace, cacheKey: string) {
  const staleKey = staleKeyFromCacheKey(cacheKey);
  inflightRefreshes.delete(cacheKey);
  await Promise.all([
    kv.delete(cacheKey).catch(() => undefined),
    kv.delete(staleKey).catch(() => undefined),
  ]);
}

async function getAuthKv(): Promise<KVNamespace | null> {
  const t0 = Date.now();
  try {
    const ctxPromise = Promise.resolve().then(() =>
      getCloudflareContext({ async: true })
    );
    const timeoutPromise = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), 1500)
    );
    const ctx = await Promise.race([ctxPromise, timeoutPromise]);
    const kv =
      ctx && typeof ctx === "object" && "env" in ctx
        ? ((ctx.env as { HIILBOX_CACHE?: KVNamespace }).HIILBOX_CACHE) ?? null
        : null;
    console.log("[_server][KV] getAuthKv done", {
      hasKv: Boolean(kv),
      ms: Date.now() - t0,
    });
    return kv;
  } catch (err) {
    console.warn("[_server][KV] getAuthKv error", {
      ms: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
    });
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
  const nestedData =
    record.data && typeof record.data === "object"
      ? (record.data as Record<string, unknown>)
      : null;
  const nestedUser =
    record.user && typeof record.user === "object"
      ? (record.user as Record<string, unknown>)
      : null;

  const candidate =
    nestedUser && ("user_id" in nestedUser || "id" in nestedUser)
      ? nestedUser
      : nestedData && ("user_id" in nestedData || "id" in nestedData)
        ? nestedData
        : record;

  const rawId = candidate.user_id ?? candidate.id ?? record.user_id ?? record.id;
  const userId = Number(rawId ?? 0);
  const successFlag =
    record.success === true ||
    nestedData?.success === true ||
    (!("success" in record) && userId > 0);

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
      const { response, data } = await growfundJson(
        `${apiBase}/auth/me`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: authorization,
          },
        },
        AUTH_ME_TIMEOUT_MS
      );
      if (!response.ok) return false;
      verified = extractVerifiedUser(data);
    }

    if (!verified) return false;

    const { cacheKey } = await authCacheKeysFor(authorization);
    const entry: CachedAuthEntry = {
      userId: verified.userId,
      user: verified.user,
      cachedAt: Date.now(),
    };

    await writeAuthCacheEntries(kv, cacheKey, entry);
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
    const { cacheKey } = await authCacheKeysFor(authorization);
    await clearAuthCacheEntries(kv, cacheKey);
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
): Promise<VerifyAuthResult> {
  const t0 = Date.now();
  try {
    const { response, data } = await growfundJson(
      `${apiBase}/auth/me`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: authorization,
        },
      },
      AUTH_ME_TIMEOUT_MS
    );

    if (!response.ok) {
      if (kv && cacheKey && (response.status === 401 || response.status === 403)) {
        await clearAuthCacheEntries(kv, cacheKey);
      }
      console.warn("[_server][verifyAndCacheAuth] failed", {
        status: response.status,
        ms: Date.now() - t0,
        message:
          (data && typeof data === "object" && ("message" in data || "data" in data)
            ? ((data as any).message || (data as any).data?.message)
            : null) || "unknown",
      });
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
      console.warn("[_server][verifyAndCacheAuth] invalid user payload", {
        ms: Date.now() - t0,
      });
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
      await writeAuthCacheEntries(kv, cacheKey, entry).catch(() => undefined);
    }

    return { ok: true, userId: verified.userId, user: verified.user };
  } catch (error) {
    console.warn("[_server][verifyAndCacheAuth] threw", {
      ms: Date.now() - t0,
      error: error instanceof Error ? error.message : String(error),
    });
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
      const { response, data } = await growfundJson(
        `${apiBase}/auth/me`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: authorization,
          },
        },
        AUTH_ME_TIMEOUT_MS
      );

      if (response.status === 401 || response.status === 403) {
        await clearAuthCacheEntries(kv, cacheKey);
        return;
      }

      const verified = extractVerifiedUser(data);
      if (response.ok && verified) {
        const entry: CachedAuthEntry = {
          userId: verified.userId,
          user: verified.user,
          cachedAt: Date.now(),
        };
        await writeAuthCacheEntries(kv, cacheKey, entry);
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

  const authStart = Date.now();
  const routePath = req.nextUrl.pathname;
  console.log("[_server][requireUser] start", { routePath });

  let cacheKey: string | null = null;
  let kv: KVNamespace | null = null;

  try {
    ({ cacheKey } = await authCacheKeysFor(authorization));
    kv = await getAuthKv();

    if (kv) {
      const kvGetStart = Date.now();
      const cached = (await Promise.race([
        kv.get(cacheKey, "json"),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), KV_GET_TIMEOUT_MS)),
      ])) as CachedAuthEntry | null;

      console.log("[_server][KV] kv.get done", {
        routePath,
        hit: Boolean(cached),
        ms: Date.now() - kvGetStart,
      });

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

        console.log("[_server][requireUser] KV HIT", {
          routePath,
          userId: cached.userId,
          ageMs,
          softRefresh: ageMs >= AUTH_SOFT_REFRESH_MS,
          ms: Date.now() - authStart,
        });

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

  console.log("[_server][requireUser] KV MISS -> verifyAndCacheAuth", {
    routePath,
    hasKv: Boolean(kv),
    ms: Date.now() - authStart,
  });

  const inflightKey = cacheKey ?? authorization;
  let verifyPromise = inflightVerifications.get(inflightKey);
  if (!verifyPromise) {
    verifyPromise = verifyAndCacheAuth(authorization, cacheKey, kv).finally(() => {
      inflightVerifications.delete(inflightKey);
    });
    inflightVerifications.set(inflightKey, verifyPromise);
  }

  const verified = await verifyPromise;

  if (!verified.ok) {
    if (verified.status === 503 && kv && cacheKey) {
      const staleKey = staleKeyFromCacheKey(cacheKey);
      const staleReadStart = Date.now();
      const stale = (await Promise.race([
        kv.get(staleKey, "json"),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), KV_GET_TIMEOUT_MS)),
      ])) as CachedAuthEntry | null;

      if (
        stale &&
        Number.isSafeInteger(stale.userId) &&
        stale.userId > 0 &&
        stale.user &&
        typeof stale.user === "object"
      ) {
        scheduleBackgroundAuthRefresh(authorization, cacheKey, kv);
        console.log("[_server][requireUser] STALE 503 FALLBACK HIT", {
          routePath,
          userId: stale.userId,
          staleMs: Date.now() - staleReadStart,
          ms: Date.now() - authStart,
        });

        return {
          authorization,
          userId: stale.userId,
          user: stale.user,
        } as const;
      }
    }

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