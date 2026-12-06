import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";

const configuredApiBase = (process.env.NEXT_PUBLIC_WORDPRESS_API_URL || "").replace(/\/$/, "");
const wordpressBase = (
  process.env.NEXT_PUBLIC_WORDPRESS_URL || "https://cms.hiilbox.com"
).replace(/\/$/, "");

// Accept either the full GFCM namespace URL or a WordPress/wp-json base URL.
export const apiBase = configuredApiBase
  ? /\/growfund-currency-manager\/v1$/i.test(configuredApiBase)
    ? configuredApiBase
    : `${configuredApiBase.replace(/\/wp-json$/i, "")}/wp-json/growfund-currency-manager/v1`
  : `${wordpressBase}/wp-json/growfund-currency-manager/v1`;

const KV_CONTEXT_TIMEOUT_MS = 600;
const KV_FAILURE_BACKOFF_MS = 15_000;
const KV_GET_TIMEOUT_MS = 350;
const AUTH_ME_TIMEOUT_MS = 12_000; // 12s cold timeout so fundraiser /auth/me doesn't cut off at 4s

/* -------------------------------------------------------------------------- */
/*                      Auth Session & System Token Types                     */
/* -------------------------------------------------------------------------- */

const AUTH_CACHE_TTL_SECONDS = 900; // 15 minutes
const AUTH_CACHE_TTL_MS = AUTH_CACHE_TTL_SECONDS * 1000;
const AUTH_SOFT_REFRESH_MS = 300_000; // Refresh in background once >= 5 minutes old
const AUTH_STALE_TTL_SECONDS = 14_400; // 4 hours fallback window on upstream 503 timeouts
const AUTH_STALE_TTL_MS = AUTH_STALE_TTL_SECONDS * 1000;
const AUTH_CACHE_PREFIX = "auth:v1:";
const AUTH_STALE_PREFIX = "auth:stale:v1:";
const MAX_MEMORY_AUTH_ENTRIES = 500;

interface CachedAuthEntry {
  userId: number;
  user: Record<string, unknown>;
  cachedAt: number;
}

type VerifyAuthResult =
  | { ok: true; userId: number; user: Record<string, unknown> }
  | { ok: false; status: 401 | 503; message: string };

interface CachedSystemTokenEntry {
  token: string;
  cachedAt: number;
  expiresAt: number | null;
}

interface SharedServerState {
  runtimeEnvApiKey: string;
  kvBackoffUntil: number;
  authCache: Map<string, CachedAuthEntry>;
  staleAuthCache: Map<string, CachedAuthEntry>;
  inflightRefreshes: Map<string, Promise<void>>;
  inflightVerifications: Map<string, Promise<VerifyAuthResult>>;
  memorySystemToken: CachedSystemTokenEntry | null;
  lastSystemTokenKeepAliveAt: number;
  inflightSystemTokenRefresh: Promise<CachedSystemTokenEntry> | null;
}

function getSharedState(): SharedServerState {
  const g = globalThis as unknown as {
    __hiilboxServerState?: SharedServerState;
  };
  if (!g.__hiilboxServerState) {
    g.__hiilboxServerState = {
      runtimeEnvApiKey: "",
      kvBackoffUntil: 0,
      authCache: new Map<string, CachedAuthEntry>(),
      staleAuthCache: new Map<string, CachedAuthEntry>(),
      inflightRefreshes: new Map<string, Promise<void>>(),
      inflightVerifications: new Map<string, Promise<VerifyAuthResult>>(),
      memorySystemToken: null,
      lastSystemTokenKeepAliveAt: 0,
      inflightSystemTokenRefresh: null,
    };
  }
  return g.__hiilboxServerState;
}

function getApiKey(): string {
  const state = getSharedState();
  return (
    process.env.GROWFUND_CLIENT_API_KEY ||
    process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
    state.runtimeEnvApiKey ||
    ""
  );
}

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
              setTimeout(
                () => reject(new Error(`Upstream timeout after ${timeoutMs}ms`)),
                timeoutMs
              )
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
/*              Session-Bound Non-Expiring System Token Manager               */
/* -------------------------------------------------------------------------- */

