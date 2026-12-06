import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

type CampaignRow = Record<string, unknown>;

export type D1DonationTotal = {
  completed_count: number;
  total_raised: number;
};

export type D1DonationTotalsMap = Map<number, D1DonationTotal>;

export type D1CampaignQuery = {
  page?: number;
  per_page?: number;
  search?: string;
  category_slug?: string;
  status?: string;
  is_featured?: boolean;
  orderby?: string;
  order?: "asc" | "desc";
};

const jsonFields = [
  "images",
  "video",
  "author",
  "fundraiser",
  "tags",
  "collaborators",
  "suggested_options",
  "faqs",
  "rewards",
  "tribute_options",
  "default_fund",
  "fund_choices",
];

const booleanFields = [
  "has_goal",
  "is_half_goal_achieved_already",
  "allow_custom_donation",
  "allow_pledge_without_reward",
  "is_backed",
  "is_interactive",
  "is_launched",
  "is_ended",
  "is_paused",
  "is_hidden",
  "is_featured",
  "is_bookmarked",
  "allow_local_pickup",
  "is_ready_for_pickup",
  "provide_confirmation_pdf_receipt",
  "has_tribute",
  "show_collaborator_list",
];

const COMPLETED_DONATION_COUNT_SUBQUERY = `
  (
    SELECT COUNT(*)
    FROM donations d
    WHERE d.campaign_id = c.id
      AND LOWER(TRIM(COALESCE(d.status, ''))) = 'completed'
      AND (
        COALESCE(TRIM(d.payment_status), '') = ''
        OR LOWER(TRIM(d.payment_status)) IN ('paid', 'completed', 'complete', 'approved', 'success', 'successful')
      )
  ) AS d1_completed_count
`;

function decodeRow(row: CampaignRow): CampaignRow {
  const result = { ...row };

  for (const field of jsonFields) {
    if (typeof result[field] === "string") {
      try {
        result[field] = JSON.parse(result[field] as string);
      } catch {
        result[field] = null;
      }
    }
  }

  for (const field of booleanFields) {
    if (result[field] !== null && result[field] !== undefined) {
      result[field] = Boolean(result[field]);
    }
  }

  if (typeof result.extra_data === "string") {
    try {
      const extra = JSON.parse(result.extra_data);
      if (extra && typeof extra === "object" && !Array.isArray(extra)) {
        for (const [key, value] of Object.entries(extra)) {
          if (!(key in result)) result[key] = value;
        }
      }
    } catch {
      // Preserve the main campaign record.
    }
  }

  return result;
}

function attachDonationCounts(row: CampaignRow): CampaignRow {
  const decoded = decodeRow(row);
  const completedCount = Number(decoded.d1_completed_count ?? 0);
  delete decoded.d1_completed_count;

  return {
    ...decoded,
    number_of_contributions: completedCount,
    number_of_contributors: completedCount,
    number_of_individual_contributions: completedCount,
  };
}

async function getDB(): Promise<any | null> {
  if (process.env.CAMPAIGNS_D1_ENABLED === "false") {
    console.warn("[D1] Campaign D1 access is explicitly disabled");
    return null;
  }

  try {
    const { env } = await getCloudflareContext({ async: true });
    const envObj = env as Record<string, any> | undefined;

    if (envObj?.CAMPAIGNS_D1_ENABLED === "false") {
      console.warn("[D1] Campaign D1 access is explicitly disabled");
      return null;
    }

    const db = envObj?.growfund_db;
    if (!db) {
      console.error("[D1] growfund_db binding is missing");
      return null;
    }

    return db;
  } catch (error) {
    console.error("[D1] Failed to access database:", error);
    return null;
  }
}

