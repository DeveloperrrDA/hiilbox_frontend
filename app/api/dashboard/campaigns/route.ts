import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "./_server";
import { isListedAsFundraiser, ownedCampaigns } from "../_owned";

const JSON_ROOT = String.fromCharCode(36);
const D1_AMOUNT_IS_CENTS = false;

const D1_EDGE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Hiilbox-Source": "D1-Edge",
} as const;

const COMPLETED_STATUSES = new Set([
  "completed",
  "complete",
  "paid",
  "approved",
  "success",
  "successful",
]);

const NON_COMPLETED_STATUSES = new Set([
  "pending",
  "processing",
  "on-hold",
  "unpaid",
  "failed",
  "cancelled",
  "canceled",
  "declined",
  "rejected",
  "refunded",
  "trash",
  "trashed",
]);

const PLACEHOLDER_EMAILS = new Set([
  "null",
  "undefined",
  "none",
  "n/a",
  "na",
  "-",
  "—",
  "anonymous",
  "guest",
]);

const PLACEHOLDER_LOCAL_PARTS = new Set([
  "guest",
  "anonymous",
  "noemail",
  "no-email",
  "noreply",
  "no-reply",
]);

function isSimpleDecimal(input: string): boolean {
  if (!input) return false;
  let dotCount = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === ".") {
      dotCount += 1;
      if (dotCount > 1) return false;
    } else {
      const code = ch.charCodeAt(0);
      if (code < 48 || code > 57) return false;
    }
  }
  return input !== ".";
}

function decimalToScaledInt(value: unknown, decimals: number): number {
  if (value === null || value === undefined || value === "") return 0;

  let str = "";
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/^[-+]/, "");
    if (!trimmed) return 0;
    if (isSimpleDecimal(trimmed)) {
      str = trimmed;
    } else {
      const n = Number(value);
      if (!Number.isFinite(n) || n === 0) return 0;
      const abs = Math.abs(n);
      const plain = String(abs);
      str = /[eE]/.test(plain) ? abs.toFixed(12) : plain;
    }
  } else {
    const n = Number(value);
    if (!Number.isFinite(n) || n === 0) return 0;
    const abs = Math.abs(n);
    const plain = String(abs);
    str = /[eE]/.test(plain) ? abs.toFixed(12) : plain;
  }

  const parts = str.split(".");
  const wholePart = parts[0] || "0";
  const rawFrac = parts[1] || "";
  const scaledFrac: string = rawFrac.slice(0, decimals).padEnd(decimals, "0");
  const wholeNum: number = Number(wholePart) || 0;
  const fracNum: number = Number(scaledFrac) || 0;
  return wholeNum * Math.pow(10, decimals) + fracNum;
}

function toAmountMicro5(rawAmount: unknown): number {
  return decimalToScaledInt(rawAmount, D1_AMOUNT_IS_CENTS ? 3 : 5);
}

function toFeeMicro5(rawFee: unknown): number {
  return decimalToScaledInt(rawFee, 3);
}

function micro5ToFixed5String(micro5: number): string {
  const safe = Math.max(0, Math.trunc(micro5));
  const whole = Math.floor(safe / 100_000);
  const frac = String(safe % 100_000).padStart(5, "0");
  return String(whole) + "." + frac;
}

function micro5ToExactNumber(micro5: number): number {
  return Number(micro5ToFixed5String(micro5));
}

function safeParse(val: unknown): any {
  if (val === null || val === undefined) return null;
  let current: any = val;
  for (let depth = 0; depth < 2; depth += 1) {
    if (typeof current !== "string") break;
    const trimmed = current.trim();
    if (!trimmed) return "";
    const firstChar = trimmed[0];
    if (firstChar !== "{" && firstChar !== "[" && firstChar !== '"') break;
    try {
      current = JSON.parse(trimmed);
    } catch {
      break;
    }
  }
  return current;
}

function isTruthyFlag(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === "string") {
    const lower = val.trim().toLowerCase();
    return lower === "1" || lower === "true" || lower === "yes";
  }
  return false;
}

function parsePositiveInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") {
    return null;
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return null;
  const n = Number(str);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function normalizeValidEmail(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().toLowerCase();
  if (!cleaned || PLACEHOLDER_EMAILS.has(cleaned)) return null;
  const atIdx = cleaned.indexOf("@");
  if (atIdx <= 0 || atIdx === cleaned.length - 1) return null;
  const localPart = cleaned.slice(0, atIdx);
  const domain = cleaned.slice(atIdx + 1);
  if (
    !domain.includes(".") ||
    domain.startsWith(".") ||
    domain.endsWith(".") ||
    PLACEHOLDER_LOCAL_PARTS.has(localPart)
  ) {
    return null;
  }
  return cleaned;
}

