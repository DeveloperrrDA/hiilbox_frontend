import {
  gfcmHeaders,
  gfcmUrl,
  systemToken,
} from "./_server";

import { createTimedCache } from "./_cache";

export type Rate = {
  gateway: string | number;
  platform: string | number;
};

export type RateResponse = {
  success?: boolean;
  data?: Record<string, Rate>;
};

const getCachedRates =
  createTimedCache<RateResponse>();

export async function loadCheckoutRates(
  existingToken?: string
): Promise<RateResponse> {
  return getCachedRates(async () => {
    const started = Date.now();

    const token = existingToken || await systemToken();

    const response = await fetch(
      gfcmUrl("/platform-rates"),
      {
        headers: gfcmHeaders(token),
        cache: "no-store",
      }
    );

    const data = (await response
      .json()
      .catch(() => null)) as RateResponse | null;

    if (
      !response.ok ||
      data?.success !== true ||
      !data.data ||
      typeof data.data !== "object" ||
      Array.isArray(data.data)
    ) {
      throw new Error(
        "Could not verify current processing fees."
      );
    }

    console.log(
      `[Checkout] Platform rates fetched in ${
        Date.now() - started
      }ms`
    );

    return data;
  }, 60_000);
}