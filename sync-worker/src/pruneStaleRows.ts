import { Env } from "./utils";

export interface AuditedTableConfig {
  tableName: string;
  pkColumn: string;
  /** Optional lightweight WP endpoint to verify when 100% of a non-empty D1 table looks unsynced */
  wpProbePath?: string;
  /** Optional parent existence SQL for tables without `last_synced_at` (e.g. fundraiser_wallets) */
  orphanWhereSql?: string;
}

export const AUDITED_TABLES: Record<string, AuditedTableConfig> = {
  campaigns: {
    tableName: "campaigns",
    pkColumn: "id",
    wpProbePath: "/campaigns?page=1&per_page=1",
  },
  donations: {
    tableName: "donations",
    pkColumn: "id",
    wpProbePath: "/donations/recent?page=1&per_page=1",
  },
  donors: {
    tableName: "donors",
    pkColumn: "id",
    wpProbePath: "/donors/paginated?page=1&per_page=1",
  },
  fundraisers: {
    tableName: "fundraisers",
    pkColumn: "id",
    wpProbePath: "/fundraisers/paginated?page=1&per_page=1",
  },
  withdrawal_requests: {
    tableName: "withdrawal_requests",
    pkColumn: "id",
    wpProbePath: "/fundraiser/withdrawal/requests/paginated?page=1&per_page=1",
  },
  fundraiser_wallets: {
    tableName: "fundraiser_wallets",
    pkColumn: "fundraiser_id",
    orphanWhereSql:
      "fundraiser_id NOT IN (SELECT id FROM fundraisers) AND fundraiser_id NOT IN (SELECT id FROM users)",
  },
  campaign_updates: {
    tableName: "campaign_updates",
    pkColumn: "id",
    wpProbePath: "/campaign/updates/paginated?page=1&per_page=1",
  },
  users: {
    tableName: "users",
    pkColumn: "id",
    wpProbePath: "/users?page=1&per_page=1",
  },
  fundraiser_kyc: {
    tableName: "fundraiser_kyc",
    pkColumn: "user_id",
    wpProbePath: "/fundraiser/kyc?page=1&per_page=1",
  },
  activities: {
    tableName: "activities",
    pkColumn: "id",
    wpProbePath: "/activities/paginated?page=1&per_page=1",
  },
};

function parseMaybeJson(val: unknown): any {
  if (typeof val !== "string") return val;
  const trimmed = val.trim();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return val;
  try {
    return JSON.parse(trimmed);
  } catch {
    return val;
  }
}

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  return s && s.toLowerCase() !== "null" && s.toLowerCase() !== "undefined"
    ? s
    : "";
}

function buildRecordLabel(tableName: string, row: Record<string, any>): string {
  switch (tableName) {
    case "campaigns": {
      const title = cleanStr(row.title) || "Untitled Campaign";
      const slug = cleanStr(row.slug);
      return slug ? `${title} (${slug})` : title;
    }
    case "donations": {
      const donor = parseMaybeJson(row.donor) ?? {};
      const donorName =
        [cleanStr(donor?.first_name), cleanStr(donor?.last_name)]
          .filter(Boolean)
          .join(" ") ||
        cleanStr(donor?.email) ||
        (row.donor_id ? `Donor #${row.donor_id}` : "Guest Donor");
      const amt = Number(row.amount ?? 0).toFixed(2);
      const cid = row.campaign_id ? ` · Campaign #${row.campaign_id}` : "";
      return `$${amt} — ${donorName}${cid}`;
    }
    case "donors":
    case "fundraisers": {
      const fullName = [cleanStr(row.first_name), cleanStr(row.last_name)]
        .filter(Boolean)
        .join(" ");
      const email = cleanStr(row.email);
      return (
        [fullName || cleanStr(row.username), email ? `<${email}>` : ""]
          .filter(Boolean)
          .join(" ") || `${tableName} #${row.id}`
      );
    }
    case "users": {
      const name = cleanStr(row.name) || cleanStr(row.username) || "User";
      const email = cleanStr(row.email);
      return email ? `${name} <${email}>` : name;
    }
    case "fundraiser_kyc": {
      const fullName = [cleanStr(row.first_name), cleanStr(row.last_name)]
        .filter(Boolean)
        .join(" ");
      const email = cleanStr(row.email);
      const org = cleanStr(row.gfcm_kyc_org_name);
      return (
        [fullName || org || `User #${row.user_id}`, email ? `<${email}>` : ""]
          .filter(Boolean)
          .join(" ")
      );
    }
    case "withdrawal_requests": {
      const amt = Number(row.amount ?? 0).toFixed(2);
      return `$${amt} — Fundraiser #${row.fundraiser_id ?? "—"}`;
    }
    case "fundraiser_wallets": {
      const net = Number(row.net_balance ?? 0).toFixed(2);
      const avail = Number(row.available_withdraw_amount ?? 0).toFixed(2);
      return `Fundraiser #${row.fundraiser_id} (Net: $${net}, Avail: $${avail})`;
    }
    case "campaign_updates": {
      const title = cleanStr(row.title) || "Campaign Update";
      return `${title} (Campaign #${row.campaign_id ?? "—"})`;
    }
    case "activities": {
      const type = cleanStr(row.type) || "activity";
      const target = row.donation_id
        ? `Donation #${row.donation_id}`
        : row.campaign_id
          ? `Campaign #${row.campaign_id}`
          : "";
      return target ? `${type} · ${target}` : type;
    }
    default:
      return `${tableName} record`;
  }
}