export async function getD1Campaigns(query: D1CampaignQuery = {}) {
  const db = await getDB();
  if (!db) return null;

  try {
    const page = Math.max(1, Math.floor(Number(query.page) || 1));
    const perPage = Math.min(
      100,
      Math.max(1, Math.floor(Number(query.per_page) || 10))
    );

    const statusParam = query.status?.trim().toLowerCase() || "";
    const statusFilterSql =
      statusParam === "launched-and-beyond"
        ? "LOWER(TRIM(COALESCE(c.status, ''))) IN ('published', 'funded', 'completed')"
        : "LOWER(TRIM(COALESCE(c.status, ''))) = 'published'";

    const where: string[] = [statusFilterSql, "COALESCE(c.is_hidden, 0) = 0"];
    const bindings: unknown[] = [];

    if (query.search?.trim()) {
      where.push("(c.title LIKE ? OR c.description LIKE ?)");
      const term = `%${query.search.trim()}%`;
      bindings.push(term, term);
    }

    if (query.category_slug?.trim()) {
      where.push("c.category = ?");
      bindings.push(query.category_slug.trim());
    }

    if (query.is_featured !== undefined) {
      where.push("c.is_featured = ?");
      bindings.push(query.is_featured ? 1 : 0);
    }

    const allowedSorts: Record<string, string> = {
      created_at: "c.id",
      start_date: "c.start_date",
      end_date: "c.end_date",
      id: "c.id",
      goal_amount: "c.goal_amount",
      fund_raised: "c.fund_raised",
    };

    const sortColumn = allowedSorts[query.orderby ?? ""] ?? "c.id";
    const direction = query.order === "asc" ? "ASC" : "DESC";
    const whereSQL = where.join(" AND ");

    const [countRes, rowsRes] = await db.batch([
      db
        .prepare(`SELECT COUNT(*) AS total FROM campaigns c WHERE ${whereSQL}`)
        .bind(...bindings),
      db
        .prepare(
          `SELECT c.*, ${COMPLETED_DONATION_COUNT_SUBQUERY}
           FROM campaigns c
           WHERE ${whereSQL}
           ORDER BY ${sortColumn} ${direction}, c.id DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...bindings, perPage, (page - 1) * perPage),
    ]);

    const total = Number(countRes?.results?.[0]?.total ?? 0);
    const campaignsWithDonations = (
      (rowsRes?.results ?? []) as CampaignRow[]
    ).map(attachDonationCounts);

    return {
      success: true,
      data: campaignsWithDonations,
      pagination: {
        page,
        per_page: perPage,
        total,
        total_pages: Math.ceil(total / perPage),
      },
    };
  } catch (error) {
    console.error("[D1] Campaign listing failed:", error);
    return null;
  }
}

export async function getD1Campaign(id: number) {
  const db = await getDB();
  if (!db || !Number.isSafeInteger(id) || id <= 0) {
    return null;
  }

  try {
    const row = await db
      .prepare(
        `SELECT c.*, ${COMPLETED_DONATION_COUNT_SUBQUERY}
         FROM campaigns c
         WHERE c.id = ?
           AND LOWER(TRIM(COALESCE(c.status, ''))) IN ('published', 'funded', 'completed')
           AND COALESCE(c.is_hidden, 0) = 0
         LIMIT 1`
      )
      .bind(id)
      .first();

    if (!row) return null;

    return {
      success: true,
      data: attachDonationCounts(row as CampaignRow),
    };
  } catch (error) {
    console.error("[D1] Campaign detail failed:", error);
    return null;
  }
}

export async function getD1DonationTotals(
  campaignIds: number[]
): Promise<D1DonationTotalsMap> {
  const totals: D1DonationTotalsMap = new Map();

  if (campaignIds.length === 0) {
    return totals;
  }

  const db = await getDB();
  if (!db) {
    throw new Error("D1 database is unavailable");
  }

  const ids = [
    ...new Set(
      campaignIds.filter((id: number) => Number.isSafeInteger(id) && id > 0)
    ),
  ];

  if (ids.length === 0) {
    return totals;
  }

  const placeholders = ids.map(() => "?").join(",");

  const result = await db
    .prepare(
      `SELECT
         campaign_id,
         COUNT(*) AS completed_count,
         ROUND(COALESCE(SUM(amount), 0), 2) AS total_raised
       FROM donations
       WHERE LOWER(TRIM(COALESCE(status, ''))) = 'completed'
         AND (
           COALESCE(TRIM(payment_status), '') = ''
           OR LOWER(TRIM(payment_status)) IN ('paid', 'completed', 'complete', 'approved', 'success', 'successful')
         )
         AND campaign_id IN (${placeholders})
       GROUP BY campaign_id`
    )
    .bind(...ids)
    .all();

  for (const row of (result.results ?? []) as CampaignRow[]) {
    totals.set(Number(row.campaign_id), {
      completed_count: Number(row.completed_count ?? 0),
      total_raised: Number(row.total_raised ?? 0),
    });
  }

  return totals;
}