const SYSTEM_TOKEN_CACHE_KEY = "system:token:v2";
const SYSTEM_TOKEN_STALE_KEY = "system:token:stale:v2";
const SYSTEM_TOKEN_DEFAULT_TTL_SECONDS = 900;
const SYSTEM_TOKEN_STALE_TTL_SECONDS = 86_400;
const SYSTEM_TOKEN_SOFT_REFRESH_MS = 240_000;
const SYSTEM_TOKEN_EXPIRY_BUFFER_MS = 300_000;
const SYSTEM_TOKEN_FG_TIMEOUT_MS = 12_000;
const SYSTEM_TOKEN_BG_TIMEOUT_MS = 15_000;
const SYSTEM_TOKEN_KEEPALIVE_THROTTLE_MS = 45_000;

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
  const state = getSharedState();
  state.memorySystemToken = entry;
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
  const state = getSharedState();
  state.memorySystemToken = null;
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

function refreshSystemTokenSingleFlight(
  kv: KVNamespace | null,
  timeoutMs: number
): Promise<CachedSystemTokenEntry> {
  const state = getSharedState();
  if (!state.inflightSystemTokenRefresh) {
    state.inflightSystemTokenRefresh = (async () => {
      try {
        const targetKv = kv ?? (await getAuthKv());
        const fresh = await fetchOriginSystemToken(timeoutMs);
        await writeSystemTokenEntries(targetKv, fresh);
        return fresh;
      } finally {
        state.inflightSystemTokenRefresh = null;
      }
    })();
  }
  return state.inflightSystemTokenRefresh;
}

function scheduleBackgroundSystemTokenRefresh(kv: KVNamespace | null) {
  const state = getSharedState();
  if (!getApiKey() || state.inflightSystemTokenRefresh) return;
  const task = refreshSystemTokenSingleFlight(kv, SYSTEM_TOKEN_BG_TIMEOUT_MS)
    .then(() => undefined)
    .catch((err) => {
      console.warn("[_server][systemToken] background refresh failed:", err);
    });
  void runInBackground(task);
}

function isLikelyAdminUser(user: Record<string, unknown> | null | undefined): boolean {
  if (!user || typeof user !== "object") return false;
  const raw = user.roles ?? user.role ?? user.user_roles ?? [];
  const roles = (Array.isArray(raw) ? raw : [raw]).map((r) =>
    String(r ?? "").toLowerCase()
  );
  return roles.some((r) => ["administrator", "admin", "shop_manager"].includes(r));
}

function ensureSystemTokenFreshInBackground(
  kv: KVNamespace | null,
  user?: Record<string, unknown> | null
) {
  // Only pre-warm system token proactively for admin sessions so fundraiser logins don't compete for WP workers
  if (user && !isLikelyAdminUser(user)) {
    return;
  }

  const state = getSharedState();
  if (
    state.memorySystemToken &&
    !isSystemTokenExpired(state.memorySystemToken) &&
    !shouldSoftRefreshSystemToken(state.memorySystemToken)
  ) {
    return;
  }

  const now = Date.now();
  if (now - state.lastSystemTokenKeepAliveAt < SYSTEM_TOKEN_KEEPALIVE_THROTTLE_MS) {
    return;
  }
  state.lastSystemTokenKeepAliveAt = now;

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
          state.memorySystemToken = stored;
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
  const state = getSharedState();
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

  if (state.memorySystemToken && !isSystemTokenExpired(state.memorySystemToken)) {
    if (shouldSoftRefreshSystemToken(state.memorySystemToken)) {
      scheduleBackgroundSystemTokenRefresh(kv);
    }
    return state.memorySystemToken.token;
  }

  if (kv) {
    try {
      const cached = (await Promise.race([
        kv.get(SYSTEM_TOKEN_CACHE_KEY, "json"),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), KV_GET_TIMEOUT_MS)),
      ])) as CachedSystemTokenEntry | null;

      if (cached?.token && !isSystemTokenExpired(cached)) {
        state.memorySystemToken = cached;
        if (shouldSoftRefreshSystemToken(cached)) {
          scheduleBackgroundSystemTokenRefresh(kv);
        }
        return cached.token;
      }
    } catch {
      // Proceed to origin refresh
    }
  }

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
        state.memorySystemToken = stale;
        scheduleBackgroundSystemTokenRefresh(kv);
        console.log("[_server][systemToken] STALE FALLBACK HIT");
        return stale.token;
      }
    }
    throw err;
  }
}

