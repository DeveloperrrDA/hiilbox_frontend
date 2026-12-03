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

let runtimeEnvApiKey = "";

function getApiKey(): string {
  return (
    process.env.GROWFUND_CLIENT_API_KEY ||
    process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
    runtimeEnvApiKey ||
    ""
  );
}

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
    const data = await response
      .json()
      .catch(() => ({ success: false, message: "Invalid response from GrowFund." }));
    return { response, data };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "GrowFund is temporarily unreachable.";
    return { response: new Response(null, { status: 503 }), data: { success: false, message } };
  }
}

/* -------------------------------------------------------------------------- */
/*                      Auth Session KV Cache Constants                       */
/* -------------------------------------------------------------------------- */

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

/* -------------------------------------------------------------------------- */
/*              Session-Bound Non-Expiring System Token Manager               */
/* -------------------------------------------------------------------------- */

const SYSTEM_TOKEN_CACHE_KEY = "system:token:v2";
const SYSTEM_TOKEN_STALE_KEY = "system:token:stale:v2";
const SYSTEM_TOKEN_DEFAULT_TTL_SECONDS = 900; // 15m primary KV TTL (renewed every 4m while active)
const SYSTEM_TOKEN_STALE_TTL_SECONDS = 86_400; // 24h emergency fallback on WP 503/timeouts
const SYSTEM_TOKEN_SOFT_REFRESH_MS = 240_000; // Refresh in background once >= 4 minutes old
const SYSTEM_TOKEN_EXPIRY_BUFFER_MS = 300_000; // Refresh 5 minutes before JWT exp / expires_in
const SYSTEM_TOKEN_FG_TIMEOUT_MS = 12_000; // 12s cold timeout so slow WP handshakes don't cut off at 4s
const SYSTEM_TOKEN_BG_TIMEOUT_MS = 15_000; // 15s background refresh timeout
const SYSTEM_TOKEN_KEEPALIVE_THROTTLE_MS = 45_000; // Throttle KV keep-alive checks per isolate

interface CachedSystemTokenEntry {
  token: string;
  cachedAt: number;
  expiresAt: number | null;
}

let memorySystemToken: CachedSystemTokenEntry | null = null;
let lastSystemTokenKeepAliveAt = 0;
let inflightSystemTokenRefresh: Promise<CachedSystemTokenEntry> | null = null;

function decodeBase64Url(input: string): string {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  if (typeof atob === "function") {
    return atob(padded);
  }
  return Buffer.from(padded, "base64").toString("utf8");
}

function parseJwtExpMs(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const decoded = JSON.parse(decodeBase64Url(parts[1]));
    const exp = Number(decoded?.exp);
    return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null;
  } catch {
    return null;
  }
}

function isSystemTokenExpired(entry: CachedSystemTokenEntry | null | undefined): boolean {
  if (!entry?.token) return true;
  if (entry.expiresAt && Date.now() >= entry.expiresAt - 15_000) {
    return true;
  }
  return false;
}

function shouldSoftRefreshSystemToken(entry: CachedSystemTokenEntry): boolean {
  const now = Date.now();
  const ageMs = now - Number(entry.cachedAt || 0);
  if (ageMs >= SYSTEM_TOKEN_SOFT_REFRESH_MS) {
    return true;
  }
  if (entry.expiresAt) {
    const remainingMs = entry.expiresAt - now;
    const totalLifetimeMs = entry.expiresAt - Number(entry.cachedAt || now);
    // Refresh when <= 5m left, or at half-life for short-lived tokens
    if (
      remainingMs <= SYSTEM_TOKEN_EXPIRY_BUFFER_MS ||
      (totalLifetimeMs > 0 && remainingMs <= totalLifetimeMs * 0.5)
    ) {
      return true;
    }
  }
  return false;
}

