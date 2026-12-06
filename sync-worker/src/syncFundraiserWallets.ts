import { Env } from "./utils";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface WalletRowData {
  fundraiserId: number;
  availableWithdrawAmount: number;
  netBalance: number;
  pendingAmount: number;
  totalWithdrawalAmount: number;
}

function toSafeNumber(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

async function refreshSystemHeaders(
  env: Env,
  WP_URL: string,
  activeHeaders: Record<string, string>
): Promise<boolean> {
  try {
    const tokenRes = await fetch(`${WP_URL}/auth/system-token`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "X-API-Key": env.GROWFUND_CLIENT_API_KEY,
      },
    });
    const tokenData = (await tokenRes.json().catch(() => null)) as any;
    const freshToken = tokenData?.system_access_token;
    if (!tokenRes.ok || !freshToken) return false;

    activeHeaders["Authorization"] = `Bearer ${freshToken}`;
    activeHeaders["X-API-Key"] = env.GROWFUND_CLIENT_API_KEY;
    return true;
  } catch {
    return false;
  }
}

async function fetchFundraiserWalletFromWp(
  env: Env,
  WP_URL: string,
  activeHeaders: Record<string, string>,
  fundraiserId: number,
  getRefreshPromise: () => Promise<boolean>
): Promise<WalletRowData | null> {
  const buildReqHeaders = () => ({
    Authorization: activeHeaders["Authorization"],
    "X-API-Key": activeHeaders["X-API-Key"] || env.GROWFUND_CLIENT_API_KEY,
    Accept: "application/json",
  });

  // System-token endpoint on WordPress is `/wallet/info` (not `/fundraiser/wallet/info`)
  const targetUrl = `${WP_URL}/wallet/info?fundraiser_id=${fundraiserId}`;

  try {
    let res = await fetch(targetUrl, {
      method: "GET",
      headers: buildReqHeaders(),
    });

    // If system_access_token expired during earlier sync steps, refresh once and retry
    if (res.status === 401) {
      const refreshed = await getRefreshPromise();
      if (refreshed) {
        res = await fetch(targetUrl, {
          method: "GET",
          headers: buildReqHeaders(),
        });
      }
    }

    // Empty wallet on WordPress -> store clean 0 balances in D1
    if (res.status === 404) {
      return {
        fundraiserId,
        availableWithdrawAmount: 0,
        netBalance: 0,
        pendingAmount: 0,
        totalWithdrawalAmount: 0,
      };
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      console.error(
        `[ERROR] Wallet API failed for Fundraiser ID ${fundraiserId}: HTTP ${res.status} ${errBody.slice(0, 120)}`
      );
      return null;
    }

    const json = (await res.json()) as any;
    const payload = json?.data?.data ?? json?.data ?? json ?? {};

    return {
      fundraiserId,
      availableWithdrawAmount: toSafeNumber(
        payload.available_withdraw_amount ?? payload.available_balance
      ),
      netBalance: toSafeNumber(
        payload.net_balance ?? payload.wallet_balance ?? payload.balance
      ),
      pendingAmount: toSafeNumber(
        payload.pending_amount ?? payload.pending_balance
      ),
      totalWithdrawalAmount: toSafeNumber(
        payload.total_withdrawal_amount ??
          payload.withdrawn_amount ??
          payload.total_withdrawn
      ),
    };
  } catch (err) {
    console.error(
      `[NETWORK ERROR] Wallet sync Fundraiser ID ${fundraiserId}:`,
      err
    );
    return null;
  }
}

/**
 * Queries D1 for ONLY fundraisers who have campaigns with donations
 * (plus any fundraiser with withdrawal requests or an existing non-zero wallet row).
 */
