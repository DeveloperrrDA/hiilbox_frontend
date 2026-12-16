export interface Env {
  growfund_db: D1Database;
  GROWFUND_CLIENT_API_KEY: string;
}

const FETCH_TIMEOUT_MS = 15_000;
const OVERLOAD_COOLDOWN_MS = 30_000;
const OVERLOAD_STATUS_CODES = new Set([502, 503, 504, 520, 521, 522, 523, 524]);

let bulkCircuitOpenUntil = 0;
let bulkCircuitReason = "";

export function resetBulkCircuitBreakerIfExpired(): void {
  if (bulkCircuitOpenUntil > 0 && Date.now() >= bulkCircuitOpenUntil) {
    bulkCircuitOpenUntil = 0;
    bulkCircuitReason = "";
  }
}

function tripBulkCircuitBreaker(reason: string): void {
  bulkCircuitOpenUntil = Date.now() + OVERLOAD_COOLDOWN_MS;
  bulkCircuitReason = reason;
}

export async function fetchWpJson(
  url: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<{ status: number; data: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === "AbortError" || err.name === "TimeoutError");
    const msg = isAbort
      ? `WP request timed out after ${timeoutMs}ms for ${url}`
      : `WP network error for ${url}: ${err instanceof Error ? err.message : String(err)}`;
    tripBulkCircuitBreaker(msg);
    throw new Error(msg);
  } finally {
    clearTimeout(timer);
  }

  const rawText = await res.text();
  let parsed: any = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  const isDbDown =
    res.status >= 500 &&
    rawText.toLowerCase().includes("error establishing a database connection");

  if (OVERLOAD_STATUS_CODES.has(res.status) || isDbDown) {
    const snippet = rawText.replace(/\s+/g, " ").slice(0, 120);
    const reason = `WP origin overloaded (HTTP ${res.status}) for ${url}: ${snippet}`;
    tripBulkCircuitBreaker(reason);
    throw new Error(reason);
  }

  if (!res.ok) {
    const detail =
      (parsed && typeof parsed?.message === "string" && parsed.message) ||
      rawText.replace(/\s+/g, " ").slice(0, 140) ||
      `HTTP ${res.status}`;
    throw new Error(`WP fetch failed (${res.status}) for ${url}: ${detail}`);
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error(
      `WP returned non-JSON response (${res.status}) for ${url}`
    );
  }

  return { status: res.status, data: parsed };
}

function extractPageRows(payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data?.results)) return payload.data.results;
  if (Array.isArray(payload?.paginated?.results)) return payload.paginated.results;
  if (Array.isArray(payload?.results)) return payload.results;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

function extractTotalCount(payload: any, fallbackLength: number): number {
  const candidates = [
    payload?.total,
    payload?.data?.total,
    payload?.paginated?.total,
    payload?.pagination?.total,
    payload?.data?.pagination?.total,
    payload?.overall,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return fallbackLength;
}

export async function fetchAllPages(
  urlBase: string,
  headers: Record<string, string>,
  limit: number
) {
  resetBulkCircuitBreakerIfExpired();
  if (Date.now() < bulkCircuitOpenUntil) {
    throw new Error(
      `[CIRCUIT OPEN] Skipping ${urlBase} while WP recovers (${bulkCircuitReason})`
    );
  }

  const glue = urlBase.includes("?") ? "&" : "?";
  const { data: firstJson } = await fetchWpJson(
    `${urlBase}${glue}page=1&per_page=${limit}`,
    { headers }
  );

  if (firstJson && typeof firstJson === "object" && firstJson.success === false) {
    throw new Error(
      firstJson.message || `WP API returned success=false for ${urlBase}`
    );
  }

  const results = [...extractPageRows(firstJson)];
  const total = extractTotalCount(firstJson, results.length);
  const totalPages = Math.ceil(total / limit);

  if (totalPages > 1) {
    // Keep concurrency at 2 to protect WordPress PHP workers & MySQL connections
    const CONCURRENCY = 2;
    for (let startPage = 2; startPage <= totalPages; startPage += CONCURRENCY) {
      if (Date.now() < bulkCircuitOpenUntil) {
        throw new Error(
          `[CIRCUIT OPEN] Aborting remaining pages for ${urlBase} (${bulkCircuitReason})`
        );
      }

      const endPage = Math.min(totalPages, startPage + CONCURRENCY - 1);
      const pagePromises: Promise<any[]>[] = [];

      for (let page = startPage; page <= endPage; page += 1) {
        pagePromises.push(
          fetchWpJson(`${urlBase}${glue}page=${page}&per_page=${limit}`, {
            headers,
          }).then(({ data: j }) => {
            if (j && typeof j === "object" && j.success === false) {
              throw new Error(
                j.message ||
                  `WP API returned success=false for ${urlBase} (page ${page})`
              );
            }
            return extractPageRows(j);
          })
        );
      }

      const batchPages = await Promise.all(pagePromises);
      for (const pageRows of batchPages) {
        results.push(...pageRows);
      }
    }
  }

  return results;
}