function extractDonorTokens(row: any): string[] {
  const donorObj = safeParse(row?.donor);
  const d =
    donorObj && typeof donorObj === "object" && !Array.isArray(donorObj)
      ? donorObj
      : null;
  const dBilling = safeParse(d?.billing_address);

  const idCandidates = [
    row?.donor_id,
    d?.id,
    d?.ID,
    d?.donor_id,
    d?.user_id,
  ];
  const emailCandidates = [
    d?.email,
    d?.user_email,
    d?.donor_email,
    d?.billing_email,
    dBilling?.email,
    row?.joined_donor_email,
    row?.joined_user_email,
  ];

  const tokens: string[] = [];
  const seen = new Set<string>();

  for (const c of idCandidates) {
    const id = parsePositiveInt(c);
    if (id !== null) {
      const tok = `id:${id}`;
      if (!seen.has(tok)) {
        seen.add(tok);
        tokens.push(tok);
      }
    }
  }

  for (const c of emailCandidates) {
    const em = normalizeValidEmail(c);
    if (em !== null) {
      const tok = `email:${em}`;
      if (!seen.has(tok)) {
        seen.add(tok);
        tokens.push(tok);
      }
    }
  }

  return tokens;
}

function buildDonorResolver(completedRows: any[]) {
  const parent = new Map<string, string>();

  const find = (x: string): string => {
    let root = x;
    while (parent.has(root) && parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let curr = x;
    while (parent.has(curr) && parent.get(curr) !== root) {
      const next = parent.get(curr)!;
      parent.set(curr, root);
      curr = next;
    }
    return root;
  };

  const union = (a: string, b: string) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;
    if (rootA.startsWith("id:") && !rootB.startsWith("id:")) {
      parent.set(rootB, rootA);
    } else if (rootB.startsWith("id:") && !rootA.startsWith("id:")) {
      parent.set(rootA, rootB);
    } else if (rootA < rootB) {
      parent.set(rootB, rootA);
    } else {
      parent.set(rootA, rootB);
    }
  };

  for (const row of completedRows) {
    const tokens = extractDonorTokens(row);
    for (let i = 0; i < tokens.length; i += 1) {
      if (!parent.has(tokens[i])) parent.set(tokens[i], tokens[i]);
      if (i > 0) union(tokens[0], tokens[i]);
    }
  }

  return (row: any, fallbackIdx: number): string => {
    const tokens = extractDonorTokens(row);
    if (tokens.length > 0) {
      const primary = tokens[0];
      return parent.has(primary) ? find(primary) : primary;
    }
    return `anon-donation:${row?.id ?? row?.uid ?? fallbackIdx}`;
  };
}

function effectiveCampaignStatus(c: any): string {
  const primary = String(c?.status ?? "").trim().toLowerCase() || "unknown";
  if (primary === "trash" || primary === "trashed") return "trashed";
  if (
    ["pending", "review", "submitted", "awaiting_review", "inactive"].includes(
      primary
    )
  ) {
    return "pending";
  }
  if (["declined", "denied", "rejected"].includes(primary)) return "declined";
  if (["cancelled", "canceled"].includes(primary)) return "cancelled";
  if (primary === "draft") return "draft";

  const secondary = String(c?.secondary_status ?? "").trim().toLowerCase();
  if (
    isTruthyFlag(c?.is_ended) ||
    primary === "ended" ||
    secondary === "ended"
  ) {
    return "ended";
  }
  if (
    isTruthyFlag(c?.is_paused) ||
    primary === "paused" ||
    secondary === "paused"
  ) {
    return "paused";
  }
  if (
    isTruthyFlag(c?.is_hidden) ||
    primary === "hidden" ||
    secondary === "hidden"
  ) {
    return "hidden";
  }
  if (primary === "completed" || primary === "complete") return "completed";
  if (primary === "funded") return "funded";

  const goal = Number(c?.goal_amount ?? c?.goal ?? 0);
  const hasGoal =
    c?.has_goal === undefined || c?.has_goal === null
      ? goal > 0
      : isTruthyFlag(c.has_goal);
  const raised = Number(
    c?.net_raised !== undefined
      ? c.net_raised
      : (c?.fund_raised ?? c?.raised_amount ?? 0)
  );
  if (hasGoal && goal > 0 && raised >= goal) return "funded";
  return primary;
}

