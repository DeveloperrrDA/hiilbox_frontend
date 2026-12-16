
import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createTimedCache } from "./_cache";

export type CheckoutRate = {
  gateway: string | number;
  platform: string | number;
};

export type CheckoutConfig = {
  success: true;
  currencies: {
    success: true;
    data: Record<string, unknown>;
  };
  rates: {
    success: true;
    data: Record<string, CheckoutRate>;
  };
};

type CachedConfig = {
  value: CheckoutConfig;
  expiresAt: number;
};

type ConfigKV = {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options: { expirationTtl: number }
  ): Promise<void>;
};

const CONFIG_TTL_MS = 60_000;
const CACHE_KEY = "hiilbox:checkout:config:v1";

const getCachedConfig =
  createTimedCache<CachedConfig>();

function isValidConfig(
  data: any
): data is CheckoutConfig {
  return (
    data?.success === true &&
    data.currencies?.success === true &&
    !!data.currencies.data &&
    typeof data.currencies.data === "object" &&
    !Array.isArray(data.currencies.data) &&
    data.rates?.success === true &&
    !!data.rates.data &&
    typeof data.rates.data === "object" &&
    !Array.isArray(data.rates.data)
  );
}

async function getKV(): Promise<ConfigKV | null> {
  try {
    const { env } = await getCloudflareContext({
      async: true,
    });

    return (
      (env as unknown as {
        HIILBOX_CACHE?: ConfigKV;
      }).HIILBOX_CACHE ?? null
    );
  } catch {
    return null;
  }
}

async function fetchCheckoutConfig():
  Promise<CachedConfig> {

  const started = Date.now();

  const secret = (
    process.env.HIILBOX_CHECKOUT_SECRET || ""
  ).trim();

  if (!secret) {
    throw new Error(
      "Checkout configuration secret is missing."
    );
  }

  const response = await fetch(
    "https://cms.hiilbox.com/wp-json/hiilbox/v1/checkout-config",
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        "X-Hiilbox-Secret": secret,
      },
      cache: "no-store",
      redirect: "manual",
    }
  );

  const data = await response.json().catch(() => null);

  if (!response.ok || !isValidConfig(data)) {
    throw new Error(
      "Unable to verify checkout configuration."
    );
  }

  console.log(
    `[Checkout] Combined configuration fetched in ${
      Date.now() - started
    }ms`
  );

  return {
    value: data,
    expiresAt: Date.now() + CONFIG_TTL_MS,
  };
}

async function loadSharedConfig():
  Promise<CachedConfig> {

  const started = Date.now();
  const kv = await getKV();

  if (kv) {
    try {
      const raw = await kv.get(CACHE_KEY);

      if (raw) {
        const cached = JSON.parse(raw) as CachedConfig;

        if (
          cached.expiresAt > Date.now() &&
          isValidConfig(cached.value)
        ) {
          console.log(
            `[Checkout] KV configuration cache HIT in ${
              Date.now() - started
            }ms`
          );

          return cached;
        }
      }
    } catch {
      console.warn(
        "[Checkout] KV configuration read failed."
      );
    }
  }

  console.log(
    "[Checkout] Shared configuration cache MISS"
  );

  const fresh = await fetchCheckoutConfig();

  if (kv) {
    try {
      await kv.put(
        CACHE_KEY,
        JSON.stringify(fresh),
        {
          expirationTtl: 60,
        }
      );

      console.log(
        "[Checkout] Configuration saved to KV"
      );
    } catch {
      console.warn(
        "[Checkout] KV configuration write failed."
      );
    }
  }

  return fresh;
}

export async function loadCheckoutConfig():
  Promise<CheckoutConfig> {

  const cached = await getCachedConfig(
    loadSharedConfig,
    CONFIG_TTL_MS
  );

  if (cached.expiresAt > Date.now()) {
    return cached.value;
  }

  // Do not extend the lifetime of financial configuration
  // simply because it was copied from KV into memory.
  const fresh = await loadSharedConfig();

  return fresh.value;
}