async function writeSystemTokenEntries(
  kv: KVNamespace | null,
  entry: CachedSystemTokenEntry
) {
  memorySystemToken = entry;
  if (!kv) return;

  const now = Date.now();
  const primaryTtlSeconds = entry.expiresAt
    ? Math.max(60, Math.floor((entry.expiresAt - now - 15_000) / 1000))
    : SYSTEM_TOKEN_DEFAULT_TTL_SECONDS;

  const staleTtlSeconds = entry.expiresAt
    ? Math.max(60, Math.floor((entry.expiresAt - now) / 1000))
    : SYSTEM_TOKEN_STALE_TTL_SECONDS;

  const serialized = JSON.stringify(entry);
  await Promise.all([
    kv
      .put(SYSTEM_TOKEN_CACHE_KEY, serialized, { expirationTtl: primaryTtlSeconds })
      .catch(() => undefined),
    kv
      .put(SYSTEM_TOKEN_STALE_KEY, serialized, { expirationTtl: staleTtlSeconds })
      .catch(() => undefined),
  ]);
}

async function clearSystemTokenEntries(kv: KVNamespace | null) {
  memorySystemToken = null;
  if (!kv) return;
  await Promise.all([
    kv.delete(SYSTEM_TOKEN_CACHE_KEY).catch(() => undefined),
    kv.delete(SYSTEM_TOKEN_STALE_KEY).catch(() => undefined),
  ]);
}

async function fetchOriginSystemToken(timeoutMs: number): Promise<CachedSystemTokenEntry> {
  const resolvedKey = getApiKey();
  if (!resolvedKey) {
    throw new Error("GROWFUND_CLIENT_API_KEY is not configured.");
  }

  const t0 = Date.now();
  const response = await Promise.race([
    fetch(`${apiBase}/auth/system-token`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-API-Key": resolvedKey,
      },
      cache: "no-store",
    }),
    new Promise<Response>((_, reject) =>
      setTimeout(
        () => reject(new Error(`GrowFund system-token timed out after ${timeoutMs}ms`)),
        timeoutMs
      )
    ),
  ]);

  const raw = await response.text();
  let data: any = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    throw new Error(`GrowFund system-token returned non-JSON (HTTP ${response.status}).`);
  }

  const token = String(
    data?.system_access_token ?? data?.data?.system_access_token ?? ""
  ).trim();

  if (!response.ok || !token) {
    throw new Error(
      data?.message || data?.data?.message || "Unable to obtain GrowFund system token."
    );
  }

  const now = Date.now();
  const expiresInSec = Number(data?.expires_in ?? data?.data?.expires_in ?? 0);
  const jwtExpMs = parseJwtExpMs(token);
  const expiresAt =
    Number.isFinite(expiresInSec) && expiresInSec > 0
      ? now + expiresInSec * 1000
      : jwtExpMs;

  console.log("[_server][systemToken] refreshed from origin", {
    ms: now - t0,
    hasExpiresAt: Boolean(expiresAt),
  });

  return {
    token,
    cachedAt: now,
    expiresAt,
  };
}

/**
 * Shared single-flight refresh used by both foreground `getSystemToken()` and
 * background session keep-alives so concurrent callers never duplicate POSTs.
 */
function refreshSystemTokenSingleFlight(
  kv: KVNamespace | null,
  timeoutMs: number
): Promise<CachedSystemTokenEntry> {
  if (!inflightSystemTokenRefresh) {
    inflightSystemTokenRefresh = (async () => {
      try {
        const targetKv = kv ?? (await getAuthKv());
        const fresh = await fetchOriginSystemToken(timeoutMs);
        await writeSystemTokenEntries(targetKv, fresh);
        return fresh;
      } finally {
        inflightSystemTokenRefresh = null;
      }
    })();
  }
  return inflightSystemTokenRefresh;
}

function scheduleBackgroundSystemTokenRefresh(kv: KVNamespace | null) {
  if (!getApiKey() || inflightSystemTokenRefresh) return;
  const task = refreshSystemTokenSingleFlight(kv, SYSTEM_TOKEN_BG_TIMEOUT_MS)
    .then(() => undefined)
    .catch((err) => {
      console.warn("[_server][systemToken] background refresh failed:", err);
    });
  void runInBackground(task);
}

