import { getCloudflareContext } from "@opennextjs/cloudflare";

const WP_URL = (
  process.env.NEXT_PUBLIC_WORDPRESS_URL || "https://cms.hiilbox.com"
).replace(/\/$/, "");
const GFCM_URL = (
  process.env.NEXT_PUBLIC_WORDPRESS_API_URL ||
  `${WP_URL}/wp-json/growfund-currency-manager/v1`
).replace(/\/$/, "");

const SYNC_WAIT_CAP_MS = 1_500;

export function wcUrl(path = "") {
  return `${WP_URL}/wp-json/wc/v3${path}`;
}
export function gfcmUrl(path = "") {
  return `${GFCM_URL}${path}`;
}
export function gfcmCheckoutUrl(path = "") {
  return `${WP_URL}/wp-json/gfcm/v1${path}`;
}

export function wcAuthHeader(): string {
  const key = process.env.WOOCOMMERCE_CONSUMER_KEY;
  const secret = process.env.WOOCOMMERCE_CONSUMER_SECRET;
  if (!key || !secret) {
    throw new Error(
      "WooCommerce REST credentials are not configured on the Next.js server."
    );
  }
  return `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}`;
}

let cachedSystemToken: {
  token: string;
  expiresAt: number;
} | null = null;

function getTokenExpiry(token: string): number {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return 0;

    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    );
    const expiry = Number(payload.exp);

    return Number.isFinite(expiry) && expiry > 0 ? expiry * 1000 : 0;
  } catch {
    return 0;
  }
}

export async function systemToken(): Promise<string> {
  const now = Date.now();

  if (cachedSystemToken && cachedSystemToken.expiresAt > now) {
    return cachedSystemToken.token;
  }

  const apiKey = process.env.GROWFUND_CLIENT_API_KEY;
  if (!apiKey) {
    throw new Error("GROWFUND_CLIENT_API_KEY is not configured.");
  }

  const started = Date.now();

  const response = await fetch(gfcmUrl("/auth/system-token"), {
    method: "POST",
    headers: {
      Accept: "application/json",
      "X-API-Key": apiKey,
    },
    cache: "no-store",
  });

  const data: any = await response.json().catch(() => null);

  if (
    !response.ok ||
    typeof data?.system_access_token !== "string" ||
    !data.system_access_token
  ) {
    throw new Error(
      data?.message ?? "Unable to obtain Growfund system token."
    );
  }

  const token = data.system_access_token;
  const expiry = getTokenExpiry(token);

  const safeExpiry = Math.min(expiry - 30_000, Date.now() + 60_000);

  if (safeExpiry > Date.now()) {
    cachedSystemToken = {
      token,
      expiresAt: safeExpiry,
    };
  }

  console.log(
    `[Checkout] System token fetched in ${Date.now() - started}ms`
  );

  return token;
}

export function gfcmHeaders(token: string): HeadersInit {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
    "X-API-Key": process.env.GROWFUND_CLIENT_API_KEY || "",
  };
}

async function runInBackground(task: Promise<void>) {
  try {
    const cfWorkers = await import("cloudflare:workers");
    if (typeof cfWorkers.waitUntil === "function") {
      cfWorkers.waitUntil(task);
      return;
    }
  } catch {
    // Local Node dev runtime fallback
  }
  void task;
}

/**
 * Triggers `sync-worker` (`?donation_id=<id>`) immediately after checkout succeeds
 * so `/donation/<id>` is fetched with `X-API-Key` + `system_access_token` and
 * upserted into D1 right away.
 */
export async function triggerDonationD1Sync(donationId: number): Promise<void> {
  if (!Number.isSafeInteger(donationId) || donationId <= 0) return;

  let serviceBinding: { fetch: typeof fetch } | null = null;
  let workerUrl = (
    process.env.GROWFUND_SYNC_WORKER_URL ||
    process.env.SYNC_WORKER_URL ||
    ""
  ).trim();
  let apiKey = (process.env.GROWFUND_CLIENT_API_KEY || "").trim();

  try {
    const { env } = await getCloudflareContext({ async: true });
    const typed = env as Record<string, any> | undefined;
    if (typed?.SYNC_WORKER && typeof typed.SYNC_WORKER.fetch === "function") {
      serviceBinding = typed.SYNC_WORKER;
    }
    if (!workerUrl && typeof typed?.GROWFUND_SYNC_WORKER_URL === "string") {
      workerUrl = typed.GROWFUND_SYNC_WORKER_URL.trim();
    }
    if (!apiKey && typeof typed?.GROWFUND_CLIENT_API_KEY === "string") {
      apiKey = typed.GROWFUND_CLIENT_API_KEY.trim();
    }
  } catch {
    // Outside Cloudflare Workers context (e.g. local next dev)
  }

  const syncTask = (async () => {
    try {
      const base = (workerUrl || "https://sync-worker.internal").replace(
        /\/$/,
        ""
      );
      const targetUrl = `${base}/?donation_id=${encodeURIComponent(
        String(donationId)
      )}`;
      const headers: Record<string, string> = {
        Accept: "application/json",
        ...(apiKey ? { "X-API-Key": apiKey } : {}),
      };

      const res = serviceBinding
        ? await serviceBinding.fetch(targetUrl, { method: "POST", headers })
        : workerUrl
          ? await fetch(targetUrl, {
              method: "POST",
              headers,
              cache: "no-store",
            })
          : null;

      if (!res) {
        console.warn(
          `[Checkout] Skipped instant D1 sync for donation #${donationId}: bind SYNC_WORKER in wrangler.jsonc or set GROWFUND_SYNC_WORKER_URL.`
        );
        return;
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        console.warn(
          `[Checkout] sync-worker returned HTTP ${res.status} for donation #${donationId}:`,
          errBody
        );
      } else {
        console.log(
          `[Checkout] Donation #${donationId} synced to D1 immediately.`
        );
      }
    } catch (err) {
      console.warn(
        `[Checkout] Instant D1 sync failed for donation #${donationId}:`,
        err
      );
    }
  })();

  await runInBackground(syncTask);

  await Promise.race([
    syncTask,
    new Promise<void>((resolve) => setTimeout(resolve, SYNC_WAIT_CAP_MS)),
  ]);
}