async function getFundraiserIdsWithCampaignDonations(
  env: Env
): Promise<number[]> {
  const { results } = await env.growfund_db
    .prepare(`
      SELECT DISTINCT fundraiser_id FROM (
        SELECT
          CASE
            WHEN json_valid(c.fundraiser) THEN CAST(COALESCE(
              NULLIF(json_extract(c.fundraiser, '$.id'), ''),
              NULLIF(json_extract(c.fundraiser, '$.ID'), ''),
              NULLIF(json_extract(c.fundraiser, '$.user_id'), ''),
              NULLIF(json_extract(c.fundraiser, '$.fundraiser_id'), '')
            ) AS INTEGER)
            WHEN COALESCE(TRIM(CAST(c.fundraiser AS TEXT)), '') != ''
              AND LOWER(TRIM(CAST(c.fundraiser AS TEXT))) != 'null'
              AND SUBSTR(LTRIM(CAST(c.fundraiser AS TEXT)), 1, 1) NOT IN ('{', '[')
            THEN CAST(c.fundraiser AS INTEGER)
            ELSE 0
          END AS fundraiser_id
        FROM campaigns c
        INNER JOIN donations d ON d.campaign_id = c.id
        WHERE LOWER(TRIM(COALESCE(c.status, ''))) NOT IN ('trash', 'trashed')
          AND LOWER(TRIM(COALESCE(d.status, ''))) NOT IN ('trash', 'trashed')

        UNION

        SELECT DISTINCT fundraiser_id
        FROM withdrawal_requests
        WHERE fundraiser_id > 0

        UNION

        SELECT fundraiser_id
        FROM fundraiser_wallets
        WHERE available_withdraw_amount != 0
           OR net_balance != 0
           OR pending_amount != 0
           OR total_withdrawal_amount != 0
      )
      WHERE fundraiser_id > 0
    `)
    .all();

  return (results || [])
    .map((r: any) => Number(r.fundraiser_id))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
}

export async function recalculateTotalPayableMetadata(env: Env): Promise<number> {
  const row = await env.growfund_db
    .prepare(`
      SELECT
        COALESCE(SUM(CAST(ROUND(available_withdraw_amount * 100000) AS INTEGER)), 0) AS total_micro5
      FROM fundraiser_wallets
      WHERE available_withdraw_amount > 0
    `)
    .first<{ total_micro5: number }>();

  const totalMicro5 = Math.max(0, Math.trunc(Number(row?.total_micro5 ?? 0)));
  const whole = Math.floor(totalMicro5 / 100_000);
  const frac = String(totalMicro5 % 100_000).padStart(5, "0");
  const totalPayable = Number(`${whole}.${frac}`);

  await env.growfund_db
    .prepare(`
      INSERT INTO metadata (key, value, last_synced_at)
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        last_synced_at = CURRENT_TIMESTAMP
    `)
    .bind("total_payable", String(totalPayable))
    .run();

  return totalPayable;
}

/**
 * Targeted single-fundraiser sync (used right after a withdrawal request or admin decision).
 */
export async function syncSingleFundraiserWallet(
  env: Env,
  WP_URL: string,
  headers: Record<string, string>,
  fundraiserId: number
): Promise<boolean> {
  if (!Number.isSafeInteger(fundraiserId) || fundraiserId <= 0) return false;

  const activeHeaders = { ...headers };
  let refreshInFlight: Promise<boolean> | null = null;
  const getRefreshPromise = () => {
    if (!refreshInFlight) {
      refreshInFlight = refreshSystemHeaders(env, WP_URL, activeHeaders).finally(
        () => {
          refreshInFlight = null;
        }
      );
    }
    return refreshInFlight;
  };

  const wallet = await fetchFundraiserWalletFromWp(
    env,
    WP_URL,
    activeHeaders,
    fundraiserId,
    getRefreshPromise
  );
  if (!wallet) return false;

  await env.growfund_db
    .prepare(`
      INSERT INTO fundraiser_wallets (
        fundraiser_id,
        available_withdraw_amount,
        net_balance,
        pending_amount,
        total_withdrawal_amount,
        last_synced_at
      ) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(fundraiser_id) DO UPDATE SET
        available_withdraw_amount = excluded.available_withdraw_amount,
        net_balance = excluded.net_balance,
        pending_amount = excluded.pending_amount,
        total_withdrawal_amount = excluded.total_withdrawal_amount,
        last_synced_at = CURRENT_TIMESTAMP
    `)
    .bind(
      wallet.fundraiserId,
      wallet.availableWithdrawAmount,
      wallet.netBalance,
      wallet.pendingAmount,
      wallet.totalWithdrawalAmount
    )
    .run();

  await recalculateTotalPayableMetadata(env);
  return true;
}