/* -------------------------------------------------------------------------- */
/*                  L1 Memory + KV Auth Session Cache Helpers                 */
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

function trimMapCapacity<K, V>(map: Map<K, V>, maxEntries: number) {
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function writeMemoryAuthEntry(cacheKey: string, entry: CachedAuthEntry) {
  const state = getSharedState();
  const staleKey = staleKeyFromCacheKey(cacheKey);
  state.authCache.set(cacheKey, entry);
  state.staleAuthCache.set(staleKey, entry);
  trimMapCapacity(state.authCache, MAX_MEMORY_AUTH_ENTRIES);
  trimMapCapacity(state.staleAuthCache, MAX_MEMORY_AUTH_ENTRIES);
}

function readMemoryAuthEntry(
  cacheKey: string,
  allowStale = false
): CachedAuthEntry | null {
  const state = getSharedState();
  const now = Date.now();

  if (!allowStale) {
    const fresh = state.authCache.get(cacheKey);
    if (!fresh) return null;
    if (now - Number(fresh.cachedAt || 0) >= AUTH_CACHE_TTL_MS) {
      state.authCache.delete(cacheKey);
      return null;
    }
    return fresh;
  }

  const staleKey = staleKeyFromCacheKey(cacheKey);
  const stale = state.staleAuthCache.get(staleKey);
  if (!stale) return null;
  if (now - Number(stale.cachedAt || 0) >= AUTH_STALE_TTL_MS) {
    state.staleAuthCache.delete(staleKey);
    return null;
  }
  return stale;
}

function clearMemoryAuthEntry(cacheKey: string) {
  const state = getSharedState();
  const staleKey = staleKeyFromCacheKey(cacheKey);
  state.inflightRefreshes.delete(cacheKey);
  state.authCache.delete(cacheKey);
  state.staleAuthCache.delete(staleKey);
}

async function writeAuthCacheEntries(
  kv: KVNamespace | null,
  cacheKey: string,
  entry: CachedAuthEntry
) {
  writeMemoryAuthEntry(cacheKey, entry);
  if (!kv) return;

  const staleKey = staleKeyFromCacheKey(cacheKey);
  const serialized = JSON.stringify(entry);
  await Promise.all([
    kv
      .put(cacheKey, serialized, { expirationTtl: AUTH_CACHE_TTL_SECONDS })
      .catch(() => undefined),
    kv
      .put(staleKey, serialized, { expirationTtl: AUTH_STALE_TTL_SECONDS })
      .catch(() => undefined),
  ]);
}

async function clearAuthCacheEntries(kv: KVNamespace | null, cacheKey: string) {
  clearMemoryAuthEntry(cacheKey);
  if (!kv) return;

  const staleKey = staleKeyFromCacheKey(cacheKey);
  await Promise.all([
    kv.delete(cacheKey).catch(() => undefined),
    kv.delete(staleKey).catch(() => undefined),
  ]);
}

async function getAuthKv(): Promise<KVNamespace | null> {
  const state = getSharedState();
  const now = Date.now();

  // Skip 600ms timeout penalty during local dev when remote KV tunnel is offline
  if (state.kvBackoffUntil > now) {
    return null;
  }

  const t0 = now;
  try {
    const ctxPromise = Promise.resolve().then(() =>
      getCloudflareContext({ async: true })
    );
    const timeoutPromise = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), KV_CONTEXT_TIMEOUT_MS)
    );
    const ctx = await Promise.race([ctxPromise, timeoutPromise]);
    const envObj =
      ctx && typeof ctx === "object" && "env" in ctx
        ? (ctx.env as {
            HIILBOX_CACHE?: KVNamespace;
            GROWFUND_CLIENT_API_KEY?: string;
          })
        : null;

    if (envObj?.GROWFUND_CLIENT_API_KEY && !state.runtimeEnvApiKey) {
      state.runtimeEnvApiKey = String(envObj.GROWFUND_CLIENT_API_KEY);
    }

    const kv = envObj?.HIILBOX_CACHE ?? null;
    if (!kv) {
      state.kvBackoffUntil = Date.now() + KV_FAILURE_BACKOFF_MS;
    } else {
      state.kvBackoffUntil = 0;
    }

    console.log("[_server][KV] getAuthKv done", {
      hasKv: Boolean(kv),
      ms: Date.now() - t0,
    });
    return kv;
  } catch (err) {
    state.kvBackoffUntil = Date.now() + KV_FAILURE_BACKOFF_MS;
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

function hasIdField(obj: Record<string, unknown> | null): boolean {
  if (!obj) return false;
  return "user_id" in obj || "id" in obj || "ID" in obj;
}

function readPositiveId(obj: Record<string, unknown> | null): number {
  if (!obj) return 0;
  const raw = obj.user_id ?? obj.id ?? obj.ID;
  const n = Number(raw ?? 0);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function extractVerifiedUser(
  data: unknown
): { userId: number; user: Record<string, unknown> } | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;

  const nestedUser =
    record.user && typeof record.user === "object" && !Array.isArray(record.user)
      ? (record.user as Record<string, unknown>)
      : null;

  const nestedData =
    record.data && typeof record.data === "object" && !Array.isArray(record.data)
      ? (record.data as Record<string, unknown>)
      : null;

  const nestedDataUser =
    nestedData?.user &&
    typeof nestedData.user === "object" &&
    !Array.isArray(nestedData.user)
      ? (nestedData.user as Record<string, unknown>)
      : null;

  const candidate = hasIdField(nestedUser)
    ? nestedUser!
    : hasIdField(nestedDataUser)
      ? nestedDataUser!
      : hasIdField(nestedData)
        ? nestedData!
        : record;

  const userId =
    readPositiveId(candidate) ||
    readPositiveId(nestedUser) ||
    readPositiveId(nestedDataUser) ||
    readPositiveId(nestedData) ||
    readPositiveId(record);

  const explicitFailure =
    record.success === false || nestedData?.success === false;

  if (explicitFailure || userId <= 0) {
    return null;
  }

  // Ensure standard lowercase `id` is always populated for downstream role/owner helpers
  const normalizedUser: Record<string, unknown> =
    "id" in candidate ? candidate : { ...candidate, id: userId };

  return {
    userId,
    user: normalizedUser,
  };
}

export async function cacheAuthSession(
  tokenOrBearer: string,
  payload?: unknown,
  kvOverride?: KVNamespace | null
): Promise<boolean> {
  const authorization = normalizeAuthorization(tokenOrBearer);
  if (!authorization) return false;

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

    // Always write to shared L1 memory first so next API call hits in <1ms even if KV is offline
    writeMemoryAuthEntry(cacheKey, entry);

    const kv = kvOverride !== undefined ? kvOverride : await getAuthKv();
    if (kv) {
      await writeAuthCacheEntries(kv, cacheKey, entry);
    }

    ensureSystemTokenFreshInBackground(kv, verified.user);

    return true;
  } catch (err) {
    console.warn("AUTH CACHE SESSION FAILED:", err);
    return false;
  }
}

