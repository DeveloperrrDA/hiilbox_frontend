import { Env, fetchAllPages } from "./utils";

const COMPLETED_STATUSES = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toPositiveIdOrZero(primary: unknown, fallback: unknown): number {
  const p = Number(primary);
  if (Number.isSafeInteger(p) && p > 0) return p;
  const f = Number(fallback);
  return Number.isSafeInteger(f) && f > 0 ? f : 0;
}

function toSqliteBoolInt(value: unknown): number {
  if (value === true || value === 1) return 1;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    return lower === "1" || lower === "true" || lower === "yes" ? 1 : 0;
  }
  return 0;
}

function toJsonColumn(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function parseObject(value: unknown): Record<string, any> | null {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, any>;
  }
  if (typeof value === "string" && value.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function upsertDonationRows(
  env: Env,
  rows: any[]
): Promise<number> {
  const validRows = rows.filter((d) => {
    const id = Number(d?.id);
    return Number.isSafeInteger(id) && id > 0;
  });

  if (validRows.length === 0) return 0;

  const stmt = env.growfund_db.prepare(`
    INSERT INTO donations (
      id, uid, campaign, fund, donor, amount,
      original_currency, original_donation_amount, original_tip_amount,
      tribute_type, tribute_salutation, tribute_to, tribute_notification_type,
      tribute_notification_recipient_name, tribute_notification_recipient_phone,
      tribute_notification_recipient_email, tribute_notification_recipient_address,
      notes, status, transaction_id, payment_method, payment_status,
      is_anonymous, is_manual, created_at, updated_at,
      processing_fee, gateway_fee, platform_fee, tip_amount,
      campaign_id, donor_id, last_synced_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?,
      ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, CURRENT_TIMESTAMP
    )
    ON CONFLICT(id) DO UPDATE SET
      uid = excluded.uid,
      campaign = excluded.campaign,
      fund = excluded.fund,
      donor = excluded.donor,
      amount = excluded.amount,
      original_currency = excluded.original_currency,
      original_donation_amount = excluded.original_donation_amount,
      original_tip_amount = excluded.original_tip_amount,
      tribute_type = excluded.tribute_type,
      tribute_salutation = excluded.tribute_salutation,
      tribute_to = excluded.tribute_to,
      tribute_notification_type = excluded.tribute_notification_type,
      tribute_notification_recipient_name = excluded.tribute_notification_recipient_name,
      tribute_notification_recipient_phone = excluded.tribute_notification_recipient_phone,
      tribute_notification_recipient_email = excluded.tribute_notification_recipient_email,
      tribute_notification_recipient_address = excluded.tribute_notification_recipient_address,
      notes = excluded.notes,
      status = excluded.status,
      transaction_id = excluded.transaction_id,
      payment_method = excluded.payment_method,
      payment_status = excluded.payment_status,
      is_anonymous = excluded.is_anonymous,
      is_manual = excluded.is_manual,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      processing_fee = excluded.processing_fee,
      gateway_fee = excluded.gateway_fee,
      platform_fee = excluded.platform_fee,
      tip_amount = excluded.tip_amount,
      campaign_id = excluded.campaign_id,
      donor_id = excluded.donor_id,
      last_synced_at = CURRENT_TIMESTAMP
  `);

  const batch = validRows.map((d: any) => {
    const campaignObj = parseObject(d.campaign);
    const donorObj = parseObject(d.donor);
    const rawStatus = d.status != null ? String(d.status).trim() : null;
    const normalizedStatus =
      rawStatus && rawStatus.toLowerCase() === "trashed" ? "trash" : rawStatus;

    return stmt.bind(
      Number(d.id),
      d.uid ?? null,
      toJsonColumn(d.campaign),
      toJsonColumn(d.fund),
      toJsonColumn(d.donor),
      Number(d.amount || 0),
      d.original_currency ? String(d.original_currency).trim() : null,
      toNullableNumber(d.original_donation_amount),
      toNullableNumber(d.original_tip_amount),
      d.tribute_type ?? null,
      d.tribute_salutation ?? null,
      d.tribute_to ?? null,
      d.tribute_notification_type ?? null,
      d.tribute_notification_recipient_name ?? null,
      d.tribute_notification_recipient_phone ?? null,
      d.tribute_notification_recipient_email ?? null,
      d.tribute_notification_recipient_address ?? null,
      d.notes ?? null,
      normalizedStatus,
      d.transaction_id ?? null,
      toJsonColumn(d.payment_method),
      d.payment_status ?? null,
      toSqliteBoolInt(d.is_anonymous),
      toSqliteBoolInt(d.is_manual),
      d.created_at ?? null,
      d.updated_at ?? null,
      Number(d.processing_fee || 0),
      Number(d.gateway_fee || 0),
      Number(d.platform_fee || 0),
      Number(d.tip_amount || 0),
      toPositiveIdOrZero(campaignObj?.id, d.campaign_id),
      toPositiveIdOrZero(donorObj?.id, d.donor_id)
    );
  });

  for (let i = 0; i < batch.length; i += 100) {
    await env.growfund_db.batch(batch.slice(i, i + 100));
  }

  return validRows.length;
}

export async function syncDonations(
  env: Env,
  WP_URL: string,
  headers: Record<string, string>
) {
  const [activeDonations, trashedDonations] = await Promise.all([
    fetchAllPages(
      `${WP_URL}/donations/recent?orderby=created_at&order=DESC`,
      headers,
      100
    ),
    fetchAllPages(
      `${WP_URL}/donations/recent?status=trashed&orderby=created_at&order=DESC`,
      headers,
      100
    ),
  ]);

  const data = [
    ...activeDonations,
    ...trashedDonations.map((d: any) => ({ ...d, status: "trash" })),
  ];
  if (data.length === 0) return;

  await upsertDonationRows(env, data);
}

export interface SingleDonationSyncResult {
  id: number;
  campaignId: number;
  fundraiserId: number;
  status: string;
  paymentStatus: string;
  isCompleted: boolean;
}

export class WpAuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function syncSingleDonation(
  env: Env,
  WP_URL: string,
  headers: Record<string, string>,
  donationId: number
): Promise<SingleDonationSyncResult> {
  if (!Number.isSafeInteger(donationId) || donationId <= 0) {
    throw new Error(`Invalid donation_id: ${donationId}`);
  }

  const res = await fetch(`${WP_URL}/donation/${donationId}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      ...headers,
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new WpAuthError(
      res.status,
      `WP auth rejected (${res.status}) fetching donation #${donationId}`
    );
  }

  if (!res.ok) {
    throw new Error(
      `WP fetch failed (${res.status}) for /donation/${donationId}`
    );
  }

  const payload = (await res.json()) as any;
  if (payload && typeof payload === "object" && payload.success === false) {
    throw new Error(
      payload.message || `WP returned success=false for /donation/${donationId}`
    );
  }

  const donation =
    payload?.data &&
    typeof payload.data === "object" &&
    !Array.isArray(payload.data)
      ? payload.data
      : payload?.donation && typeof payload.donation === "object"
        ? payload.donation
        : payload;

  const resolvedId = Number(donation?.id || 0);
  if (!Number.isSafeInteger(resolvedId) || resolvedId <= 0) {
    throw new Error(
      `Malformed donation payload received for /donation/${donationId}`
    );
  }

  await upsertDonationRows(env, [donation]);

  const campaignObj = parseObject(donation?.campaign);
  const fundraiserObj = parseObject(campaignObj?.fundraiser);
  const campaignId = toPositiveIdOrZero(campaignObj?.id, donation?.campaign_id);
  const fundraiserId = toPositiveIdOrZero(
    fundraiserObj?.id ?? fundraiserObj?.ID,
    campaignObj?.fundraiser_id
  );

  const status = String(donation?.status ?? "").trim().toLowerCase();
  const paymentStatus = String(donation?.payment_status ?? "")
    .trim()
    .toLowerCase();
  const isCompleted =
    COMPLETED_STATUSES.has(status) ||
    (!status && COMPLETED_STATUSES.has(paymentStatus));

  return {
    id: resolvedId,
    campaignId,
    fundraiserId,
    status,
    paymentStatus,
    isCompleted,
  };
}