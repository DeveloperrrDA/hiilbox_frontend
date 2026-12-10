
import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { dashboardRole } from "@/lib/dashboard/roles";
import { requireUser } from "../../dashboard/campaigns/_server";

export const dynamic = "force-dynamic";

interface ActivityRow {
  id: number | string;
  type: string | null;
  campaign_id: number | string | null;
  campaign_title: string | null;
  created_at: string | null;
  data: unknown;
  meta: unknown;
}

interface FundraiserRow {
  id: number | string;
  first_name: string | null;
  last_name: string | null;
  joined_at: string | null;
}

const headers = {
  "Cache-Control": "private, no-store",
};

function parseJson(value: unknown) {
  if (typeof value !== "string") return value;

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function timestamp(value: unknown): number {
  if (!value) return 0;

  const raw = String(value).replace(" ", "T");

  const normalized =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(raw)
      ? raw + "Z"
      : raw;

  const result = Date.parse(normalized);

  return Number.isFinite(result) ? result : 0;
}

export async function GET(request: NextRequest) {
  // Authenticate the user on the server.
  const auth = await requireUser(request);

  if ("error" in auth) {
    return auth.error;
  }

  // Restrict platform-wide notifications to admins.
  if (dashboardRole(auth.user) !== "admin") {
    return NextResponse.json(
      {
        success: false,
        message: "Forbidden.",
      },
      { status: 403, headers }
    );
  }

  try {
    const { env } = await getCloudflareContext({
      async: true,
    });

    const typedEnv = env as unknown as {
      growfund_db?: D1Database;
    };

    const db = typedEnv.growfund_db;

    if (!db) {
      return NextResponse.json(
        {
          success: false,
          message: "Notification database unavailable.",
        },
        { status: 503, headers }
      );
    }

    // Retrieve platform activities and new fundraisers.
    const [activityResult, fundraiserResult] =
      await db.batch([
        db.prepare(`
          SELECT
            a.id,
            a.type,
            a.campaign_id,
            a.created_at,
            a.data,
            a.meta,
            c.title AS campaign_title
          FROM activities a
          LEFT JOIN campaigns c
            ON a.campaign_id = c.id
          ORDER BY a.created_at DESC, a.id DESC
          LIMIT 100
        `),

        db.prepare(`
          SELECT
            id,
            first_name,
            last_name,
            joined_at
          FROM fundraisers
          WHERE joined_at IS NOT NULL
            AND TRIM(joined_at) != ''
          ORDER BY joined_at DESC, id DESC
          LIMIT 100
        `),
      ]);

    // Explicitly type the D1 activity rows.
    const activityRows =
      (activityResult.results || []) as ActivityRow[];

    const activities = activityRows.map((row) => ({
      id: `activity-${row.id}`,
      type: String(row.type || "campaign-activity"),
      campaign_id: Number(row.campaign_id || 0),
      campaign_title: row.campaign_title,
      created_at: String(row.created_at || ""),
      data: parseJson(row.data),
      meta: parseJson(row.meta),
    }));

    // Explicitly type the D1 fundraiser rows.
    const fundraiserRows =
      (fundraiserResult.results || []) as FundraiserRow[];

    const fundraiserNotifications = fundraiserRows.map(
      (row) => {
        const name = [
          row.first_name,
          row.last_name,
        ]
          .filter(Boolean)
          .join(" ")
          .trim();

        return {
          id: `fundraiser-created-${row.id}`,
          type: "fundraiser-created",
          created_at: String(row.joined_at || ""),
          message: name
            ? `${name} has joined HiilBox as a fundraiser.`
            : "A new fundraiser has joined HiilBox.",
        };
      }
    );

    // Combine both sources into one chronological feed.
    const notifications = [
      ...activities,
      ...fundraiserNotifications,
    ]
      .filter((item) => timestamp(item.created_at) > 0)
      .sort(
        (a, b) =>
          timestamp(b.created_at) -
          timestamp(a.created_at)
      )
      .slice(0, 100);

    return NextResponse.json(
      {
        success: true,
        data: notifications,
        count: notifications.length,
      },
      { status: 200, headers }
    );

  } catch (error) {
    console.error("[Admin Notifications]", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to load admin notifications.",
      },
      { status: 502, headers }
    );
  }
}
