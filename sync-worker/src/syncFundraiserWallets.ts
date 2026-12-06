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

async function fetchFundraiserWalletFromWp(
  WP_URL: string,
  headers: Record<string, string>,
  fundraiserId: number
): Promise<WalletRowData | null> {
  const requestHeaders = {
    Authorization: headers["Authorization"],
    "X-API-Key": headers["X-API-Key"],
    Accept: "application/json",
  };

  try {
    let res = await fetch(
      `${WP_URL}/fundraiser/wallet/info?fundraiser_id=${fundraiserId}`,
      { method: "GET", headers: requestHeaders }
    );

    // Fallback to legacy `/wallet/info` path if needed
    if (res.status === 404) {
      const legacyRes = await fetch(
        `${WP_URL}/wallet/info?fundraiser_id=${fundraiserId}`,
        { method: "GET", headers: requestHeaders }
      );
      if (legacyRes.ok) {
        res = legacyRes;
      }
    }

    // Empty wallet in WordPress -> store clean 0 balances in D1 so reads don't miss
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
      console.error(
        `[ERROR] Wallet API failed for Fundraiser ID ${fundraiserId}: HTTP ${res.status}`
      );
      return null;
    }

    const json = (await res.json()) as any;
    const payload = json?.data?.data ?? json?.data ?? json ?? {};

    return {
      fundraiserId,
      availableWithdrawAmount: toSafeNumber(payload.available_withdraw_amount),
      netBalance: toSafeNumber(payload.net_balance),
      pendingAmount: toSafeNumber(payload.pending_amount),
      totalWithdrawalAmount: toSafeNumber(payload.total_withdrawal_amount),
    };
  } catch (err) {
    console.error(`[NETWORK ERROR] Wallet sync Fundraiser ID ${fundraiserId}:`, err);
    return null;
  }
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
 * Targeted single-fundraiser sync (useful right after a withdrawal request or admin decision).
 */
export async function syncSingleFundraiserWallet(
  env: Env,
  WP_URL: string,
  headers: Record<string, string>,
  fundraiserId: number
): Promise<boolean> {
  if (!Number.isSafeInteger(fundraiserId) || fundraiserId <= 0) return false;

  const wallet = await fetchFundraiserWalletFromWp(WP_URL, headers, fundraiserId);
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
 * Full sequential sync of all fundraiser wallets from WordPress into D1.
 */
export async function syncFundraiserWallets(
  env: Env,
  WP_URL: string,
  headers: Record<string, string>
) {
  const { results } = await env.growfund_db
    .prepare(`
      SELECT id FROM fundraisers WHERE id > 0
      UNION
      SELECT DISTINCT fundraiser_id AS id FROM withdrawal_requests WHERE fundraiser_id > 0
    `)
    .all();

  if (!results || results.length === 0) {
    return;
  }

  const fundraiserIds = results
    .map((r: any) => Number(r.id))
    .filter((id) => Number.isSafeInteger(id) && id > 0);

  const collected: WalletRowData[] = [];
  const batchSize = 5;

  for (let i = 0; i < fundraiserIds.length; i += batchSize) {
    const chunk = fundraiserIds.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      chunk.map((id) => fetchFundraiserWalletFromWp(WP_URL, headers, id))
    );

    for (const item of batchResults) {
      if (item !== null) {
        collected.push(item);
      }
    }

    if (i + batchSize < fundraiserIds.length) {
      await delay(800);
    }
  }

  if (collected.length === 0) return;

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

  // Commit atomically in chunks of 100 statements per D1 batch
  for (let i = 0; i < statements.length; i += 100) {
    await env.growfund_db.batch(statements.slice(i, i + 100));
  }

  console.log(`Synced ${collected.length} fundraiser wallets into D1.`);
}