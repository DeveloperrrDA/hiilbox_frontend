import { Env } from "./utils";
import { syncCampaigns } from "./syncCampaigns";
import { syncDonations } from "./syncDonations";
import { syncDonors } from "./syncDonors";
import { syncDonorMeta } from "./syncDonorMeta";
import { syncFundraisers } from "./syncFundraisers";
import { syncWithdrawalRequests } from "./syncWithdrawals";
import {
  syncFundraiserWallets,
  syncSingleFundraiserWallet,
} from "./syncFundraiserWallets";
import { syncMetadata } from "./syncMetadata";
import { syncCampaignUpdates } from "./syncCampaignUpdates";
import { syncUsers } from "./syncUsers";
import { syncFundraiserKyc } from "./syncFundraiserKyc";
import { syncFundraiserMeta } from "./syncFundraiserMeta";
import { syncActivities } from "./syncActivities";

const WP_URL = "https://cms.hiilbox.com/wp-json/growfund-currency-manager/v1";

async function buildWpHeaders(env: Env): Promise<Record<string, string>> {
  const tokenRes = await fetch(`${WP_URL}/auth/system-token`, {
    method: "POST",
    headers: { "X-API-Key": env.GROWFUND_CLIENT_API_KEY },
  });
  const tokenData = (await tokenRes.json()) as any;
  const system_access_token = tokenData?.system_access_token;

  if (!system_access_token) {
    throw new Error("Failed to get system token");
  }

  return {
    Authorization: `Bearer ${system_access_token}`,
    "X-API-Key": env.GROWFUND_CLIENT_API_KEY,
  };
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runSequentialSync(env));
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const singleFundraiserId = Number(url.searchParams.get("fundraiser_id") || 0);

    // Targeted instant sync for a single fundraiser wallet + withdrawals
    if (singleFundraiserId > 0) {
      ctx.waitUntil(
        (async () => {
          const headers = await buildWpHeaders(env);
          await syncWithdrawalRequests(env, WP_URL, headers);
          await syncSingleFundraiserWallet(
            env,
            WP_URL,
            headers,
            singleFundraiserId
          );
        })().catch((e) => console.error("Single wallet sync failed:", e))
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: `Wallet & withdrawals sync queued for fundraiser #${singleFundraiserId}.`,
        }),
        { status: 202, headers: { "Content-Type": "application/json" } }
      );
    }

    ctx.waitUntil(
      runSequentialSync(env).catch((e) =>
        console.error("Background sync failed:", e)
      )
    );

    return new Response(
      "Sequential sync started in the background! Check your Cloudflare Worker logs to watch the progress in real-time.",
      { status: 202 }
    );
  },
};

async function runSequentialSync(env: Env) {
  const headers = await buildWpHeaders(env);

  // Execute strictly one by one to protect Edge memory and CMS limits
  await syncCampaigns(env, WP_URL, headers);
  await syncDonations(env, WP_URL, headers);
  await syncDonors(env, WP_URL, headers);
  await syncDonorMeta(env);
  await syncFundraisers(env, WP_URL, headers);
  await syncFundraiserMeta(env);
  await syncWithdrawalRequests(env, WP_URL, headers);
  await syncFundraiserWallets(env, WP_URL, headers);
  await syncMetadata(env, WP_URL, headers);
  await syncCampaignUpdates(env, WP_URL, headers);
  await syncUsers(env, WP_URL, headers);
  await syncFundraiserKyc(env, WP_URL, headers);
  await syncActivities(env, WP_URL, headers);
}