function extractRecordStatus(row: Record<string, any>): string | null {
  const candidates = [
    row.status,
    row.kyc_status,
    row.growfund_status,
    row.payment_status,
    row.role,
    row.type,
  ];
  for (const c of candidates) {
    const s = cleanStr(c);
    if (s) return s;
  }
  return null;
}

function extractLastUpdatedAt(row: Record<string, any>): string | null {
  const candidates = [
    row.updated_at,
    row.submitted_date,
    row.latest_donation_date,
    row.created_at,
    row.start_date,
    row.joined_at,
    row.registered_date,
    row.last_synced_at,
  ];
  for (const c of candidates) {
    const s = cleanStr(c);
    if (s) return s;
  }
  return null;
}

function buildCompactSnapshot(row: Record<string, any>): string {
  const compact: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === "string" && value.length > 600) {
      compact[key] = `${value.slice(0, 600)}… [truncated]`;
    } else {
      compact[key] = parseMaybeJson(value);
    }
  }
  return JSON.stringify(compact);
}

export async function ensureStaleRecordsTable(env: Env): Promise<void> {
  await env.growfund_db
    .prepare(`
      CREATE TABLE IF NOT EXISTS d1_stale_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        table_name TEXT NOT NULL,
        pk_column TEXT NOT NULL DEFAULT 'id',
        record_id TEXT NOT NULL,
        record_label TEXT,
        record_status TEXT,
        record_snapshot TEXT,
        last_updated_at TEXT,
        last_synced_at TEXT,
        detected_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_checked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(table_name, record_id)
      )
    `)
    .run();
}

export async function getD1UtcNow(env: Env): Promise<string> {
  const row = await env.growfund_db
    .prepare("SELECT datetime('now') AS now_utc")
    .first<{ now_utc: string }>();
  return (
    row?.now_utc ||
    new Date().toISOString().slice(0, 19).replace("T", " ")
  );
}

async function wpEndpointHasAnyRecords(
  WP_URL: string,
  probePath: string,
  headers: Record<string, string>
): Promise<boolean> {
  try {
    const res = await fetch(`${WP_URL}${probePath}`, { headers });
    if (!res.ok) return true; // Assume WP has records on probe error to avoid false stale flags
    const json = (await res.json()) as any;
    const rows = Array.isArray(json?.data?.results)
      ? json.data.results
      : Array.isArray(json?.paginated?.results)
        ? json.paginated.results
        : Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json)
            ? json
            : [];
    return rows.length > 0;
  } catch {
    return true;
  }
}

