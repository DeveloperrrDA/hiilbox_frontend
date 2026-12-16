
import { loadCheckoutConfig } from "./_config";

export type Rate = {
  gateway: string | number;
  platform: string | number;
};

export type RateResponse = {
  success: boolean;
  data: Record<string, Rate>;
};

export async function loadCheckoutRates(
  _existingToken?: string
): Promise<RateResponse> {
  const config = await loadCheckoutConfig();

  return config.rates;
}