function matchesCampaignFilters(
  c: any,
  wantedStatus: string,
  searchQuery: string
): boolean {
  const eff = effectiveCampaignStatus(c);

  if (wantedStatus && wantedStatus !== "all") {
    if (wantedStatus === "trash" || wantedStatus === "trashed") {
      if (eff !== "trashed") return false;
    } else if (eff !== wantedStatus) {
      return false;
    }
  } else if (eff === "trashed") {
    return false;
  }

  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    const hay = [
      String(c?.id ?? ""),
      String(c?.title ?? ""),
      String(c?.slug ?? ""),
    ]
      .join(" ")
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }

  return true;
}

function isCompletedDonationRow(row: any): boolean {
  if (!row || typeof row !== "object") return false;
  const st = String(row?.status ?? row?.donation_status ?? "")
    .trim()
    .toLowerCase();
  const pay = String(row?.payment_status ?? row?.order_status ?? "")
    .trim()
    .toLowerCase();

  if (
    st === "trash" ||
    st === "trashed" ||
    pay === "trash" ||
    pay === "trashed"
  ) {
    return false;
  }

  if (st) {
    if (NON_COMPLETED_STATUSES.has(st)) return false;
    if (COMPLETED_STATUSES.has(st)) return true;
  }

  if (pay) {
    if (NON_COMPLETED_STATUSES.has(pay)) return false;
    if (COMPLETED_STATUSES.has(pay)) return true;
  }

  return false;
}

