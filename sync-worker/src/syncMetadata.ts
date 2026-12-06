import { Env } from "./utils";
import { recalculateTotalPayableMetadata } from "./syncFundraiserWallets";

export async function syncMetadata(
  env: Env,
  _WP_URL?: string,
  _headers?: Record<string, string>
) {
  const totalPayable = await recalculateTotalPayableMetadata(env);
  console.log(`Successfully calculated Total Payable from D1: ${totalPayable}`);
}