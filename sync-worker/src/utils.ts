export interface Env {
  growfund_db: D1Database;
  GROWFUND_CLIENT_API_KEY: string;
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
  const glue = urlBase.includes("?") ? "&" : "?";
  const firstRes = await fetch(
    `${urlBase}${glue}page=1&per_page=${limit}`,
    { headers }
  );

  if (!firstRes.ok) {
    throw new Error(
      `WP fetch failed (${firstRes.status}) for ${urlBase} (page 1)`
    );
  }

  const firstJson = (await firstRes.json()) as any;
  if (firstJson && typeof firstJson === "object" && firstJson.success === false) {
    throw new Error(
      firstJson.message || `WP API returned success=false for ${urlBase}`
    );
  }

  const results = [...extractPageRows(firstJson)];
  const total = extractTotalCount(firstJson, results.length);
  const totalPages = Math.ceil(total / limit);

  if (totalPages > 1) {
    // Fetch remaining pages in batches of 4 to avoid overwhelming WP / Worker limits
    const CONCURRENCY = 4;
    for (let startPage = 2; startPage <= totalPages; startPage += CONCURRENCY) {
      const endPage = Math.min(totalPages, startPage + CONCURRENCY - 1);
      const pagePromises: Promise<any[]>[] = [];

      for (let page = startPage; page <= endPage; page += 1) {
        pagePromises.push(
          fetch(`${urlBase}${glue}page=${page}&per_page=${limit}`, {
            headers,
          }).then(async (r) => {
            if (!r.ok) {
              throw new Error(
                `WP fetch failed (${r.status}) for ${urlBase} (page ${page})`
              );
            }
            const j = (await r.json()) as any;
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