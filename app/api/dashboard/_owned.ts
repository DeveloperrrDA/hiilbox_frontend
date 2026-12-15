import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest } from "next/server";
import {
  apiBase,
  combinedHeaders,
  getSystemToken,
  growfundJson,
} from "./campaigns/_server";

const JSON_ROOT = String.fromCharCode(36);

export function safeParseJson(val: unknown): any {
  if (val === null || val === undefined) return null;
  let current: any = val;

  for (let depth = 0; depth < 2; depth += 1) {
    if (typeof current !== "string") break;
    const trimmed = current.trim();
    if (!trimmed) return null;
    const first = trimmed[0];
    if (first !== "{" && first !== "[" && first !== '"') break;
    try {
      current = JSON.parse(trimmed);
    } catch {
      break;
    }
  }

  return current;
}

export function isTruthyFlag(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === "string") {
    const lower = val.trim().toLowerCase();
    return lower === "1" || lower === "true" || lower === "yes";
  }
  return false;
}

function extractRows(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.data?.data)) return data.data.data;
  if (Array.isArray(data?.data?.results)) return data.data.results;
  if (Array.isArray(data?.paginated?.results)) return data.paginated.results;
  if (Array.isArray(data?.results)) return data.results;
  if (Array.isArray(data?.campaigns)) return data.campaigns;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

export function userRoles(userResponse: any) {
  const source = userResponse?.data ?? userResponse ?? {};
  const raw = source?.roles ?? source?.role ?? source?.user_roles ?? [];
  return (Array.isArray(raw) ? raw : [raw]).map((r: any) =>
    String(r ?? "").toLowerCase()
  );
}

export function isAdminUser(userResponse: any) {
  return userRoles(userResponse).some((r: string) =>
    ["administrator", "admin", "shop_manager"].includes(r)
  );
}

export function parseEntityId(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "" || typeof raw === "boolean") {
    return 0;
  }

  const parsed = typeof raw === "string" ? safeParseJson(raw) : raw;
  if (typeof parsed === "boolean") return 0;

  if (typeof parsed === "number") {
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
  }

  if (typeof parsed === "string") {
    const trimmed = parsed.trim();
    if (!/^\d+$/.test(trimmed)) return 0;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  }

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    const candidates = [obj.id, obj.ID, obj.user_id, obj.fundraiser_id];
    for (const candidate of candidates) {
      if (
        candidate === null ||
        candidate === undefined ||
        typeof candidate === "boolean"
      ) {
        continue;
      }
      const str = String(candidate).trim();
      if (!/^\d+$/.test(str)) continue;
      const n = Number(str);
      if (Number.isSafeInteger(n) && n > 0) return n;
    }
  }

  return 0;
}

/**
 * Shared D1 SQL predicate matching `userId` (binds `[userId, userId]`) against a
 * campaign's `fundraiser` column whether stored as JSON (`{"id":"2",...}`) or integer.
 */
export function buildFundraiserSqlMatch(column = "fundraiser"): string {
  const pathId = "'" + JSON_ROOT + ".id'";
  const pathUpperId = "'" + JSON_ROOT + ".ID'";
  const pathUserId = "'" + JSON_ROOT + ".user_id'";
  const pathFundraiserId = "'" + JSON_ROOT + ".fundraiser_id'";

  return (
    "(" +
    "(json_valid(" +
    column +
    ") AND CAST(COALESCE(" +
    "NULLIF(json_extract(" +
    column +
    ", " +
    pathId +
    "), ''), " +
    "NULLIF(json_extract(" +
    column +
    ", " +
    pathUpperId +
    "), ''), " +
    "NULLIF(json_extract(" +
    column +
    ", " +
    pathUserId +
    "), ''), " +
    "NULLIF(json_extract(" +
    column +
    ", " +
    pathFundraiserId +
    "), '')" +
    ") AS INTEGER) = ?) " +
    "OR (" +
    "COALESCE(TRIM(CAST(" +
    column +
    " AS TEXT)), '') != '' " +
    "AND LOWER(TRIM(CAST(" +
    column +
    " AS TEXT))) != 'null' " +
    "AND SUBSTR(LTRIM(CAST(" +
    column +
    " AS TEXT)), 1, 1) NOT IN ('{', '[') " +
    "AND CAST(" +
    column +
    " AS INTEGER) = ?" +
    ")" +
    ")"
  );
}

/**
 * Strictly checks whether `userId` is listed as the campaign's Fundraiser
 * (`c.fundraiser` or `c.fundraiser_id`). Never falls back to `author` / `created_by`.
 */
