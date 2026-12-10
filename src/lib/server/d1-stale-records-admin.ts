import "server-only";
import { NextRequest, NextResponse } from "next/server";

interface ManagedTableMeta {
  pk: string;
  label: string;
  directWpPath?: (id: string) => string;
  searchWpPath?: (id: string) => { path: string; idField: string };
}

const MANAGED_D1_TABLES: Record<string, ManagedTableMeta> = {
  campaigns: {
    pk: "id",
    label: "Campaigns",
    directWpPath: (id) => `campaigns/${encodeURIComponent(id)}`,
  },
  donations: {
    pk: "id",
    label: "Donations",
    directWpPath: (id) => `donations/${encodeURIComponent(id)}`,
  },
  donors: {
    pk: "id",
    label: "Donors",
    directWpPath: (id) => `donor/${encodeURIComponent(id)}/overview`,
  },
  fundraisers: {
    pk: "id",
    label: "Fundraisers",
    directWpPath: (id) => `fundraiser/${encodeURIComponent(id)}/overview`,
  },
  withdrawal_requests: {
    pk: "id",
    label: "Withdrawal Requests",
    searchWpPath: (id) => ({
      path: `fundraiser/withdrawal/requests/paginated?page=1&per_page=50&search=${encodeURIComponent(id)}`,
      idField: "id",
    }),
  },
  fundraiser_wallets: {
    pk: "fundraiser_id",
    label: "Fundraiser Wallets",
    directWpPath: (id) => `wallet/info?fundraiser_id=${encodeURIComponent(id)}`,
  },
  campaign_updates: {
    pk: "id",
    label: "Campaign Updates",
    directWpPath: (id) => `campaign/update/${encodeURIComponent(id)}/detail`,
  },
  users: {
    pk: "id",
    label: "Users",
    searchWpPath: (id) => ({
      path: `users/paginated?page=1&per_page=50&search=${encodeURIComponent(id)}`,
      idField: "id",
    }),
  },
  fundraiser_kyc: {
    pk: "user_id",
    label: "Fundraiser KYC",
    searchWpPath: (id) => ({
      path: `fundraiser/kyc/paginated?page=1&per_page=50&search=${encodeURIComponent(id)}`,
      idField: "user_id",
    }),
  },
  activities: {
    pk: "id",
    label: "Activities",
  },
};

function extractWpArray(payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data?.results)) return payload.data.results;
  if (Array.isArray(payload?.paginated?.results)) return payload.paginated.results;
  if (Array.isArray(payload?.results)) return payload.results;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

