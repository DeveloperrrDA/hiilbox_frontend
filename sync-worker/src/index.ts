import {
  Env,
  fetchWpJson,
  resetBulkCircuitBreakerIfExpired,
} from "./utils";
import { syncCampaigns } from "./syncCampaigns";
import {
  syncDonations,
  syncSingleDonation,
  WpAuthError,
  type SingleDonationSyncResult,
} from "./syncDonations";
import { syncDonors } from "./syncDonors";
import { syncDonorMeta } from "./syncDonorMeta";
import { syncFundraisers } from "./syncFundraisers";
import { syncWithdrawalRequests } from "./syncWithdrawals";
import {
  syncFundraiserWallets,
  syncSingleFundraiserWallet,
} from "./syncFundraiserWallets";
import { syncMetadata } from "./syncMetadata";
import { syncCampaignUpdates } from "./syncCampaignUpdates";
import { syncUsers } from "./syncUsers";
import { syncFundraiserKyc } from "./syncFundraiserKyc";
import { syncFundraiserMeta } from "./syncFundraiserMeta";
import { syncActivities } from "./syncActivities";
import {
  ensureStaleRecordsTable,
  syncAndAuditTable,
} from "./pruneStaleRows";

const WP_URL = "https://cms.hiilbox.com/wp-json/growfund-currency-manager/v1";
const DEFAULT_TOKEN_TTL_MS = 10 * 60 * 1000;
const TOKEN_EXPIRY_BUFFER_MS = 60 * 1000;
const SYNC_LOCK_NAME = "sequential_full_sync";
const SYNC_LOCK_TTL_MS = 4.5 * 60 * 1000; // 4.5 min max lease

let cachedSystemToken: { token: string; expiresAt: number } | null = null;
let inflightTokenPromise: Promise<string> | null = null;
let localSyncInProgress = false;

function parseJwtExpMs(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded));
    const exp = Number(decoded?.exp);
    return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null;
  } catch {
    return null;
  }
}

async function getCachedSystemToken(
  env: Env,
  forceRefresh = false
): Promise<string> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedSystemToken &&
    now < cachedSystemToken.expiresAt - TOKEN_EXPIRY_BUFFER_MS
  ) {
    return cachedSystemToken.token;
  }

  if (forceRefresh) {
    cachedSystemToken = null;
  }

  if (!inflightTokenPromise) {
    inflightTokenPromise = (async () => {
      try {
        const { data: tokenData } = await fetchWpJson(
          `${WP_URL}/auth/system-token`,
          {
            method: "POST",
            headers: {
              Accept: "application/json",
              "X-API-Key": env.GROWFUND_CLIENT_API_KEY,
            },
          }
        );

        const token = String(
          tokenData?.system_access_token ??
            tokenData?.data?.system_access_token ??
            ""
        ).trim();

        if (!token) {
          throw new Error(tokenData?.message || "Failed to get system token");
        }

        const fetchedAt = Date.now();
        const expiresInSec = Number(
          tokenData?.expires_in ?? tokenData?.data?.expires_in ?? 0
        );
        const jwtExpMs = parseJwtExpMs(token);
        const expiresAt =
          Number.isFinite(expiresInSec) && expiresInSec > 0
            ? fetchedAt + expiresInSec * 1000
            : jwtExpMs ?? fetchedAt + DEFAULT_TOKEN_TTL_MS;

        cachedSystemToken = { token, expiresAt };
        return token;
      } finally {
        inflightTokenPromise = null;
      }
    })();
  }

  return inflightTokenPromise;
}

async function buildWpHeaders(
  env: Env,
  forceRefresh = false
): Promise<Record<string, string>> {
  const systemAccessToken = await getCachedSystemToken(env, forceRefresh);
  return {
    Authorization: `Bearer ${systemAccessToken}`,
    "X-API-Key": env.GROWFUND_CLIENT_API_KEY,
  };
}

function isAuthorizedRequest(request: Request, env: Env): boolean {
  const providedKey = request.headers.get("X-API-Key") || "";
  return Boolean(
    env.GROWFUND_CLIENT_API_KEY && providedKey === env.GROWFUND_CLIENT_API_KEY
  );
}