export async function invalidateAuthSession(
  tokenOrBearer: string,
  kvOverride?: KVNamespace | null
): Promise<boolean> {
  const authorization = normalizeAuthorization(tokenOrBearer);
  if (!authorization) return false;

  try {
    const { cacheKey } = await authCacheKeysFor(authorization);
    clearMemoryAuthEntry(cacheKey);

    const kv = kvOverride !== undefined ? kvOverride : await getAuthKv();
    if (kv) {
      await clearAuthCacheEntries(kv, cacheKey);
    }
    return true;
  } catch (err) {
    console.warn("AUTH INVALIDATE SESSION FAILED:", err);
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
      if (cacheKey && (response.status === 401 || response.status === 403)) {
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

    if (cacheKey) {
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
  kv: KVNamespace | null
) {
  const state = getSharedState();
  if (state.inflightRefreshes.has(cacheKey)) return;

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

      const targetKv = kv ?? (await getAuthKv());

      if (response.status === 401 || response.status === 403) {
        await clearAuthCacheEntries(targetKv, cacheKey);
        return;
      }

      const verified = extractVerifiedUser(data);
      if (response.ok && verified) {
        const entry: CachedAuthEntry = {
          userId: verified.userId,
          user: verified.user,
          cachedAt: Date.now(),
        };
        await writeAuthCacheEntries(targetKv, cacheKey, entry);
      }
    } catch (err) {
      console.warn("BACKGROUND AUTH REFRESH FAILED:", err);
    } finally {
      state.inflightRefreshes.delete(cacheKey);
    }
  })();

  state.inflightRefreshes.set(cacheKey, task);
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

  const state = getSharedState();
  const authStart = Date.now();
  const routePath = req.nextUrl.pathname;
  console.log("[_server][requireUser] start", { routePath });

  let cacheKey: string | null = null;
  let kv: KVNamespace | null = null;

  try {
    ({ cacheKey } = await authCacheKeysFor(authorization));

    // 1. 0ms L1 memory hit (works immediately after login even if KV is offline)
    const memoryHit = readMemoryAuthEntry(cacheKey, false);
    if (memoryHit) {
      const ageMs = Date.now() - Number(memoryHit.cachedAt || 0);
      if (ageMs >= AUTH_SOFT_REFRESH_MS) {
        scheduleBackgroundAuthRefresh(authorization, cacheKey, null);
      }
      ensureSystemTokenFreshInBackground(null, memoryHit.user);

      console.log("[_server][requireUser] L1 MEMORY HIT", {
        routePath,
        userId: memoryHit.userId,
        ageMs,
        ms: Date.now() - authStart,
      });

      return {
        authorization,
        userId: memoryHit.userId,
        user: memoryHit.user,
      } as const;
    }

    // 2. Fast Cloudflare KV hit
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
        writeMemoryAuthEntry(cacheKey, cached);
        const ageMs = Date.now() - Number(cached.cachedAt || 0);
        if (ageMs >= AUTH_SOFT_REFRESH_MS) {
          scheduleBackgroundAuthRefresh(authorization, cacheKey, kv);
        }

        ensureSystemTokenFreshInBackground(kv, cached.user);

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
    console.warn("AUTH CACHE READ FAILED, FALLING BACK TO ORIGIN:", err);
  }

  console.log("[_server][requireUser] CACHE MISS -> verifyAndCacheAuth", {
    routePath,
    hasKv: Boolean(kv),
    ms: Date.now() - authStart,
  });

  const inflightKey = cacheKey ?? authorization;
  let verifyPromise = state.inflightVerifications.get(inflightKey);
  if (!verifyPromise) {
    verifyPromise = verifyAndCacheAuth(authorization, cacheKey, kv).finally(() => {
      state.inflightVerifications.delete(inflightKey);
    });
    state.inflightVerifications.set(inflightKey, verifyPromise);
  }

  const verified = await verifyPromise;

  if (!verified.ok) {
    if (verified.status === 503 && cacheKey) {
      const memoryStale = readMemoryAuthEntry(cacheKey, true);
      if (memoryStale) {
        scheduleBackgroundAuthRefresh(authorization, cacheKey, kv);
        return {
          authorization,
          userId: memoryStale.userId,
          user: memoryStale.user,
        } as const;
      }

      if (kv) {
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
          writeMemoryAuthEntry(cacheKey, stale);
          scheduleBackgroundAuthRefresh(authorization, cacheKey, kv);
          ensureSystemTokenFreshInBackground(kv, stale.user);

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
    }

    return {
      error: NextResponse.json(
        { success: false, message: verified.message },
        { status: verified.status }
      ),
    } as const;
  }

  ensureSystemTokenFreshInBackground(kv, verified.user);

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
    campaign?.author?.ID,
    campaign?.author?.user_id,
    campaign?.author_id,
    campaign?.fundraiser?.id,
    campaign?.fundraiser?.ID,
    campaign?.fundraiser?.user_id,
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