async function ensureStaleTable(db: any) {
  await db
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

export async function handleAdminStaleRecordsRequest(opts: {
  req: NextRequest;
  method: "GET" | "POST" | "DELETE";
  backendPath: string;
  db: any;
  kv: KVNamespace | null;
  apiBase: string;
  userAuthorization: string;
  getSystemToken: (
    origin?: string,
    options?: { forceRefresh?: boolean; kvOverride?: KVNamespace | null }
  ) => Promise<string>;
  growfundJson: (
    url: string,
    init: RequestInit,
    timeoutMs?: number
  ) => Promise<{ response: Response; data: any }>;
}): Promise<NextResponse> {
  const {
    req,
    method,
    backendPath,
    db,
    kv,
    apiBase,
    userAuthorization,
    getSystemToken,
    growfundJson,
  } = opts;

  if (!db) {
    return NextResponse.json(
      { success: false, message: "D1 database binding is unavailable." },
      { status: 503 }
    );
  }

  await ensureStaleTable(db);

  // =========================================================================
  // 1. GET d1-stale-records (List all stale records + per-table summary)
  // =========================================================================
  if (method === "GET" && backendPath === "d1-stale-records") {
    const sp = req.nextUrl.searchParams;
    const tableFilter = sp.get("table")?.trim() || "all";
    const search = sp.get("search")?.trim() || "";

    const conditions: string[] = [];
    const bindings: any[] = [];

    if (tableFilter !== "all" && MANAGED_D1_TABLES[tableFilter]) {
      conditions.push("table_name = ?");
      bindings.push(tableFilter);
    }

    if (search) {
      const like = `%${search}%`;
      conditions.push(`(
        record_id LIKE ? OR
        COALESCE(record_label, '') LIKE ? OR
        COALESCE(record_status, '') LIKE ? OR
        table_name LIKE ?
      )`);
      bindings.push(like, like, like, like);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [rowsRes, countsRes] = await db.batch([
      db
        .prepare(`
          SELECT *
          FROM d1_stale_records
          ${whereSql}
          ORDER BY table_name ASC, detected_at DESC, id DESC
          LIMIT 1000
        `)
        .bind(...bindings),
      db.prepare(`
        SELECT
          table_name,
          COUNT(*) AS count,
          MAX(last_checked_at) AS latest_check
        FROM d1_stale_records
        GROUP BY table_name
        ORDER BY table_name ASC
      `),
    ]);

    const rows = (rowsRes?.results || []).map((r: any) => {
      let parsedSnapshot = null;
      if (typeof r.record_snapshot === "string" && r.record_snapshot.trim()) {
        try {
          parsedSnapshot = JSON.parse(r.record_snapshot);
        } catch {
          parsedSnapshot = r.record_snapshot;
        }
      }
      return {
        ...r,
        table_label: MANAGED_D1_TABLES[r.table_name]?.label || r.table_name,
        snapshot: parsedSnapshot,
      };
    });

    const tableCounts: { table_name: string; table_label: string; count: number }[] = [];
    let totalStale = 0;
    let lastCheckedAt: string | null = null;

    for (const c of countsRes?.results || []) {
      const count = Number(c.count ?? 0);
      totalStale += count;
      if (
        c.latest_check &&
        (!lastCheckedAt || String(c.latest_check) > lastCheckedAt)
      ) {
        lastCheckedAt = String(c.latest_check);
      }
      tableCounts.push({
        table_name: String(c.table_name),
        table_label:
          MANAGED_D1_TABLES[String(c.table_name)]?.label ||
          String(c.table_name),
        count,
      });
    }

    return NextResponse.json(
      {
        success: true,
        data: rows,
        summary: {
          total_stale: totalStale,
          affected_tables: tableCounts.length,
          last_checked_at: lastCheckedAt,
          tables: tableCounts,
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
          "X-Hiilbox-Source": "D1-Edge",
        },
      }
    );
  }

  // =========================================================================
  // 2. POST d1-stale-records/delete (Single, Multi-Table Bulk, or Whole Table)
  // =========================================================================
  if (method === "POST" && backendPath === "d1-stale-records/delete") {
    const body = (await req.json().catch(() => ({}))) as {
      items?: { table_name: string; record_id: string }[];
      table_name?: string;
      delete_all_in_table?: boolean;
    };

    let targets: { table_name: string; record_id: string }[] = [];

    if (body.delete_all_in_table && body.table_name) {
      if (!MANAGED_D1_TABLES[body.table_name]) {
        return NextResponse.json(
          { success: false, message: "Unsupported table name." },
          { status: 400 }
        );
      }
      const existing = await db
        .prepare(
          "SELECT table_name, record_id FROM d1_stale_records WHERE table_name = ?"
        )
        .bind(body.table_name)
        .all();
      targets = (existing?.results || []).map((r: any) => ({
        table_name: String(r.table_name),
        record_id: String(r.record_id),
      }));
    } else if (Array.isArray(body.items)) {
      targets = body.items
        .map((item) => ({
          table_name: String(item?.table_name ?? "").trim(),
          record_id: String(item?.record_id ?? "").trim(),
        }))
        .filter(
          (item) =>
            Boolean(MANAGED_D1_TABLES[item.table_name]) &&
            Boolean(item.record_id)
        );
    }

    if (targets.length === 0) {
      return NextResponse.json(
        { success: false, message: "No valid stale records selected." },
        { status: 400 }
      );
    }

    const statements: any[] = [];

    for (const target of targets) {
      const meta = MANAGED_D1_TABLES[target.table_name];
      if (!meta) continue;

      const numericId = Number(target.record_id);
      const isIntId = Number.isSafeInteger(numericId);

      // Delete from actual D1 table
      statements.push(
        db
          .prepare(
            `DELETE FROM ${target.table_name} WHERE CAST(${meta.pk} AS TEXT) = ?`
          )
          .bind(target.record_id)
      );

      // Cascade derived meta tables if deleting a donor or fundraiser
      if (target.table_name === "donors" && isIntId) {
        statements.push(
          db
            .prepare("DELETE FROM donor_meta WHERE donor_id = ?")
            .bind(numericId)
        );
      } else if (target.table_name === "fundraisers" && isIntId) {
        statements.push(
          db
            .prepare("DELETE FROM fundraiser_meta WHERE fundraiser_id = ?")
            .bind(numericId)
        );
      }

      // Remove from stale report table
      statements.push(
        db
          .prepare(
            "DELETE FROM d1_stale_records WHERE table_name = ? AND record_id = ?"
          )
          .bind(target.table_name, target.record_id)
      );
    }

    for (let i = 0; i < statements.length; i += 50) {
      await db.batch(statements.slice(i, i + 50));
    }

    return NextResponse.json({
      success: true,
      deleted_count: targets.length,
      message: `Deleted ${targets.length} stale record${targets.length === 1 ? "" : "s"} from D1.`,
    });
  }

  // =========================================================================
  // 3. POST d1-stale-records/dismiss (Remove from report without deleting row)
  // =========================================================================
  if (method === "POST" && backendPath === "d1-stale-records/dismiss") {
    const body = (await req.json().catch(() => ({}))) as {
      items?: { table_name: string; record_id: string }[];
    };

    const targets = (Array.isArray(body.items) ? body.items : [])
      .map((item) => ({
        table_name: String(item?.table_name ?? "").trim(),
        record_id: String(item?.record_id ?? "").trim(),
      }))
      .filter(
        (item) =>
          Boolean(MANAGED_D1_TABLES[item.table_name]) && Boolean(item.record_id)
      );

    if (targets.length === 0) {
      return NextResponse.json(
        { success: false, message: "No records selected to dismiss." },
        { status: 400 }
      );
    }

    const stmts = targets.map((t) =>
      db
        .prepare(
          "DELETE FROM d1_stale_records WHERE table_name = ? AND record_id = ?"
        )
        .bind(t.table_name, t.record_id)
    );

    for (let i = 0; i < stmts.length; i += 50) {
      await db.batch(stmts.slice(i, i + 50));
    }

    return NextResponse.json({
      success: true,
      dismissed_count: targets.length,
      message: `Dismissed ${targets.length} report entr${targets.length === 1 ? "y" : "ies"}.`,
    });
  }

  // =========================================================================
  // 4. POST d1-stale-records/verify (Live Check Against WordPress REST API)
  // =========================================================================
  if (method === "POST" && backendPath === "d1-stale-records/verify") {
    const body = (await req.json().catch(() => ({}))) as {
      items?: { table_name: string; record_id: string }[];
    };

    const items = (Array.isArray(body.items) ? body.items : [])
      .slice(0, 25)
      .map((item) => ({
        table_name: String(item?.table_name ?? "").trim(),
        record_id: String(item?.record_id ?? "").trim(),
      }))
      .filter(
        (item) =>
          Boolean(MANAGED_D1_TABLES[item.table_name]) && Boolean(item.record_id)
      );

    if (items.length === 0) {
      return NextResponse.json(
        { success: false, message: "No records provided for verification." },
        { status: 400 }
      );
    }

    const apiKey =
      process.env.GROWFUND_CLIENT_API_KEY ||
      process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
      "";

    let wpHeaders: Record<string, string> = {
      Accept: "application/json",
      Authorization: userAuthorization,
      ...(apiKey ? { "X-API-Key": apiKey } : {}),
    };

    try {
      const sysToken = await getSystemToken(req.nextUrl.origin, {
        kvOverride: kv,
      });
      wpHeaders = {
        Accept: "application/json",
        Authorization: `Bearer ${sysToken}`,
        ...(apiKey ? { "X-API-Key": apiKey } : {}),
      };
    } catch {
      // Fall back to admin user JWT header
    }

    const results: Record<
      string,
      {
        state: "missing_in_wp" | "exists_in_wp" | "manual_check";
        detail: string;
      }
    > = {};

    await Promise.all(
      items.map(async (item) => {
        const key = `${item.table_name}:${item.record_id}`;
        const meta = MANAGED_D1_TABLES[item.table_name];

        if (meta?.directWpPath) {
          const { response, data } = await growfundJson(
            `${apiBase}/${meta.directWpPath(item.record_id)}`,
            { method: "GET", headers: wpHeaders },
            8_000
          );

          if (response.status === 404 || response.status === 400) {
            results[key] = {
              state: "missing_in_wp",
              detail: "Confirmed deleted in WordPress",
            };
            return;
          }

          if (response.ok && data?.success !== false) {
            const payload = data?.data ?? data;
            const wpStatus =
              payload?.status ?? payload?.kyc_status ?? "active";
            results[key] = {
              state: "exists_in_wp",
              detail: `Found in WordPress (status: ${String(wpStatus)})`,
            };
            return;
          }

          const msg = String(data?.message ?? "").toLowerCase();
          if (msg.includes("not found") || msg.includes("failed to find")) {
            results[key] = {
              state: "missing_in_wp",
              detail: "Confirmed deleted in WordPress",
            };
            return;
          }

          results[key] = {
            state: "manual_check",
            detail: `WP returned HTTP ${response.status}`,
          };
          return;
        }

        if (meta?.searchWpPath) {
          const spec = meta.searchWpPath(item.record_id);
          const { response, data } = await growfundJson(
            `${apiBase}/${spec.path}`,
            { method: "GET", headers: wpHeaders },
            8_000
          );

          if (response.ok) {
            const rows = extractWpArray(data);
            const found = rows.find(
              (r: any) =>
                String(
                  r?.[spec.idField] ?? r?.withdrawal_request_id ?? ""
                ) === item.record_id
            );
            results[key] = found
              ? {
                  state: "exists_in_wp",
                  detail: "Found in WordPress",
                }
              : {
                  state: "missing_in_wp",
                  detail: "Confirmed deleted in WordPress",
                };
            return;
          }
        }

        results[key] = {
          state: "manual_check",
          detail: "No single-ID WP endpoint; inspect snapshot",
        };
      })
    );

    return NextResponse.json({
      success: true,
      results,
    });
  }

  return NextResponse.json(
    { success: false, message: "Unsupported stale-records action." },
    { status: 404 }
  );
}