export async function auditStaleRowsForTable(
  env: Env,
  tableKey: keyof typeof AUDITED_TABLES,
  syncStartedAtUtc: string,
  WP_URL: string,
  headers: Record<string, string>
): Promise<void> {
  const config = AUDITED_TABLES[tableKey];
  if (!config) return;

  const { tableName, pkColumn } = config;

  // 1. Inspect table columns so missing tables or missing `last_synced_at` never crash the worker
  const pragmaRes = await env.growfund_db
    .prepare(`PRAGMA table_info(${tableName})`)
    .all<{ name: string }>();
  const columns = new Set(
    (pragmaRes.results || []).map((col) => String(col.name))
  );

  if (columns.size === 0 || !columns.has(pkColumn)) {
    return;
  }

  const hasLastSyncedAt = columns.has("last_synced_at");

  // 2. Always remove stale-report entries whose D1 record was already deleted
  await env.growfund_db
    .prepare(`
      DELETE FROM d1_stale_records
      WHERE table_name = ?
        AND NOT EXISTS (
          SELECT 1 FROM ${tableName} t
          WHERE CAST(t.${pkColumn} AS TEXT) = d1_stale_records.record_id
        )
    `)
    .bind(tableName)
    .run();

  let staleRows: Record<string, any>[] = [];

  if (hasLastSyncedAt) {
    // 3A. Self-heal any previously flagged rows that WERE touched in this sync run
    await env.growfund_db
      .prepare(`
        DELETE FROM d1_stale_records
        WHERE table_name = ?
          AND EXISTS (
            SELECT 1 FROM ${tableName} t
            WHERE CAST(t.${pkColumn} AS TEXT) = d1_stale_records.record_id
              AND t.last_synced_at IS NOT NULL
              AND datetime(t.last_synced_at) >= datetime(?)
          )
      `)
      .bind(tableName, syncStartedAtUtc)
      .run();

    // Verify at least 1 row updated `last_synced_at` unless WP genuinely has 0 records left
    const counts = await env.growfund_db
      .prepare(`
        SELECT
          COUNT(*) AS total_rows,
          COALESCE(SUM(CASE WHEN last_synced_at IS NOT NULL AND datetime(last_synced_at) >= datetime(?) THEN 1 ELSE 0 END), 0) AS fresh_rows
        FROM ${tableName}
      `)
      .bind(syncStartedAtUtc)
      .first<{ total_rows: number; fresh_rows: number }>();

    const totalRows = Number(counts?.total_rows ?? 0);
    const freshRows = Number(counts?.fresh_rows ?? 0);

    if (totalRows === 0) return;

    if (freshRows === 0 && config.wpProbePath) {
      const wpStillHasData = await wpEndpointHasAnyRecords(
        WP_URL,
        config.wpProbePath,
        headers
      );
      if (wpStillHasData) {
        console.warn(
          `[pruneStaleRows] Skipping ${tableName}: 0/${totalRows} D1 rows updated last_synced_at even though WP is non-empty. Ensure sync updates last_synced_at=CURRENT_TIMESTAMP.`
        );
        return;
      }
    }

    const staleQuery = await env.growfund_db
      .prepare(`
        SELECT * FROM ${tableName}
        WHERE last_synced_at IS NULL
           OR datetime(last_synced_at) < datetime(?)
        LIMIT 500
      `)
      .bind(syncStartedAtUtc)
      .all<Record<string, any>>();

    staleRows = staleQuery.results || [];
  } else if (config.orphanWhereSql) {
    // 3B. Fallback for tables without `last_synced_at` (e.g. fundraiser_wallets)
    await env.growfund_db
      .prepare(`
        DELETE FROM d1_stale_records
        WHERE table_name = ?
          AND NOT EXISTS (
            SELECT 1 FROM ${tableName} t
            WHERE CAST(t.${pkColumn} AS TEXT) = d1_stale_records.record_id
              AND (${config.orphanWhereSql})
          )
      `)
      .bind(tableName)
      .run();

    const orphanQuery = await env.growfund_db
      .prepare(`
        SELECT * FROM ${tableName}
        WHERE ${config.orphanWhereSql}
        LIMIT 500
      `)
      .all<Record<string, any>>();

    staleRows = orphanQuery.results || [];
  } else {
    return;
  }

  if (staleRows.length === 0) return;

  // 4. Upsert detected stale rows into `d1_stale_records`
  const upsertStmt = env.growfund_db.prepare(`
    INSERT INTO d1_stale_records (
      table_name,
      pk_column,
      record_id,
      record_label,
      record_status,
      record_snapshot,
      last_updated_at,
      last_synced_at,
      detected_at,
      last_checked_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT(table_name, record_id) DO UPDATE SET
      pk_column = excluded.pk_column,
      record_label = excluded.record_label,
      record_status = excluded.record_status,
      record_snapshot = excluded.record_snapshot,
      last_updated_at = excluded.last_updated_at,
      last_synced_at = excluded.last_synced_at,
      last_checked_at = CURRENT_TIMESTAMP
  `);

  const statements = staleRows
    .filter((row) => row[pkColumn] !== undefined && row[pkColumn] !== null)
    .map((row) =>
      upsertStmt.bind(
        tableName,
        pkColumn,
        String(row[pkColumn]),
        buildRecordLabel(tableName, row),
        extractRecordStatus(row),
        buildCompactSnapshot(row),
        extractLastUpdatedAt(row),
        cleanStr(row.last_synced_at) || null
      )
    );

  for (let i = 0; i < statements.length; i += 50) {
    await env.growfund_db.batch(statements.slice(i, i + 50));
  }
}

export async function syncAndAuditTable(
  env: Env,
  tableKey: keyof typeof AUDITED_TABLES,
  WP_URL: string,
  headers: Record<string, string>,
  syncFn: () => Promise<void>
): Promise<void> {
  try {
    const syncStartedAtUtc = await getD1UtcNow(env);
    await syncFn();
    await auditStaleRowsForTable(
      env,
      tableKey,
      syncStartedAtUtc,
      WP_URL,
      headers
    );
  } catch (err) {
    console.error(`[syncAndAuditTable] ${String(tableKey)} failed:`, err);
  }
}