async function getD1Database(): Promise<any> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return (env as Record<string, any> | undefined)?.growfund_db ?? null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  const requestedStatus =
    req.nextUrl.searchParams.get("status")?.trim().toLowerCase() || "all";
  const search = req.nextUrl.searchParams.get("search")?.trim() || "";

  try {
    // 1. D1 Edge Intercept (Strictly `campaigns.fundraiser` = `auth.userId`)
    const db = await getD1Database();
    if (db) {
      try {
        const pathId = "'" + JSON_ROOT + ".id'";
        const pathUpperId = "'" + JSON_ROOT + ".ID'";
        const pathUserId = "'" + JSON_ROOT + ".user_id'";
        const pathFundraiserId = "'" + JSON_ROOT + ".fundraiser_id'";

        const fundraiserMatch =
          "(" +
          "(json_valid(c.fundraiser) AND CAST(COALESCE(" +
          "NULLIF(json_extract(c.fundraiser, " +
          pathId +
          "), ''), " +
          "NULLIF(json_extract(c.fundraiser, " +
          pathUpperId +
          "), ''), " +
          "NULLIF(json_extract(c.fundraiser, " +
          pathUserId +
          "), ''), " +
          "NULLIF(json_extract(c.fundraiser, " +
          pathFundraiserId +
          "), '')" +
          ") AS INTEGER) = ?) " +
          "OR (" +
          "COALESCE(TRIM(CAST(c.fundraiser AS TEXT)), '') != '' " +
          "AND LOWER(TRIM(CAST(c.fundraiser AS TEXT))) != 'null' " +
          "AND SUBSTR(LTRIM(CAST(c.fundraiser AS TEXT)), 1, 1) NOT IN ('{', '[') " +
          "AND CAST(c.fundraiser AS INTEGER) = ?" +
          ")" +
          ")";

        const [campRes, donRes, probeRes] = await db.batch([
          db
            .prepare(
              "SELECT c.* FROM campaigns c WHERE " +
                fundraiserMatch +
                " ORDER BY c.id DESC"
            )
            .bind(auth.userId, auth.userId),
          db
            .prepare(
              "SELECT d.id, d.uid, d.campaign_id, d.donor_id, d.donor, " +
                "d.amount, d.gateway_fee, d.platform_fee, d.status, d.payment_status, " +
                "dn.email AS joined_donor_email, u.email AS joined_user_email " +
                "FROM donations d " +
                "INNER JOIN campaigns c ON d.campaign_id = c.id " +
                "LEFT JOIN donors dn ON d.donor_id > 0 AND d.donor_id = dn.id " +
                "LEFT JOIN users u ON d.donor_id > 0 AND d.donor_id = u.id " +
                "WHERE " +
                fundraiserMatch +
                " AND LOWER(TRIM(COALESCE(d.status, ''))) NOT IN ('trash', 'trashed')"
            )
            .bind(auth.userId, auth.userId),
          db.prepare("SELECT 1 AS has_any FROM campaigns LIMIT 1"),
        ]);

        if (probeRes?.results?.length) {
          const seenDonationKeys = new Set<string>();
          const completedDons: any[] = [];
          const rawDons = donRes?.results || [];

          for (let i = 0; i < rawDons.length; i += 1) {
            const d = rawDons[i];
            if (!isCompletedDonationRow(d)) continue;
            const cid = Number(d.campaign_id || 0);
            if (cid <= 0) continue;

            const dId = parsePositiveInt(d?.id) ?? 0;
            const dedupeKey =
              dId > 0 ? `id:${dId}` : `uid:${String(d?.uid ?? i)}`;
            if (seenDonationKeys.has(dedupeKey)) continue;
            seenDonationKeys.add(dedupeKey);
            completedDons.push(d);
          }

          const resolveDonorKey = buildDonorResolver(completedDons);
          const statsByCamp = new Map<
            number,
            { count: number; netMicro5: number; donors: Set<string> }
          >();

          for (let i = 0; i < completedDons.length; i += 1) {
            const d = completedDons[i];
            const cid = Number(d.campaign_id || 0);
            const amtMicro5 = toAmountMicro5(d.amount);
            const feesMicro5 =
              toFeeMicro5(d.gateway_fee) + toFeeMicro5(d.platform_fee);
            const netMicro5 = Math.max(0, amtMicro5 - feesMicro5);

            let cur = statsByCamp.get(cid);
            if (!cur) {
              cur = { count: 0, netMicro5: 0, donors: new Set<string>() };
              statsByCamp.set(cid, cur);
            }
            cur.count += 1;
            cur.netMicro5 += netMicro5;
            cur.donors.add(resolveDonorKey(d, i));
          }

          const hydrated = (campRes?.results || [])
            .map((row: any) => {
              const cid = Number(row.id);
              const agg = statsByCamp.get(cid);
              const netMicro5 = agg ? agg.netMicro5 : 0;
              const count = agg ? agg.count : 0;
              const donorCount = agg ? agg.donors.size : 0;
              const goalVal = Number(row?.goal_amount ?? row?.goal ?? 0);
              const hasGoal =
                row?.has_goal === undefined || row?.has_goal === null
                  ? goalVal > 0
                  : isTruthyFlag(row.has_goal);

              return {
                ...row,
                id: cid,
                images: safeParse(row.images) ?? [],
                author: safeParse(row.author),
                fundraiser: safeParse(row.fundraiser),
                tags: safeParse(row.tags) ?? [],
                collaborators: safeParse(row.collaborators) ?? [],
                is_featured: isTruthyFlag(row.is_featured),
                has_goal: hasGoal,
                is_paused: isTruthyFlag(row.is_paused),
                is_hidden: isTruthyFlag(row.is_hidden),
                is_launched: isTruthyFlag(row.is_launched),
                is_ended: isTruthyFlag(row.is_ended),
                paid_donations_count: count,
                number_of_contributions: count,
                paid_donors_count: donorCount,
                number_of_contributors: donorCount,
                net_raised: micro5ToExactNumber(netMicro5),
                net_raised_exact: micro5ToFixed5String(netMicro5),
              };
            })
            .filter(
              (c: any) =>
                (requestedStatus === "trash" || requestedStatus === "trashed"
                  ? isListedAsFundraiser(
                      { ...c, status: "published" },
                      auth.userId
                    )
                  : isListedAsFundraiser(c, auth.userId)) &&
                matchesCampaignFilters(c, requestedStatus, search)
            );

          return NextResponse.json(
            {
              success: true,
              data: hydrated,
              total: hydrated.length,
              user_id: auth.userId,
            },
            { status: 200, headers: D1_EDGE_HEADERS }
          );
        }
      } catch (d1Err) {
        console.error(
          "D1 DASHBOARD CAMPAIGNS FAILED, FALLING BACK TO WP:",
          d1Err
        );
      }
    }

    // 2. Automatic WordPress API Fallback (Strictly `isListedAsFundraiser`)
    const wpOwned = await ownedCampaigns(req, auth.userId);
    const filteredWp = (Array.isArray(wpOwned) ? wpOwned : []).filter(
      (c: any) => matchesCampaignFilters(c, requestedStatus, search)
    );

    return NextResponse.json(
      {
        success: true,
        data: filteredWp,
        total: filteredWp.length,
        user_id: auth.userId,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Hiilbox-Source": "WP-Fallback",
        },
      }
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Unable to load campaigns.",
      },
      { status: 500 }
    );
  }
}