/**
 * Zero-latency keep-alive triggered on login and every authenticated `requireUser` call.
 * Ensures `system:token:v2` stays fresh in KV for as long as the user session is active.
 */
function ensureSystemTokenFreshInBackground(kv: KVNamespace | null) {
  if (
    memorySystemToken &&
    !isSystemTokenExpired(memorySystemToken) &&
    !shouldSoftRefreshSystemToken(memorySystemToken)
  ) {
    return;
  }

  const now = Date.now();
  if (now - lastSystemTokenKeepAliveAt < SYSTEM_TOKEN_KEEPALIVE_THROTTLE_MS) {
    return;
  }
  lastSystemTokenKeepAliveAt = now;

  const task = (async () => {
    try {
      const targetKv = kv ?? (await getAuthKv());
      if (!getApiKey()) return;

      if (targetKv) {
        const stored = (await Promise.race([
          targetKv.get(SYSTEM_TOKEN_CACHE_KEY, "json"),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), KV_GET_TIMEOUT_MS)),
        ])) as CachedSystemTokenEntry | null;

        if (stored?.token && !isSystemTokenExpired(stored)) {
          memorySystemToken = stored;
          if (!shouldSoftRefreshSystemToken(stored)) {
            return;
          }
        }
      }

      await refreshSystemTokenSingleFlight(targetKv, SYSTEM_TOKEN_BG_TIMEOUT_MS);
    } catch (err) {
      console.warn("[_server][systemToken] keep-alive failed:", err);
    }
  })();

  void runInBackground(task);
}

export async function getSystemToken(
  _origin?: string,
  options?: { forceRefresh?: boolean; kvOverride?: KVNamespace | null }
): Promise<string> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const kv = options?.kvOverride !== undefined ? options.kvOverride : await getAuthKv();

  if (!getApiKey()) {
    throw new Error("GROWFUND_CLIENT_API_KEY is not configured.");
  }

  if (forceRefresh) {
    await clearSystemTokenEntries(kv);
    const fresh = await refreshSystemTokenSingleFlight(kv, SYSTEM_TOKEN_FG_TIMEOUT_MS);
    return fresh.token;
  }

  // 1. 0ms isolate memory hit
  if (memorySystemToken && !isSystemTokenExpired(memorySystemToken)) {
    if (shouldSoftRefreshSystemToken(memorySystemToken)) {
      scheduleBackgroundSystemTokenRefresh(kv);
    }
    return memorySystemToken.token;
  }

  // 2. Fast Cloudflare KV hit
  if (kv) {
    try {
      const cached = (await Promise.race([
        kv.get(SYSTEM_TOKEN_CACHE_KEY, "json"),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), KV_GET_TIMEOUT_MS)),
      ])) as CachedSystemTokenEntry | null;

      if (cached?.token && !isSystemTokenExpired(cached)) {
        memorySystemToken = cached;
        if (shouldSoftRefreshSystemToken(cached)) {
          scheduleBackgroundSystemTokenRefresh(kv);
        }
        return cached.token;
      }
    } catch {
      // Proceed to origin refresh
    }
  }

  // 3. Coalesced single-flight fetch from WordPress with stale fallback on 503/timeout
  try {
    const fresh = await refreshSystemTokenSingleFlight(kv, SYSTEM_TOKEN_FG_TIMEOUT_MS);
    return fresh.token;
  } catch (err) {
    if (kv) {
      const stale = (await Promise.race([
        kv.get(SYSTEM_TOKEN_STALE_KEY, "json"),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), KV_GET_TIMEOUT_MS)),
      ]).catch(() => null)) as CachedSystemTokenEntry | null;

      if (stale?.token && !isSystemTokenExpired(stale)) {
        memorySystemToken = stale;
        scheduleBackgroundSystemTokenRefresh(kv);
        console.log("[_server][systemToken] STALE FALLBACK HIT");
        return stale.token;
      }
    }
    throw err;
  }
}