export function isListedAsFundraiser(c: any, userId: number): boolean {
  if (!c || !Number.isSafeInteger(userId) || userId <= 0) return false;

  const status = String(c?.status ?? c?.campaign?.status ?? "")
    .trim()
    .toLowerCase();
  if (status === "trash" || status === "trashed") return false;

  const fundraiserIds = [
    parseEntityId(c?.fundraiser),
    parseEntityId(c?.fundraiser_id),
    parseEntityId(c?.campaign?.fundraiser),
    parseEntityId(c?.campaign?.fundraiser_id),
  ].filter((id) => id > 0);

  return fundraiserIds.includes(userId);
}

export function belongsToUser(c: any, userId: number): boolean {
  return isListedAsFundraiser(c, userId);
}

async function getD1Database(): Promise<any> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return (env as Record<string, any> | undefined)?.growfund_db ?? null;
  } catch {
    return null;
  }
}

export async function ownedCampaigns(req: NextRequest, userId: number) {
  if (!Number.isSafeInteger(userId) || userId <= 0) return [];

  // 1. Fast D1 lookup strictly on `campaigns.fundraiser`
  const db = await getD1Database();
  if (db) {
    try {
      const sql =
        "SELECT * FROM campaigns " +
        "WHERE LOWER(TRIM(COALESCE(status, ''))) NOT IN ('trash', 'trashed') " +
        "AND " +
        buildFundraiserSqlMatch("fundraiser") +
        " ORDER BY id DESC";

      const [rowsRes, probeRes] = await db.batch([
        db.prepare(sql).bind(userId, userId),
        db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
      ]);

      if (probeRes?.results?.length) {
        return (rowsRes?.results || [])
          .map((row: any) => {
            const goalVal = Number(row?.goal_amount ?? row?.goal ?? 0);
            const hasGoal =
              row?.has_goal === undefined || row?.has_goal === null
                ? goalVal > 0
                : isTruthyFlag(row.has_goal);

            return {
              ...row,
              id: Number(row.id),
              images: safeParseJson(row.images) ?? [],
              author: safeParseJson(row.author),
              fundraiser: safeParseJson(row.fundraiser),
              collaborators: safeParseJson(row.collaborators) ?? [],
              is_featured: isTruthyFlag(row.is_featured),
              has_goal: hasGoal,
              is_paused: isTruthyFlag(row.is_paused),
              is_hidden: isTruthyFlag(row.is_hidden),
              is_launched: isTruthyFlag(row.is_launched),
              is_ended: isTruthyFlag(row.is_ended),
            };
          })
          .filter((c: any) => isListedAsFundraiser(c, userId));
      }
    } catch (err) {
      console.warn(
        "[_owned] D1 ownedCampaigns failed, falling back to WP:",
        err
      );
    }
  }

  // 2. WordPress REST API fallback (paginated, strictly filtered by `isListedAsFundraiser`)
  let headers: Record<string, string>;
  try {
    const systemToken = await getSystemToken(req.nextUrl.origin);
    headers = combinedHeaders(systemToken);
  } catch {
    const userAuth = req.headers.get("authorization") || "";
    const apiKey =
      process.env.GROWFUND_CLIENT_API_KEY ||
      process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
      "";
    headers = {
      Accept: "application/json",
      ...(userAuth ? { Authorization: userAuth } : {}),
      ...(apiKey ? { "X-API-Key": apiKey } : {}),
    };
  }

  const byId = new Map<number, any>();
  let totalFetched = 0;

  for (let page = 1; page <= 25; page += 1) {
    const qs = new URLSearchParams({
      page: String(page),
      per_page: "100",
      status: "all",
    });

    const { response, data }: { response: Response; data: any } =
      await growfundJson(`${apiBase}/campaigns?${qs.toString()}`, {
        method: "GET",
        headers,
      });

    if (!response.ok) {
      if (page === 1) {
        throw new Error(
          data?.message || data?.data?.message || "Unable to load campaigns."
        );
      }
      break;
    }

    const batch = extractRows(data);
    if (batch.length === 0) break;
    totalFetched += batch.length;

    for (let i = 0; i < batch.length; i += 1) {
      const c = batch[i];
      if (isListedAsFundraiser(c, userId)) {
        byId.set(Number(c.id), c);
      }
    }

    const meta = data?.pagination ?? data?.paginated ?? data?.data ?? data;
    const expectedTotal = Number(meta?.total ?? data?.total ?? Number.NaN);
    const totalPages = Number(
      meta?.total_pages ?? meta?.last_page ?? Number.NaN
    );
    const hasMoreFlag = data?.has_more ?? meta?.has_more;

    if (hasMoreFlag === false) break;
    if (Number.isFinite(totalPages) && page >= totalPages) break;
    if (Number.isFinite(expectedTotal) && totalFetched >= expectedTotal) break;
    if (
      !Number.isFinite(expectedTotal) &&
      !Number.isFinite(totalPages) &&
      hasMoreFlag !== true &&
      batch.length < 100
    ) {
      break;
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => Number(b?.id || 0) - Number(a?.id || 0)
  );
}

export { extractRows };