async function acquireD1SyncLock(
  env: Env,
  ownerId: string
): Promise<boolean> {
  await env.growfund_db
    .prepare(
      `CREATE TABLE IF NOT EXISTS worker_sync_locks (
        lock_name TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        locked_until INTEGER NOT NULL,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  const now = Date.now();
  const lockedUntil = now + SYNC_LOCK_TTL_MS;

  const res = await env.growfund_db
    .prepare(
      `INSERT INTO worker_sync_locks (lock_name, owner_id, locked_until, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(lock_name) DO UPDATE SET
         owner_id = excluded.owner_id,
         locked_until = excluded.locked_until,
         updated_at = CURRENT_TIMESTAMP
       WHERE worker_sync_locks.locked_until < ?`
    )
    .bind(SYNC_LOCK_NAME, ownerId, lockedUntil, now)
    .run();

  return Number(res.meta?.changes ?? 0) > 0;
}

async function releaseD1SyncLock(env: Env, ownerId: string): Promise<void> {
  await env.growfund_db
    .prepare(
      `DELETE FROM worker_sync_locks WHERE lock_name = ? AND owner_id = ?`
    )
    .bind(SYNC_LOCK_NAME, ownerId)
    .run()
    .catch(() => {});
}

async function parseDonationIdFromRequest(request: Request): Promise<number> {
  const url = new URL(request.url);
  const queryId = Number(url.searchParams.get("donation_id") || 0);
  if (Number.isSafeInteger(queryId) && queryId > 0) {
    return queryId;
  }

  if (request.method === "POST") {
    const body = (await request
      .clone()
      .json()
      .catch(() => null)) as Record<string, unknown> | null;
    const bodyId = Number(body?.donation_id || 0);
    if (Number.isSafeInteger(bodyId) && bodyId > 0) {
      return bodyId;
    }
  }

  return 0;
}

async function executeSingleDonationSync(
  env: Env,
  singleDonationId: number
): Promise<SingleDonationSyncResult> {
  let headers = await buildWpHeaders(env, false);
  let synced: SingleDonationSyncResult;

  try {
    synced = await syncSingleDonation(env, WP_URL, headers, singleDonationId);
  } catch (err) {
    if (err instanceof WpAuthError) {
      headers = await buildWpHeaders(env, true);
      synced = await syncSingleDonation(env, WP_URL, headers, singleDonationId);
    } else {
      throw err;
    }
  }

  if (synced.isCompleted && synced.fundraiserId > 0) {
    try {
      await syncSingleFundraiserWallet(
        env,
        WP_URL,
        headers,
        synced.fundraiserId
      );
    } catch (walletErr) {
      console.error(
        `Background wallet sync failed for fundraiser #${synced.fundraiserId}:`,
        walletErr
      );
    }
  }

  console.log(
    `[Single Sync] Synced donation #${synced.id} (status=${synced.status}, payment_status=${synced.paymentStatus})`
  );

  return synced;
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runSequentialSync(env).catch((err) =>
        console.error("[Scheduled Sync] Aborted:", err)
      )
    );
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);

    // 1. Instant Single-Donation Sync (`?donation_id=271` or POST `{"donation_id": 271}`)
    const singleDonationId = await parseDonationIdFromRequest(request);
    if (singleDonationId > 0) {
      if (!isAuthorizedRequest(request, env)) {
        return new Response(
          JSON.stringify({
            success: false,
            message: "Unauthorized: missing or invalid X-API-Key header.",
          }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        );
      }

      // Pass `&wait=1` for manual curl/debug requests when a synchronous result is needed
      const waitForCompletion = url.searchParams.get("wait") === "1";
      const task = executeSingleDonationSync(env, singleDonationId);

      // Keep isolate alive even if the webhook caller closes the connection early
      ctx.waitUntil(
        task.catch((err) =>
          console.error(
            `Single donation sync failed for #${singleDonationId}:`,
            err
          )
        )
      );

      if (!waitForCompletion) {
        return new Response(
          JSON.stringify({
            success: true,
            queued: true,
            donation_id: singleDonationId,
          }),
          { status: 202, headers: { "Content-Type": "application/json" } }
        );
      }

      try {
        const synced = await task;
        return new Response(
          JSON.stringify({
            success: true,
            donation_id: synced.id,
            status: synced.status,
            payment_status: synced.paymentStatus,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      } catch (err) {
        return new Response(
          JSON.stringify({
            success: false,
            donation_id: singleDonationId,
            message:
              err instanceof Error
                ? err.message
                : "Single donation sync failed.",
          }),
          { status: 502, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    // 2. Single-Fundraiser Wallet & Withdrawals Sync (`?fundraiser_id=...`)
    const singleFundraiserId = Number(
      url.searchParams.get("fundraiser_id") || 0
    );

    if (singleFundraiserId > 0) {
      if (!isAuthorizedRequest(request, env)) {
        return new Response(
          JSON.stringify({
            success: false,
            message: "Unauthorized: missing or invalid X-API-Key header.",
          }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        );
      }

      ctx.waitUntil(
        (async () => {
          const headers = await buildWpHeaders(env);
          await syncWithdrawalRequests(env, WP_URL, headers);
          await syncSingleFundraiserWallet(
            env,
            WP_URL,
            headers,
            singleFundraiserId
          );
        })().catch((e) => console.error("Single wallet sync failed:", e))
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: `Wallet & withdrawals sync queued for fundraiser #${singleFundraiserId}.`,
        }),
        { status: 202, headers: { "Content-Type": "application/json" } }
      );
    }

    // 3. Explicit Manual Full Sync (`POST /?full_sync=1` with `X-API-Key`)
    if (url.searchParams.get("full_sync") === "1") {
      if (!isAuthorizedRequest(request, env)) {
        return new Response(
          JSON.stringify({
            success: false,
            message: "Unauthorized: missing or invalid X-API-Key header.",
          }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        );
      }

      ctx.waitUntil(
        runSequentialSync(env).catch((e) =>
          console.error("Background sync failed:", e)
        )
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: "Sequential sync started in the background.",
        }),
        { status: 202, headers: { "Content-Type": "application/json" } }
      );
    }

    // Ignore unauthenticated root / favicon / bot hits instead of spawning full syncs
    return new Response(
      JSON.stringify({ ok: true, service: "sync-worker" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  },
};

async function runSequentialSync(env: Env) {
  if (localSyncInProgress) {
    console.log("[Sync] Skipping scheduled run: isolate sync already active.");
    return;
  }

  const ownerId = crypto.randomUUID();
  const acquired = await acquireD1SyncLock(env, ownerId).catch((err) => {
    console.warn("[Sync] D1 lock check error:", err);
    return false;
  });

  if (!acquired) {
    console.log(
      "[Sync] Skipping scheduled run: another sync instance holds the D1 lock."
    );
    return;
  }

  localSyncInProgress = true;
  resetBulkCircuitBreakerIfExpired();

  try {
    const headers = await buildWpHeaders(env);
    await ensureStaleRecordsTable(env);

    await syncAndAuditTable(env, "campaigns", WP_URL, headers, () =>
      syncCampaigns(env, WP_URL, headers)
    );
    await syncAndAuditTable(env, "donations", WP_URL, headers, () =>
      syncDonations(env, WP_URL, headers)
    );
    await syncAndAuditTable(env, "donors", WP_URL, headers, () =>
      syncDonors(env, WP_URL, headers)
    );
    await syncDonorMeta(env);

    await syncAndAuditTable(env, "fundraisers", WP_URL, headers, () =>
      syncFundraisers(env, WP_URL, headers)
    );
    await syncFundraiserMeta(env);

    await syncAndAuditTable(env, "withdrawal_requests", WP_URL, headers, () =>
      syncWithdrawalRequests(env, WP_URL, headers)
    );
    await syncAndAuditTable(env, "fundraiser_wallets", WP_URL, headers, () =>
      syncFundraiserWallets(env, WP_URL, headers)
    );
    await syncMetadata(env, WP_URL, headers);

    await syncAndAuditTable(env, "campaign_updates", WP_URL, headers, () =>
      syncCampaignUpdates(env, WP_URL, headers)
    );
    await syncAndAuditTable(env, "users", WP_URL, headers, () =>
      syncUsers(env, WP_URL, headers)
    );
    await syncAndAuditTable(env, "fundraiser_kyc", WP_URL, headers, () =>
      syncFundraiserKyc(env, WP_URL, headers)
    );
    await syncAndAuditTable(env, "activities", WP_URL, headers, () =>
      syncActivities(env, WP_URL, headers)
    );
  } finally {
    localSyncInProgress = false;
    await releaseD1SyncLock(env, ownerId);
  }
}