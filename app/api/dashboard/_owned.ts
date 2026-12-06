import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest } from "next/server";
import {
  apiBase,
  combinedHeaders,
  getSystemToken,
  growfundJson,
} from "./campaigns/_server";

const JSON_ROOT = String.fromCharCode(36);

function safeParseJson(val: unknown): any {
  if (val === null || val === undefined) return null;
  if (typeof val !== "string") return val;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const first = trimmed[0];
  if (first !== "{" && first !== "[" && first !== '"') return val;
  try {
    return JSON.parse(trimmed);
  } catch {
    return val;
  }
}

function extractRows(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.data?.data)) return data.data.data;
  if (Array.isArray(data?.paginated?.results)) return data.paginated.results;
  if (Array.isArray(data?.results)) return data.results;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

export function userRoles(userResponse: any) {
  const source = userResponse?.data ?? userResponse ?? {};
  const raw = source?.roles ?? source?.role ?? source?.user_roles ?? [];
  return (Array.isArray(raw) ? raw : [raw]).map((r: any) =>
    String(r).toLowerCase()
  );
}

export function isAdminUser(userResponse: any) {
  return userRoles(userResponse).some((r: string) =>
    ["administrator", "admin", "shop_manager"].includes(r)
  );
}

function parseEntityId(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  const parsed = typeof raw === "string" ? safeParseJson(raw) : raw;

  if (typeof parsed === "number" || typeof parsed === "string") {
    const n = Number(String(parsed).trim());
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  }

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    const candidate =
      obj.id ?? obj.ID ?? obj.user_id ?? obj.fundraiser_id ?? 0;
    const n = Number(candidate);
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  }

  return 0;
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
      const pathId = "'" + JSON_ROOT + ".id'";
      const pathUpperId = "'" + JSON_ROOT + ".ID'";
      const pathUserId = "'" + JSON_ROOT + ".user_id'";
      const pathFundraiserId = "'" + JSON_ROOT + ".fundraiser_id'";

      const sql =
        "SELECT * FROM campaigns " +
        "WHERE LOWER(TRIM(COALESCE(status, ''))) NOT IN ('trash', 'trashed') " +
        "AND (" +
        "(json_valid(fundraiser) AND CAST(COALESCE(" +
        "NULLIF(json_extract(fundraiser, " + pathId + "), ''), " +
        "NULLIF(json_extract(fundraiser, " + pathUpperId + "), ''), " +
        "NULLIF(json_extract(fundraiser, " + pathUserId + "), ''), " +
        "NULLIF(json_extract(fundraiser, " + pathFundraiserId + "), '')" +
        ") AS INTEGER) = ?) " +
        "OR (" +
        "COALESCE(TRIM(CAST(fundraiser AS TEXT)), '') != '' " +
        "AND LOWER(TRIM(CAST(fundraiser AS TEXT))) != 'null' " +
        "AND SUBSTR(LTRIM(CAST(fundraiser AS TEXT)), 1, 1) NOT IN ('{', '[') " +
        "AND CAST(fundraiser AS INTEGER) = ?" +
        ")" +
        ") " +
        "ORDER BY id DESC";

      const [rowsRes, probeRes] = await db.batch([
        db.prepare(sql).bind(userId, userId),
        db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
      ]);

      if (probeRes?.results?.length) {
        return (rowsRes?.results || [])
          .map((row: any) => ({
            ...row,
            id: Number(row.id),
            images: safeParseJson(row.images) ?? [],
            author: safeParseJson(row.author),
            fundraiser: safeParseJson(row.fundraiser),
            is_featured: Boolean(row.is_featured),
            has_goal: Boolean(row.has_goal),
            is_paused: Boolean(row.is_paused),
            is_hidden: Boolean(row.is_hidden),
            is_launched: Boolean(row.is_launched),
            is_ended: Boolean(row.is_ended),
          }))
          .filter((c: any) => isListedAsFundraiser(c, userId));
      }
    } catch (err) {
      console.warn("[_owned] D1 ownedCampaigns failed, falling back to WP:", err);
    }
  }

  // 2. WordPress REST API fallback (paginated, strictly filtered by `isListedAsFundraiser`)
  const systemToken = await getSystemToken(req.nextUrl.origin);
  const byId = new Map<number, any>();

  for (let page = 1; page <= 10; page += 1) {
    const qs = new URLSearchParams({
      page: String(page),
      per_page: "100",
      status: "all",
    });

    const { response, data }: { response: Response; data: any } =
      await growfundJson(`${apiBase}/campaigns?${qs.toString()}`, {
        method: "GET",
        headers: combinedHeaders(systemToken),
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
    for (let i = 0; i < batch.length; i += 1) {
      const c = batch[i];
      if (isListedAsFundraiser(c, userId)) {
        byId.set(Number(c.id), c);
      }
    }

    if (batch.length < 100) break;
  }

  return Array.from(byId.values()).sort(
    (a, b) => Number(b?.id || 0) - Number(a?.id || 0)
  );
}

export { extractRows };