/**
 * Syncs ONLY fundraisers who have campaigns with donations from WordPress,
 * and seeds $0 rows locally in D1 for inactive fundraisers (0 extra HTTP calls).
 */
export async function syncFundraiserWallets(
  env: Env,
  WP_URL: string,
  headers: Record<string, string>
) {
  const activeFundraiserIds = await getFundraiserIdsWithCampaignDonations(env);
  const activeHeaders = { ...headers };

  let refreshInFlight: Promise<boolean> | null = null;
  const getRefreshPromise = () => {
    if (!refreshInFlight) {
      refreshInFlight = refreshSystemHeaders(env, WP_URL, activeHeaders).finally(
        () => {
          refreshInFlight = null;
        }
      );
    }
    return refreshInFlight;
  };

  const collected: WalletRowData[] = [];
  const batchSize = 5;

  for (let i = 0; i < activeFundraiserIds.length; i += batchSize) {
    const chunk = activeFundraiserIds.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      chunk.map((id) =>
        fetchFundraiserWalletFromWp(
          env,
          WP_URL,
          activeHeaders,
          id,
          getRefreshPromise
        )
      )
    );

    for (const item of batchResults) {
      if (item !== null) {
        collected.push(item);
      }
    }

    if (i + batchSize < activeFundraiserIds.length) {
      await delay(500);
    }
  }

  if (collected.length > 0) {
    const upsertStmt = env.growfund_db.prepare(`
      INSERT INTO fundraiser_wallets (
        fundraiser_id,
        available_withdraw_amount,
        net_balance,
        pending_amount,
        total_withdrawal_amount,
        last_synced_at
      ) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(fundraiser_id) DO UPDATE SET
        available_withdraw_amount = excluded.available_withdraw_amount,
        net_balance = excluded.net_balance,
        pending_amount = excluded.pending_amount,
        total_withdrawal_amount = excluded.total_withdrawal_amount,
        last_synced_at = CURRENT_TIMESTAMP
    `);

    const statements = collected.map((w) =>
      upsertStmt.bind(
        w.fundraiserId,
        w.availableWithdrawAmount,
        w.netBalance,
        w.pendingAmount,
        w.totalWithdrawalAmount
      )
    );

    for (let i = 0; i < statements.length; i += 100) {
      await env.growfund_db.batch(statements.slice(i, i + 100));
    }
  }

  // Seed $0 rows locally (0 WP calls) ONLY for fundraisers with no campaign donations
  if (activeFundraiserIds.length > 0) {
    const placeholders = activeFundraiserIds.map(() => "?").join(",");
    await env.growfund_db
      .prepare(`
        INSERT OR IGNORE INTO fundraiser_wallets (
          fundraiser_id,
          available_withdraw_amount,
          net_balance,
          pending_amount,
          total_withdrawal_amount,
          last_synced_at
        )
        SELECT id, 0, 0, 0, 0, CURRENT_TIMESTAMP
        FROM fundraisers
        WHERE id > 0 AND id NOT IN (${placeholders})
      `)
      .bind(...activeFundraiserIds)
      .run();
  } else {
    await env.growfund_db
      .prepare(`
        INSERT OR IGNORE INTO fundraiser_wallets (
          fundraiser_id,
          available_withdraw_amount,
          net_balance,
          pending_amount,
          total_withdrawal_amount,
          last_synced_at
        )
        SELECT id, 0, 0, 0, 0, CURRENT_TIMESTAMP
        FROM fundraisers
        WHERE id > 0
      `)
      .run();
  }

  // Propagate refreshed token back to caller headers if a refresh occurred
  if (activeHeaders["Authorization"]) {
    headers["Authorization"] = activeHeaders["Authorization"];
  }

  console.log(
    `Synced ${collected.length}/${activeFundraiserIds.length} active fundraiser wallets from WP.`
  );
}