/* -------------------------------------------------------------------------- */
/*                          Auth Session Functions                            */
/* -------------------------------------------------------------------------- */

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

async function authCacheKeysFor(
  authorization: string
): Promise<{ cacheKey: string; staleKey: string }> {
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
    const envObj =
      ctx && typeof ctx === "object" && "env" in ctx
        ? (ctx.env as {
            HIILBOX_CACHE?: KVNamespace;
            GROWFUND_CLIENT_API_KEY?: string;
          })
        : null;

    if (envObj?.GROWFUND_CLIENT_API_KEY && !runtimeEnvApiKey) {
      runtimeEnvApiKey = String(envObj.GROWFUND_CLIENT_API_KEY);
    }

    const kv = envObj?.HIILBOX_CACHE ?? null;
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

function extractVerifiedUser(
  data: unknown
): { userId: number; user: Record<string, unknown> } | null {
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
  if (!kv) {
    ensureSystemTokenFreshInBackground(null);
    return false;
  }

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

    // Pre-warm system token in KV immediately when a session is cached
    ensureSystemTokenFreshInBackground(kv);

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

        // Keep system token warm in KV while user session is active
        ensureSystemTokenFreshInBackground(kv);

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
        ensureSystemTokenFreshInBackground(kv);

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

  // Keep system token warm in KV while user session is active
  ensureSystemTokenFreshInBackground(kv);

  return {
    authorization,
    userId: verified.userId,
    user: verified.user,
  } as const;
}

export function combinedHeaders(systemToken: string) {
  const resolvedKey = getApiKey();
  if (!resolvedKey) throw new Error("GROWFUND_CLIENT_API_KEY is not configured.");
  return {
    Accept: "application/json",
    Authorization: `Bearer ${systemToken}`,
    "X-API-Key": resolvedKey,
  };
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
  ]
    .map(Number)
    .filter(Boolean);
  return ids.includes(userId);
}

export async function getOwnedCampaign(
  req: NextRequest,
  id: string | number,
  userId: number
) {
  let systemToken = await getSystemToken(req.nextUrl.origin);
  let { response, data }: { response: Response; data: any } = await growfundJson(
    `${apiBase}/campaigns/${encodeURIComponent(String(id))}`,
    {
      method: "GET",
      headers: combinedHeaders(systemToken),
    }
  );

  // If WordPress invalidated the cached system token early, force-refresh once and retry
  if (response.status === 401 || response.status === 403) {
    systemToken = await getSystemToken(req.nextUrl.origin, { forceRefresh: true });
    ({ response, data } = await growfundJson(
      `${apiBase}/campaigns/${encodeURIComponent(String(id))}`,
      {
        method: "GET",
        headers: combinedHeaders(systemToken),
      }
    ));
  }

  if (!response.ok) return { response, data, campaign: null };
  const campaign = data?.data ?? data?.campaign ?? (data?.id ? data : null);
  return { response, data, campaign: belongsToUser(campaign, userId) ? campaign : null };
}

export async function proxyUserPost(
  req: NextRequest,
  backendPath: string,
  campaignId?: string | number
) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  if (campaignId !== undefined) {
    const owned = await getOwnedCampaign(req, campaignId, auth.userId);
    if (!owned.response.ok) {
      return NextResponse.json(owned.data, { status: owned.response.status });
    }
    if (!owned.campaign) {
      return NextResponse.json(
        { success: false, message: "You can only manage campaigns raised by your account." },
        { status: 403 }
      );
    }
  }
  const body = await req.text();
  const { response, data } = await growfundJson(`${apiBase}${backendPath}`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: auth.authorization,
    },
    body: body || undefined,
  });
  return NextResponse.json(data, { status: response.status });
}