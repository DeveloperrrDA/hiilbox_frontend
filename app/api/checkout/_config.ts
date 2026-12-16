
import "server-only";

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

const CONFIG_TTL_MS = 60_000;

const getCachedConfig =
  createTimedCache<CheckoutConfig>();

export async function loadCheckoutConfig():
  Promise<CheckoutConfig> {

  return getCachedConfig(async () => {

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
        redirect: "error",
      }
    );

    const data = (
      await response.json().catch(() => null)
    ) as CheckoutConfig | null;

    if (
      !response.ok ||
      data?.success !== true ||
      data.currencies?.success !== true ||
      !data.currencies.data ||
      typeof data.currencies.data !== "object" ||
      Array.isArray(data.currencies.data) ||
      data.rates?.success !== true ||
      !data.rates.data ||
      typeof data.rates.data !== "object" ||
      Array.isArray(data.rates.data)
    ) {
      throw new Error(
        "Unable to verify checkout configuration."
      );
    }

    console.log(
      `[Checkout] Combined configuration fetched in ${
        Date.now() - started
      }ms`
    );

    return data;

  }, CONFIG_TTL_MS);
}
