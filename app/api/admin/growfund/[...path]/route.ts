console.log("📂 ROUTE.TS MODULE LOADED SUCCESSFULLY");
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { dashboardRole } from "@/lib/dashboard/roles";
import { NextRequest, NextResponse } from "next/server";
import { apiBase, growfundJson, requireUser } from "@/app/api/dashboard/campaigns/_server";

const ALLOWED = [
  /^campaigns(?:\/|$)/,
  /^campaign(?:\/|$)/,
  /^donations(?:\/|$)/,
  /^donation(?:\/|$)/,
  /^donors(?:\/|$)/,
  /^donor(?:\/|$)/,
  /^fundraisers(?:\/|$)/,
  /^fundraiser(?:\/|$)/,
  /^users(?:\/|$)/,
  /^activities(?:\/|$)/,
  /^analytics(?:\/|$)/, 
  /^media(?:\/|$)/,
];

async function proxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
  method: "GET" | "POST" | "DELETE",
) {
const auth = await requireUser(req);
if ("error" in auth) return auth.error;

if (dashboardRole(auth.user) !== "admin") {
  return NextResponse.json(
    {
      success: false,
      message: "Forbidden.",
    },
    { status: 403 }
  );
}

  const { path } = await context.params;
  const backendPath = (path || []).join("/");
  if (!backendPath || !ALLOWED.some((pattern) => pattern.test(backendPath))) {
    return NextResponse.json({ success: false, message: "Unsupported admin endpoint." }, { status: 404 });
  }
  // =========================================================
  // D1 INTERCEPT: ADMIN DONATION DETAIL
  // =========================================================

  const donationDetailMatch =
    backendPath.match(/^donations\/(\d+)$/);

  if (method === "GET" && donationDetailMatch) {
    try {
      const { env } = await getCloudflareContext({
        async: true,
      });

      const db = (env as any).growfund_db;

      const donationId = Number(donationDetailMatch[1]);

      if (db && Number.isSafeInteger(donationId) && donationId > 0) {
        const row = await db
          .prepare(`
            SELECT
              d.*,
              c.title AS joined_campaign_title,
              c.images AS joined_campaign_images
            FROM donations d
            LEFT JOIN campaigns c
              ON d.campaign_id = c.id
            WHERE d.id = ?
            LIMIT 1
          `)
          .bind(donationId)
          .first();

        if (row) {
          const safeParse = (value: any) => {
            if (!value || typeof value !== "string") {
              return value ?? null;
            }

            try {
              return JSON.parse(value);
            } catch {
              return value;
            }
          };

          const parsedCampaign = safeParse(row.campaign);
          const joinedImages = safeParse(
            row.joined_campaign_images
          );

          const campaign =
            parsedCampaign &&
            typeof parsedCampaign === "object"
              ? parsedCampaign
              : row.campaign_id
                ? {
                    id: row.campaign_id,
                    title: row.joined_campaign_title,
                    images: Array.isArray(joinedImages)
                      ? joinedImages
                      : [],
                  }
                : null;

          const donation = {
            ...row,
            campaign,
            donor: safeParse(row.donor),
            fund: safeParse(row.fund),
            payment_method: safeParse(row.payment_method),
            is_anonymous: Boolean(row.is_anonymous),
            is_manual: Boolean(row.is_manual),
          };

          return NextResponse.json(
            {
              success: true,
              data: donation,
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
      }
    } catch (error) {
      console.error(
        "D1 DONATION DETAIL FAILED, FALLING BACK TO WP:",
        error
      );
    }
  }
 // ==========================================
  // ⚡ D1 DATABASE INTERCEPT: ADMIN CAMPAIGNS
  // ==========================================
  if (method === "GET" && backendPath === "campaigns") {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const sp = req.nextUrl.searchParams;
        const page = Math.max(1, Number(sp.get("page") || 1));
        const perPage = Math.min(1000, Math.max(1, Number(sp.get("per_page") || 100)));
        const offset = (page - 1) * perPage;

        const status = sp.get("status")?.trim().toLowerCase();
        const search = sp.get("search")?.trim();
        const fundraiserId = Number(sp.get("fundraiser_id") || 0);
        const startDate = sp.get("start_date")?.trim();
        const endDate = sp.get("end_date")?.trim();

        const conditions: string[] = [];
        const bindings: any[] = [];

        if (status && status !== "all") {
          if (status === "trash" || status === "trashed") {
            conditions.push(`LOWER(COALESCE(status, '')) IN ('trash', 'trashed')`);
          } else {
            conditions.push(`LOWER(COALESCE(status, '')) = ?`);
            bindings.push(status);
          }
        } else {
          conditions.push(`LOWER(COALESCE(status, '')) NOT IN ('trash', 'trashed')`);
        }

        if (fundraiserId > 0) {
          conditions.push(`CAST(COALESCE(
            NULLIF(json_extract(fundraiser, '$.id'), ''),
            NULLIF(json_extract(author, '$.id'), '')
          ) AS INTEGER) = ?`);
          bindings.push(fundraiserId);
        }

        if (search) {
          const like = `%${search}%`;
          conditions.push(`(CAST(id AS TEXT) LIKE ? OR COALESCE(title, '') LIKE ? OR COALESCE(slug, '') LIKE ?)`);
          bindings.push(like, like, like);
        }

        if (startDate) {
          conditions.push(`start_date IS NOT NULL AND TRIM(start_date) != '' AND DATE(start_date) >= DATE(?)`);
          bindings.push(startDate);
        }
        if (endDate) {
          conditions.push(`start_date IS NOT NULL AND TRIM(start_date) != '' AND DATE(start_date) <= DATE(?)`);
          bindings.push(endDate);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

        const countRow = await db
          .prepare(`SELECT COUNT(*) as total FROM campaigns ${whereClause}`)
          .bind(...bindings)
          .first();

        const total = Number(countRow?.total || 0);

        const { results } = await db
          .prepare(`SELECT * FROM campaigns ${whereClause} ORDER BY id DESC LIMIT ? OFFSET ?`)
          .bind(...bindings, perPage, offset)
          .all();

        const safeParse = (val: any) => {
          if (!val || typeof val !== "string") return val ?? null;
          try {
            return JSON.parse(val);
          } catch {
            return val;
          }
        };

        const hydrated = (results || []).map((row: any) => ({
          ...row,
          images: safeParse(row.images) ?? [],
          author: safeParse(row.author),
          fundraiser: safeParse(row.fundraiser),
        }));

        const pageMeta = {
          page,
          current_page: page,
          per_page: perPage,
          total,
          total_pages: Math.max(1, Math.ceil(total / perPage)),
          last_page: Math.max(1, Math.ceil(total / perPage)),
        };

        console.log("📂 SUCCESS - D1 CAMPAIGNS INTERCEPT", { count: hydrated.length, total });

        return NextResponse.json(
          {
            success: true,
            data: hydrated,
            total,
            pagination: pageMeta,
            paginated: pageMeta,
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
    } catch (error) {
      console.error("🔥 D1 CAMPAIGNS INTERCEPT CRASHED:", error);
    }
  }

  // ==========================================
  // ⚡ D1 DATABASE INTERCEPT: ADMIN DONATIONS
  // ==========================================
  if (method === "GET" && backendPath === "donations/paginated") {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const sp = req.nextUrl.searchParams;
        const page = Math.max(1, Number(sp.get("page") || 1));
        const perPage = Math.min(1000, Math.max(1, Number(sp.get("per_page") || 10)));
        const offset = (page - 1) * perPage;

        const statusRaw = sp.get("status")?.trim().toLowerCase() || "";
        const campaignId = sp.get("campaign_id")?.trim();
        const campaignIdsRaw = sp.get("campaign_ids")?.trim();
        const userId = Number(sp.get("user_id") || sp.get("donor_id") || 0);
        const donorEmailParam = sp.get("donor_email")?.trim().toLowerCase() || "";
        const search = sp.get("search")?.trim();
        const startDate = sp.get("start_date")?.trim();
        const endDate = sp.get("end_date")?.trim();

        const conditions: string[] = [];
        const bindings: any[] = [];

        if (statusRaw && statusRaw !== "all") {
          const requestedStatuses = statusRaw
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);

          if (
            requestedStatuses.length === 1 &&
            (requestedStatuses[0] === "trash" || requestedStatuses[0] === "trashed")
          ) {
            conditions.push(`LOWER(COALESCE(d.status, '')) IN ('trash', 'trashed')`);
          } else {
            // Expand "completed" to all paid/completed equivalents while keeping "pending" or others intact
            const expanded = new Set<string>();
            for (const st of requestedStatuses) {
              if (st === "completed") {
                for (const c of [
                  "completed",
                  "complete",
                  "paid",
                  "approved",
                  "success",
                  "successful",
                ]) {
                  expanded.add(c);
                }
              } else if (st !== "trash" && st !== "trashed") {
                expanded.add(st);
              }
            }

            const statusList = Array.from(expanded);
            if (statusList.length > 0) {
              const placeholders = statusList.map(() => "?").join(",");
              conditions.push(`
                LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed')
                AND (
                  LOWER(COALESCE(d.status, '')) IN (${placeholders})
                  OR LOWER(COALESCE(d.payment_status, '')) IN (${placeholders})
                )
              `);
              bindings.push(...statusList, ...statusList);
            } else {
              conditions.push(`LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed')`);
            }
          }
        } else {
          conditions.push(`LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed')`);
        }

        if (campaignIdsRaw) {
          const ids = campaignIdsRaw
            .split(",")
            .map((v) => Number(v.trim()))
            .filter((n) => Number.isFinite(n) && n > 0);
          if (ids.length > 0) {
            conditions.push(`d.campaign_id IN (${ids.map(() => "?").join(",")})`);
            bindings.push(...ids);
          } else {
            conditions.push(`1 = 0`);
          }
        } else if (campaignId && Number(campaignId) > 0) {
          conditions.push(`d.campaign_id = ?`);
          bindings.push(Number(campaignId));
        }

        // Match donor by ID OR guest email address
        if (userId > 0 || donorEmailParam) {
          const donorOrParts: string[] = [];

          if (userId > 0) {
          donorOrParts.push(`
            CAST(COALESCE(
              NULLIF(json_extract(d.donor, '$.id'), ''),
              NULLIF(json_extract(d.donor, '$.ID'), ''),
              NULLIF(json_extract(d.donor, '$.user_id'), '')
            ) AS INTEGER) = ?
          `);
          bindings.push(userId); // Only 1 binding needed instead of 2!
        }

          if (donorEmailParam) {
            donorOrParts.push(`
              LOWER(TRIM(COALESCE(
                NULLIF(json_extract(d.donor, '$.email'), ''),
                NULLIF(json_extract(d.donor, '$.user_email'), '')
              ))) = ?
            `);
            bindings.push(donorEmailParam);
          }

          conditions.push(`(${donorOrParts.join(" OR ")})`);
        }

        if (search) {
          const like = `%${search}%`;
          conditions.push(`(
            CAST(d.id AS TEXT) LIKE ? OR
            COALESCE(d.uid, '') LIKE ? OR
            COALESCE(d.donor, '') LIKE ? OR
            COALESCE(d.campaign, '') LIKE ? OR
            COALESCE(c.title, '') LIKE ?
          )`);
          bindings.push(like, like, like, like, like);
        }

        if (startDate) {
          conditions.push(`DATE(d.created_at) >= DATE(?)`);
          bindings.push(startDate);
        }

        if (endDate) {
          conditions.push(`DATE(d.created_at) <= DATE(?)`);
          bindings.push(endDate);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

        const countRow = await db
          .prepare(`SELECT COUNT(*) as total FROM donations d LEFT JOIN campaigns c ON d.campaign_id = c.id ${whereClause}`)
          .bind(...bindings)
          .first();

        const total = Number(countRow?.total || 0);

        const { results } = await db
          .prepare(`
            SELECT 
              d.*,
              c.title AS joined_campaign_title,
              c.images AS joined_campaign_images
            FROM donations d
            LEFT JOIN campaigns c ON d.campaign_id = c.id
            ${whereClause}
            ORDER BY d.id DESC
            LIMIT ? OFFSET ?
          `)
          .bind(...bindings, perPage, offset)
          .all();

        const safeParse = (val: any) => {
          if (!val || typeof val !== "string") return val ?? null;
          try {
            return JSON.parse(val);
          } catch {
            return val;
          }
        };

        const hydrated = (results || []).map((row: any) => {
          const parsedCampaign = safeParse(row.campaign);
          const joinedImages = safeParse(row.joined_campaign_images);

          const campaignObj =
            parsedCampaign && typeof parsedCampaign === "object"
              ? parsedCampaign
              : row.campaign_id
                ? {
                    id: row.campaign_id,
                    title: row.joined_campaign_title || `Campaign #${row.campaign_id}`,
                    images: Array.isArray(joinedImages) ? joinedImages : [],
                  }
                : null;

          return {
            ...row,
            campaign: campaignObj,
            donor: safeParse(row.donor),
            fund: safeParse(row.fund),
            payment_method: safeParse(row.payment_method),
          };
        });

        const pageMeta = {
          page,
          current_page: page,
          per_page: perPage,
          total,
          total_pages: Math.max(1, Math.ceil(total / perPage)),
          last_page: Math.max(1, Math.ceil(total / perPage)),
        };

        console.log("📂 SUCCESS - D1 DONATIONS INTERCEPT", { count: hydrated.length, total });

        return NextResponse.json(
          {
            success: true,
            data: hydrated,
            total,
            pagination: pageMeta,
            paginated: pageMeta,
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
    } catch (error) {
      console.error("🔥 D1 DONATIONS INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==========================================
  // ⚡ D1 DATABASE INTERCEPT: ADMIN WITHDRAWALS
  // ==========================================
  if (method === "GET" && backendPath === "fundraiser/withdrawal/requests/paginated") {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const sp = req.nextUrl.searchParams;
        const page = Math.max(1, Number(sp.get("page") || 1));
        const perPage = Math.min(200, Math.max(1, Number(sp.get("per_page") || 100)));
        const offset = (page - 1) * perPage;

        const countRow = await db
          .prepare(`SELECT COUNT(*) as total FROM withdrawal_requests`)
          .first();

        const total = Number(countRow?.total || 0);

        const { results } = await db
          .prepare(`
            SELECT 
              w.*,
              f.first_name AS joined_first_name,
              f.last_name AS joined_last_name,
              f.email AS joined_email,
              f.username AS joined_username
            FROM withdrawal_requests w
            LEFT JOIN fundraisers f ON w.fundraiser_id = f.id
            ORDER BY w.id DESC
            LIMIT ? OFFSET ?
          `)
          .bind(perPage, offset)
          .all();

        const safeParse = (val: any) => {
          if (!val || typeof val !== "string") return val ?? null;
          try {
            return JSON.parse(val);
          } catch {
            return val;
          }
        };

        const hydratedRows = (results || []).map((row: any) => {
          const parsedFundraiser = safeParse(row.fundraiser);
          const fundraiserObj =
            parsedFundraiser && typeof parsedFundraiser === "object"
              ? parsedFundraiser
              : row.fundraiser_id
                ? {
                    id: row.fundraiser_id,
                    first_name: row.joined_first_name || "",
                    last_name: row.joined_last_name || "",
                    email: row.joined_email || "",
                    username: row.joined_username || "",
                  }
                : null;

          return {
            ...row,
            withdrawal_request_id: row.id,
            fundraiser: fundraiserObj,
          };
        });

        console.log("📂 SUCCESS - D1 WITHDRAWALS INTERCEPT", { count: hydratedRows.length, total });

        return NextResponse.json(
          {
            success: true,
            data: hydratedRows,
            pagination: {
              page,
              per_page: perPage,
              total,
              total_pages: Math.max(1, Math.ceil(total / perPage)),
            },
          },
          {
            status: 200,
            headers: { "X-Hiilbox-Source": "D1-Edge" },
          }
        );
      }
    } catch (error) {
      console.error("🔥 D1 WITHDRAWALS INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==========================================
  // ⚡ D1 DATABASE INTERCEPT: ADMIN DONORS
  // ==========================================
  if (method === "GET" && backendPath === "donors/paginated") {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const sp = req.nextUrl.searchParams;
        const page = Math.max(1, Number(sp.get("page") || 1));
        const perPage = Math.min(1000, Math.max(1, Number(sp.get("per_page") || 100)));
        const offset = (page - 1) * perPage;

        const status = sp.get("status")?.trim().toLowerCase();
        const search = sp.get("search")?.trim();
        const startDate = sp.get("start_date")?.trim();
        const endDate = sp.get("end_date")?.trim();

        const conditions: string[] = [];
        const bindings: any[] = [];

        if (status && status !== "all") {
          if (status === "trash" || status === "trashed") {
            conditions.push(`LOWER(COALESCE(status, 'active')) IN ('trash', 'trashed')`);
          } else {
            conditions.push(`LOWER(COALESCE(status, 'active')) = ?`);
            bindings.push(status);
          }
        } else {
          conditions.push(`LOWER(COALESCE(status, 'active')) NOT IN ('trash', 'trashed')`);
        }

        if (search) {
          const like = `%${search}%`;
          conditions.push(`(
            CAST(id AS TEXT) LIKE ? OR
            COALESCE(first_name, '') LIKE ? OR
            COALESCE(last_name, '') LIKE ? OR
            COALESCE(email, '') LIKE ? OR
            COALESCE(username, '') LIKE ? OR
            COALESCE(phone, '') LIKE ?
          )`);
          bindings.push(like, like, like, like, like, like);
        }

        if (startDate) {
          conditions.push(`DATE(joined_at) >= DATE(?)`);
          bindings.push(startDate);
        }
        if (endDate) {
          conditions.push(`DATE(joined_at) <= DATE(?)`);
          bindings.push(endDate);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

        const countRow = await db
          .prepare(`SELECT COUNT(*) as total FROM donors ${whereClause}`)
          .bind(...bindings)
          .first();

        const total = Number(countRow?.total || 0);

        const { results } = await db
          .prepare(`SELECT * FROM donors ${whereClause} ORDER BY id DESC LIMIT ? OFFSET ?`)
          .bind(...bindings, perPage, offset)
          .all();

        const safeParse = (val: any) => {
          if (!val || typeof val !== "string") return val ?? null;
          try {
            return JSON.parse(val);
          } catch {
            return val;
          }
        };

        const hydrated = (results || []).map((row: any) => ({
          ...row,
          image: safeParse(row.image),
          billing_address: safeParse(row.billing_address),
        }));

        const pageMeta = {
          page,
          current_page: page,
          per_page: perPage,
          total,
          total_pages: Math.max(1, Math.ceil(total / perPage)),
          last_page: Math.max(1, Math.ceil(total / perPage)),
        };

        console.log("📂 SUCCESS - D1 DONORS INTERCEPT", { count: hydrated.length, total });

        return NextResponse.json(
          {
            success: true,
            data: hydrated,
            total,
            pagination: pageMeta,
            paginated: pageMeta,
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
    } catch (error) {
      console.error("🔥 D1 DONORS INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==========================================
  // ⚡ D1 DATABASE INTERCEPT: ADMIN FUNDRAISERS
  // ==========================================
  if (method === "GET" && backendPath === "fundraisers/paginated") {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const sp = req.nextUrl.searchParams;
        const page = Math.max(1, Number(sp.get("page") || 1));
        const perPage = Math.min(1000, Math.max(1, Number(sp.get("per_page") || 100)));
        const offset = (page - 1) * perPage;

        const status = sp.get("status")?.trim().toLowerCase();
        const search = sp.get("search")?.trim();
        const startDate = sp.get("start_date")?.trim();
        const endDate = sp.get("end_date")?.trim();

        const conditions: string[] = [];
        const bindings: any[] = [];

        if (status && status !== "all") {
          const statusGroups: Record<string, string[]> = {
            pending: ["pending", "review", "submitted", "inactive"],
            approved: ["approved", "active"],
            declined: ["inactive", "declined", "rejected", "denied"],
            trash: ["trash", "trashed"],
          };

          const allowed = statusGroups[status] ?? [status];
          const placeholders = allowed.map(() => "?").join(",");
          conditions.push(`LOWER(COALESCE(status, 'pending')) IN (${placeholders})`);
          bindings.push(...allowed);
        } else {
          conditions.push(`LOWER(COALESCE(status, 'pending')) NOT IN ('trash', 'trashed')`);
        }

        if (search) {
          const like = `%${search}%`;
          conditions.push(`(
            CAST(id AS TEXT) LIKE ? OR
            COALESCE(first_name, '') LIKE ? OR
            COALESCE(last_name, '') LIKE ? OR
            COALESCE(email, '') LIKE ? OR
            COALESCE(username, '') LIKE ? OR
            COALESCE(phone, '') LIKE ?
          )`);
          bindings.push(like, like, like, like, like, like);
        }

        if (startDate) {
          conditions.push(`DATE(joined_at) >= DATE(?)`);
          bindings.push(startDate);
        }
        if (endDate) {
          conditions.push(`DATE(joined_at) <= DATE(?)`);
          bindings.push(endDate);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

        const countRow = await db
          .prepare(`SELECT COUNT(*) as total FROM fundraisers ${whereClause}`)
          .bind(...bindings)
          .first();

        const total = Number(countRow?.total || 0);

        const { results } = await db
          .prepare(`SELECT * FROM fundraisers ${whereClause} ORDER BY id DESC LIMIT ? OFFSET ?`)
          .bind(...bindings, perPage, offset)
          .all();

        const safeParse = (val: any) => {
          if (!val || typeof val !== "string") return val ?? null;
          try {
            return JSON.parse(val);
          } catch {
            return val;
          }
        };

        const hydratedRows = (results || []).map((row: any) => ({
          ...row,
          image: safeParse(row.image),
          decline_reason: safeParse(row.decline_reason),
        }));

        const pageMeta = {
          page,
          current_page: page,
          per_page: perPage,
          total,
          total_pages: Math.max(1, Math.ceil(total / perPage)),
          last_page: Math.max(1, Math.ceil(total / perPage)),
        };
        
        console.log("📂 SUCCESS - D1 FUNDRAISERS INTERCEPT", { count: hydratedRows.length, total });

        return NextResponse.json(
          {
            success: true,
            data: hydratedRows,
            total,
            pagination: pageMeta,
            paginated: pageMeta,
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
    } catch (error) {
      console.error("🔥 D1 FUNDRAISERS INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==============================================================
  // ⚡ D1 DATABASE INTERCEPT: PERSON OVERVIEW (FUNDRAISER & DONOR)
  // ==============================================================
  const overviewMatch = backendPath.match(/^(fundraiser|donor)\/(\d+)\/overview$/);
  if (method === "GET" && overviewMatch) {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const kind = overviewMatch[1] as "fundraiser" | "donor";
        const personId = Number(overviewMatch[2]);

        const safeParse = (val: any) => {
          if (!val || typeof val !== "string") return val ?? null;
          try {
            return JSON.parse(val);
          } catch {
            return val;
          }
        };

        const tableName = kind === "fundraiser" ? "fundraisers" : "donors";
        let personRow = await db
          .prepare(`SELECT * FROM ${tableName} WHERE id = ? LIMIT 1`)
          .bind(personId)
          .first();

        // Fallback to users table if the user hasn't been synced into fundraisers/donors yet
        if (!personRow) {
          const userRow = await db
            .prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
            .bind(personId)
            .first();

          if (userRow) {
            const parts = String(userRow.name || "").trim().split(/\s+/);
            personRow = {
              id: userRow.id,
              username: userRow.username,
              email: userRow.email,
              first_name: parts[0] || "",
              last_name: parts.slice(1).join(" ") || "",
              display_name: userRow.name || "",
              joined_at: userRow.registered_date || null,
            };
          }
        }

        if (personRow) {
          const hydratedPerson = {
            ...personRow,
            image: safeParse(personRow.image),
            billing_address: safeParse(personRow.billing_address),
            decline_reason: safeParse(personRow.decline_reason),
          };

          const metaTable = kind === "fundraiser" ? "fundraiser_meta" : "donor_meta";
          const idCol = kind === "fundraiser" ? "fundraiser_id" : "donor_id";

          const { results: metaRows } = await db
            .prepare(`SELECT key, value FROM ${metaTable} WHERE ${idCol} = ?`)
            .bind(personId)
            .all();

          const metaMap: Record<string, string> = {};
          for (const m of metaRows || []) {
            if (m?.key) metaMap[String(m.key)] = String(m.value ?? "0");
          }

          const kpis =
            kind === "fundraiser"
              ? {
                  total_raised: Number(metaMap.total_raised ?? 0),
                  average_donation: Number(metaMap.average_donation ?? 0),
                  total_campaigns: Number(metaMap.total_campaigns ?? 0),
                  donations_received: Number(metaMap.donations_received ?? 0),
                }
              : {
                  total_donated: Number(metaMap.total_donated ?? 0),
                  total_given: Number(metaMap.total_donated ?? 0),
                  average_donation: Number(metaMap.average_donation ?? 0),
                  donated_campaigns: Number(metaMap.donated_campaigns ?? 0),
                  total_donations: Number(metaMap.total_donations ?? 0),
                };

          console.log(`📂 SUCCESS - D1 ${kind.toUpperCase()} OVERVIEW INTERCEPT`, { id: personId, kpis });

          return NextResponse.json(
            {
              success: true,
              data: {
                ...hydratedPerson,
                [kind]: hydratedPerson,
                meta: metaMap,
                ...kpis,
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
      }
    } catch (error) {
      console.error("🔥 D1 OVERVIEW INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==============================================================
  // ⚡ D1 DATABASE INTERCEPT: ADMIN ACTIVITIES (FUNDRAISER & DONOR)
  // ==============================================================
  const personActivitiesMatch = backendPath.match(/^(fundraiser|donor)\/(\d+)\/activities$/);
 if (
  method === "GET" &&
  (
    backendPath === "activities/paginated" ||
    Boolean(personActivitiesMatch) ||
    (
      backendPath === "donation/activities" &&
      /^\d+$/.test(
        req.nextUrl.searchParams.get("donation_id") || ""
      ) &&
      Number(req.nextUrl.searchParams.get("donation_id")) > 0
    )
  )
) {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const sp = req.nextUrl.searchParams;
        const page = Math.max(1, Number(sp.get("page") || 1));
        const perPage = Math.min(200, Math.max(1, Number(sp.get("per_page") || 20)));
        const offset = (page - 1) * perPage;

        const safeParse = (val: any) => {
          if (!val || typeof val !== "string") return val ?? null;
          try {
            return JSON.parse(val);
          } catch {
            return val;
          }
        };

        const conditions: string[] = [];
        const bindings: any[] = [];
const donationId = Number(
  sp.get("donation_id") || 0
);

if (
  Number.isSafeInteger(donationId) &&
  donationId > 0
) {
  conditions.push("a.donation_id = ?");
  bindings.push(donationId);
} else if (backendPath === "donation/activities") {
  conditions.push("1 = 0");
}
        let campaignIdsRaw = sp.get("campaign_ids")?.trim() || "";
        let donorUserId = Number(sp.get("user_id") || 0);
        let donorEmailParam = sp.get("donor_email")?.trim().toLowerCase() || "";
        const typeFilter = sp.get("type")?.trim();

        // If called via fundraiser/:id/activities or donor/:id/activities
        if (personActivitiesMatch) {
          const kind = personActivitiesMatch[1];
          const targetId = Number(personActivitiesMatch[2]);

          if (kind === "donor") {
            donorUserId = targetId;
            if (!donorEmailParam) {
              const donorRow = await db
                .prepare(`SELECT email FROM donors WHERE id = ? LIMIT 1`)
                .bind(targetId)
                .first();
              if (donorRow?.email) {
                donorEmailParam = String(donorRow.email).trim().toLowerCase();
              }
            }
          } else {
            const { results: ownedCampaigns } = await db
              .prepare(`
                SELECT id FROM campaigns
                WHERE LOWER(COALESCE(status, '')) NOT IN ('trash', 'trashed')
                  AND CAST(COALESCE(
                    NULLIF(json_extract(fundraiser, '$.id'), ''),
                    NULLIF(json_extract(author, '$.id'), '')
                  ) AS INTEGER) = ?
              `)
              .bind(targetId)
              .all();

            const ids = (ownedCampaigns || []).map((c: any) => Number(c.id)).filter(Boolean);
            campaignIdsRaw = ids.length > 0 ? ids.join(",") : "-1";
          }
        }

        if (campaignIdsRaw) {
          const ids = campaignIdsRaw
            .split(",")
            .map((v) => Number(v.trim()))
            .filter((n) => Number.isFinite(n) && n > 0);

          if (ids.length > 0) {
            conditions.push(`a.campaign_id IN (${ids.map(() => "?").join(",")})`);
            bindings.push(...ids);
          } else {
            conditions.push(`1 = 0`);
          }
        }

        if (donorUserId > 0 || donorEmailParam) {
          const donorActParts: string[] = [];
          if (donorUserId > 0) {
          donorActParts.push(`a.user_id = ?`);
          donorActParts.push(`
            CAST(COALESCE(
              NULLIF(json_extract(d.donor, '$.id'), ''),
              NULLIF(json_extract(d.donor, '$.ID'), ''),
              NULLIF(json_extract(d.donor, '$.user_id'), '')
            ) AS INTEGER) = ?
          `);
          bindings.push(donorUserId, donorUserId);
        }
          if (donorEmailParam) {
            donorActParts.push(`
              LOWER(TRIM(COALESCE(
                NULLIF(json_extract(d.donor, '$.email'), ''),
                NULLIF(json_extract(d.donor, '$.user_email'), '')
              ))) = ?
            `);
            bindings.push(donorEmailParam);
          }

          conditions.push(`(${donorActParts.join(" OR ")})`);
          conditions.push(`LOWER(COALESCE(a.type, '')) IN (
            'donation-created',
            'donation-completed',
            'donation-cancelled',
            'donation-failed'
          )`);
        }

        if (typeFilter && typeFilter !== "all") {
          conditions.push(`LOWER(COALESCE(a.type, '')) = ?`);
          bindings.push(typeFilter.toLowerCase());
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

        const countRow = await db
          .prepare(`
            SELECT COUNT(*) as total
            FROM activities a
            LEFT JOIN donations d ON a.donation_id = d.id
            ${whereClause}
          `)
          .bind(...bindings)
          .first();

        const total = Number(countRow?.total || 0);

        const { results } = await db
          .prepare(`
            SELECT
              a.*,
              c.title AS campaign_title,
              c.slug AS campaign_slug
            FROM activities a
            LEFT JOIN donations d ON a.donation_id = d.id
            LEFT JOIN campaigns c ON a.campaign_id = c.id
            ${whereClause}
            ORDER BY datetime(a.created_at) DESC, a.id DESC
            LIMIT ? OFFSET ?
          `)
          .bind(...bindings, perPage, offset)
          .all();

        const hydrated = (results || []).map((row: any) => ({
          ...row,
          data: safeParse(row.data),
          meta: safeParse(row.meta),
          campaign_title: row.campaign_title || null,
        }));

        const pageMeta = {
          page,
          current_page: page,
          per_page: perPage,
          count: hydrated.length,
          total,
          overall: total,
          total_pages: Math.max(1, Math.ceil(total / perPage)),
          last_page: Math.max(1, Math.ceil(total / perPage)),
          has_more: page * perPage < total,
        };

        console.log("📂 SUCCESS - D1 ACTIVITIES INTERCEPT", { count: hydrated.length, total });

        return NextResponse.json(
          {
            success: true,
            data: hydrated,
            ...pageMeta,
            pagination: pageMeta,
            paginated: pageMeta,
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
    } catch (error) {
      console.error("🔥 D1 ACTIVITIES INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==========================================
  // ⚡ D1 DATABASE INTERCEPT: ADMIN USERS
  // ==========================================
  if (method === "GET" && backendPath === "users/paginated") {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const sp = req.nextUrl.searchParams;
        const page = Math.max(1, Number(sp.get("page") || 1));
        const perPage = Math.min(1000, Math.max(1, Number(sp.get("per_page") || 10)));
        const offset = (page - 1) * perPage;

        // AdminUserManager.tsx uses "roles[]"
        const roleParam = sp.getAll("roles[]")[0] || sp.get("role") || "";
        const startDate = sp.get("start_date")?.trim();
        const endDate = sp.get("end_date")?.trim();
        
        // Map WP sort fields to D1 schema columns
        const orderbyRaw = sp.get("orderby")?.trim().toLowerCase() || "user_registered";
        const order = sp.get("order")?.trim().toUpperCase() === "ASC" ? "ASC" : "DESC";

        const orderMap: Record<string, string> = {
          "id": "id",
          "user_login": "username",
          "display_name": "name",
          "user_email": "email",
          "user_registered": "registered_date"
        };
        const orderColumn = orderMap[orderbyRaw] || "registered_date";

        const conditions: string[] = [];
        const bindings: any[] = [];

        if (roleParam && roleParam !== "all") {
          conditions.push(`LOWER(COALESCE(role, '')) = ?`);
          bindings.push(roleParam.toLowerCase());
        }

        if (startDate) {
          conditions.push(`DATE(registered_date) >= DATE(?)`);
          bindings.push(startDate);
        }

        if (endDate) {
          conditions.push(`DATE(registered_date) <= DATE(?)`);
          bindings.push(endDate);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

        const countRow = await db
          .prepare(`SELECT COUNT(*) as total FROM users ${whereClause}`)
          .bind(...bindings)
          .first();

        const total = Number(countRow?.total || 0);

        const { results } = await db
          .prepare(`SELECT * FROM users ${whereClause} ORDER BY ${orderColumn} ${order} LIMIT ? OFFSET ?`)
          .bind(...bindings, perPage, offset)
          .all();

        const pageMeta = {
          page,
          current_page: page,
          per_page: perPage,
          count: results?.length || 0,
          total,
          overall: total,
          total_pages: Math.max(1, Math.ceil(total / perPage)),
          last_page: Math.max(1, Math.ceil(total / perPage)),
          has_more: page * perPage < total
        };

        console.log("📂 SUCCESS - D1 USERS INTERCEPT", { count: pageMeta.count, total });

        return NextResponse.json(
          {
            success: true,
            data: results || [],
            ...pageMeta, // Spreads count, total, overall, current_page, per_page, has_more for the component
            pagination: pageMeta,
            paginated: pageMeta,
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
    } catch (error) {
      console.error("🔥 D1 USERS INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==========================================
  // ⚡ D1 DATABASE INTERCEPT: ADMIN KYC
  // ==========================================
  if (method === "GET" && backendPath === "fundraiser/kyc/paginated") {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const sp = req.nextUrl.searchParams;
        const page = Math.max(1, Number(sp.get("page") || 1));
        const perPage = Math.min(1000, Math.max(1, Number(sp.get("per_page") || 100)));
        const offset = (page - 1) * perPage;

        const kycStatus = sp.get("kyc_status")?.trim().toLowerCase();
        const growfundStatus = sp.get("growfund_status")?.trim().toLowerCase();
        const startDate = sp.get("start_date")?.trim();
        const endDate = sp.get("end_date")?.trim();

        const conditions: string[] = [];
        const bindings: any[] = [];

        if (kycStatus && kycStatus !== "all") {
          conditions.push(`LOWER(COALESCE(kyc_status, '')) = ?`);
          bindings.push(kycStatus);
        }

        if (growfundStatus && growfundStatus !== "all") {
          conditions.push(`LOWER(COALESCE(growfund_status, '')) = ?`);
          bindings.push(growfundStatus);
        }

        if (startDate) {
          conditions.push(`DATE(submitted_date) >= DATE(?)`);
          bindings.push(startDate);
        }

        if (endDate) {
          conditions.push(`DATE(submitted_date) <= DATE(?)`);
          bindings.push(endDate);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

        const countRow = await db
          .prepare(`SELECT COUNT(*) as total FROM fundraiser_kyc ${whereClause}`)
          .bind(...bindings)
          .first();

        const total = Number(countRow?.total || 0);

        const { results } = await db
          .prepare(`SELECT * FROM fundraiser_kyc ${whereClause} ORDER BY user_id DESC LIMIT ? OFFSET ?`)
          .bind(...bindings, perPage, offset)
          .all();

        const pageMeta = {
          page,
          current_page: page,
          per_page: perPage,
          total,
          overall: total,
          total_pages: Math.max(1, Math.ceil(total / perPage)),
          last_page: Math.max(1, Math.ceil(total / perPage)),
        };

        console.log("📂 SUCCESS - D1 KYC INTERCEPT", { count: results?.length || 0, total });

        return NextResponse.json(
          {
            success: true,
            data: results || [],
            total,
            overall: total,
            pagination: pageMeta,
            paginated: pageMeta,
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
    } catch (error) {
      console.error("🔥 D1 KYC INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  // ==========================================
  // ⚡ D1 DATABASE INTERCEPT: ADMIN ANALYTICS
  // ==========================================
  if (method === "GET" && backendPath === "analytics") {
    try {
      const { env } = await getCloudflareContext({ async: true });
      const db = (env as any).growfund_db;

      if (db) {
        const sp = req.nextUrl.searchParams;
        const type = sp.get("type")?.trim();
        const startDate = sp.get("start_date")?.trim() || "2020-01-01";
        const endDate = sp.get("end_date")?.trim() || "2099-12-31";

        const safeParse = (val: any) => {
          if (!val || typeof val !== "string") return val ?? null;
          try {
            return JSON.parse(val);
          } catch {
            return val;
          }
        };

        // 1. TOP CAMPAIGNS (mirrors get_top_campaigns)
        if (type === "top-campaigns") {
          const { results } = await db
            .prepare(`
              SELECT
                c.id,
                c.title,
                c.status,
                c.has_goal,
                c.goal_type,
                c.goal_amount,
                c.images,
                COUNT(d.id) AS total_no_of_donations,
                COUNT(DISTINCT COALESCE(
                NULLIF(CAST(json_extract(d.donor, '$.id') AS INTEGER), 0),
                NULLIF(json_extract(d.donor, '$.email'), ''),
                'anon-' || CAST(d.id AS TEXT)
                )) AS total_no_of_donors,
                ROUND(COALESCE(SUM(d.amount), 0), 2) AS total_donation_amount
              FROM donations d
              INNER JOIN campaigns c ON d.campaign_id = c.id
              WHERE LOWER(COALESCE(c.status, '')) IN ('published', 'funded', 'completed')
                AND LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed')
                AND (
                  LOWER(COALESCE(d.status, '')) IN ('completed', 'complete', 'paid', 'approved', 'success', 'successful')
                  OR LOWER(COALESCE(d.payment_status, '')) IN ('completed', 'complete', 'paid', 'approved', 'success', 'successful')
                )
                AND DATE(d.created_at) BETWEEN DATE(?) AND DATE(?)
              GROUP BY c.id
              ORDER BY total_no_of_donations DESC, total_no_of_donors DESC
              LIMIT 5
            `)
            .bind(startDate, endDate)
            .all();

          const formatted = (results || []).map((row: any) => {
            const images = safeParse(row.images);
            return {
              id: String(row.id),
              title: String(row.title || ""),
              status: String(row.status || ""),
              has_goal: Boolean(row.has_goal),
              goal_type: String(row.goal_type || "raised-amount"),
              goal_amount: Number(row.goal_amount || 0),
              number_of_contributors: String(row.total_no_of_donors || 0),
              number_of_contributions: Number(row.total_no_of_donations || 0),
              fund_raised: Number(row.total_donation_amount || 0),
              images: Array.isArray(images) ? images : [],
            };
          });

          return NextResponse.json(
            {
              success: true,
              data: formatted,
              message: "Analytics Fetched Successfuly.",
            },
            {
              status: 200,
              headers: { "X-Hiilbox-Source": "D1-Edge" },
            }
          );
        }

        // 2. RECENT CONTRIBUTIONS (mirrors get_recent_contributions -> latest limit 6)
        if (type === "recent-contributions") {
          const { results } = await db
            .prepare(`
              SELECT
                d.*,
                c.title AS joined_campaign_title,
                c.slug AS joined_campaign_slug,
                c.status AS joined_campaign_status,
                c.fund_raised AS joined_campaign_fund_raised,
                c.goal_type AS joined_campaign_goal_type,
                c.goal_amount AS joined_campaign_goal_amount,
                c.images AS joined_campaign_images,
                c.start_date AS joined_campaign_start_date,
                c.author AS joined_campaign_author,
                c.fundraiser AS joined_campaign_fundraiser,
                c.is_launched AS joined_campaign_is_launched
              FROM donations d
              LEFT JOIN campaigns c ON d.campaign_id = c.id
              WHERE LOWER(COALESCE(d.status, '')) NOT IN ('trash', 'trashed')
                AND (
                  LOWER(COALESCE(d.status, '')) IN ('completed', 'complete', 'paid', 'approved', 'success', 'successful')
                  OR LOWER(COALESCE(d.payment_status, '')) IN ('completed', 'complete', 'paid', 'approved', 'success', 'successful')
                )
                AND DATE(d.created_at) >= DATE(?)
                AND DATE(d.created_at) <= DATE(?)
              ORDER BY d.created_at DESC
              LIMIT 6
            `)
            .bind(startDate, endDate)
            .all();

          const formatted = (results || []).map((row: any) => {
            const parsedCampaign = safeParse(row.campaign);
            const campaignObj =
              parsedCampaign && typeof parsedCampaign === "object"
                ? parsedCampaign
                : row.campaign_id
                  ? {
                      id: String(row.campaign_id),
                      slug: row.joined_campaign_slug || "",
                      title: row.joined_campaign_title || `Campaign #${row.campaign_id}`,
                      status: row.joined_campaign_status || "published",
                      fund_raised: Number(row.joined_campaign_fund_raised || 0),
                      goal_type: row.joined_campaign_goal_type || "raised-amount",
                      goal_amount: Number(row.joined_campaign_goal_amount || 0),
                      images: Array.isArray(safeParse(row.joined_campaign_images))
                        ? safeParse(row.joined_campaign_images)
                        : [],
                      start_date: row.joined_campaign_start_date || null,
                      author: safeParse(row.joined_campaign_author),
                      fundraiser: safeParse(row.joined_campaign_fundraiser),
                      is_launched: Boolean(row.joined_campaign_is_launched),
                    }
                  : null;

            return {
              ...row,
              id: String(row.id),
              campaign: campaignObj,
              fund: safeParse(row.fund),
              donor: safeParse(row.donor),
              payment_method: safeParse(row.payment_method),
              is_anonymous: Boolean(row.is_anonymous),
              is_manual: Boolean(row.is_manual),
            };
          });

          console.log("📂 SUCCESS - D1 ANALYTICS TOP CAMPAIGNS / RECENT CONTRIBUTORS INTERCEPT");

          return NextResponse.json(
            {
              success: true,
              data: formatted,
              message: "Analytics Fetched Successfuly.",
            },
            {
              status: 200,
              headers: { "X-Hiilbox-Source": "D1-Edge" },
            }
          );
        }
      }
    } catch (error) {
      console.error("🔥 D1 ANALYTICS INTERCEPT FAILED, FALLING BACK TO WP:", error);
    }
  }

  const target = new URL(`${apiBase}/${backendPath}`);
  req.nextUrl.searchParams.forEach((value, key) => {
    // Strip custom D1-only query parameters so native WordPress endpoints don't choke
    if (key === "campaign_ids" || key === "donor_email") return;

    // Native WP doesn't accept comma-separated statuses like "completed,pending";
    // convert to "all" so WP returns all non-trashed rows and client-side filtering handles it
    if (key === "status" && value.includes(",")) {
      target.searchParams.append("status", "all");
      return;
    }

    target.searchParams.append(key, value);
  });

  // Restored your secure API key fallback
  const apiKey =
    process.env.GROWFUND_CLIENT_API_KEY ||
    process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
    "";
  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: auth.authorization,
  };

  // Include activities/paginated in System Token routes for WP fallback
  const needsSystemToken =
    method === "GET" &&
    /^(campaigns(?:\/|$)|users(?:\/|$)|activities(?:\/|$))/.test(backendPath);

  if (needsSystemToken) {
    if (!apiKey) {
      return NextResponse.json(
        { success: false, message: "GrowFund API key is not configured on the frontend server. Set GROWFUND_CLIENT_API_KEY in the deployment environment." },
        { status: 500 },
      );
    }
    try {
      const tokenResponse = await fetch(`${apiBase}/auth/system-token`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-API-Key": apiKey,
        },
        cache: "no-store",
      });
      const tokenRaw = await tokenResponse.text();
      let tokenData: any = null;
      try { tokenData = tokenRaw ? JSON.parse(tokenRaw) : null; } catch { tokenData = null; }
      const systemToken = tokenData?.system_access_token;
      if (!tokenResponse.ok || !systemToken) {
        return NextResponse.json(
          tokenData || { success: false, message: "Unable to obtain GrowFund system token." },
          { status: tokenResponse.ok ? 502 : tokenResponse.status },
        );
      }
      headers.Authorization = `Bearer ${systemToken}`;
      headers["X-API-Key"] = apiKey;
    } catch (error) {
      return NextResponse.json(
        { success: false, message: error instanceof Error ? error.message : "Unable to obtain GrowFund system token." },
        { status: 502 },
      );
    }
  } else if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  let body: string | undefined;
  if (method !== "GET") {
    body = await req.text();
    if (body) headers["Content-Type"] = req.headers.get("content-type") || "application/json";
  }

  try {
    const { response, data } : { response: any; data: any } = await growfundJson(target.toString(), {
      method,
      headers,
      body: body || undefined,
    });

    if (!response.ok && /api key/i.test(String(data?.message || data?.data?.message || "")) && !apiKey) {
      return NextResponse.json(
        {
          ...data,
          message: "GrowFund API key is not configured on the frontend server. Set GROWFUND_CLIENT_API_KEY in the deployment environment.",
        },
        { status: response.status },
      );
    }

    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    console.error("🔥 PROXY CRASHED:", error);
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Admin request failed." },
      { status: 500 },
    );
  }
}

export async function GET(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  console.log("🚀 GET ROUTE HIT! Path:", req.nextUrl.pathname);
  try {
    return await proxy(req, context, "GET");
  } catch (error) {
    console.error("💥 FATAL GET ERROR:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
export async function POST(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  console.log("🚀 POST ROUTE HIT! Path:", req.nextUrl.pathname);
  try {
    return await proxy(req, context, "POST");
  } catch (error) {
    console.error("💥 FATAL POST ERROR:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
export async function DELETE(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  console.log("🚀 DELETE ROUTE HIT! Path:", req.nextUrl.pathname);
  try {
    return await proxy(req, context, "DELETE");
  } catch (error) {
    console.error("💥 FATAL DELETE ERROR:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}