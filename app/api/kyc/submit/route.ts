import { NextRequest, NextResponse } from "next/server";
import {
  apiBase,
  combinedHeaders,
  getSystemToken,
  growfundJson,
} from "../../dashboard/campaigns/_server";

const CMS_URL = (
  process.env.NEXT_PUBLIC_WORDPRESS_URL ||
  process.env.WORDPRESS_URL ||
  "https://cms.hiilbox.com"
).replace(/\/$/, "");

function buildKycPayoutInformation(formData: FormData): string {
  const kycType = String(formData.get("gfcm_kyc_type") ?? "").trim();
  const payoutMethod = String(
    formData.get("gfcm_kyc_payout_method") ?? "mobile_money"
  ).trim();

  const currencyRaw =
    kycType === "organization"
      ? formData.get("gfcm_kyc_payout_currency_org") ||
        formData.get("gfcm_kyc_payout_currency")
      : formData.get("gfcm_kyc_payout_currency");
  const currency = String(currencyRaw || "USD").trim();

  if (payoutMethod === "bank") {
    const bankName = String(formData.get("gfcm_kyc_bank_name") ?? "").trim();
    const accountName = String(
      formData.get("gfcm_kyc_bank_account_name") ?? ""
    ).trim();
    const accountNumber = String(
      formData.get("gfcm_kyc_bank_account_number") ?? ""
    ).trim();
    const swiftBic = String(formData.get("swift_bic") ?? "").trim();

    return [bankName, accountName, accountNumber, swiftBic, currency]
      .filter(Boolean)
      .join(", ");
  }

  const provider = String(
    formData.get("gfcm_kyc_mobile_provider") ?? ""
  ).trim();
  const mobileName = String(formData.get("gfcm_kyc_mobile_name") ?? "").trim();
  const mobileNumber = String(
    formData.get("gfcm_kyc_mobile_number") ?? ""
  ).trim();

  return [provider, mobileName, mobileNumber, currency]
    .filter(Boolean)
    .join(", ");
}

export async function POST(request: NextRequest) {
  const headers = {
    "Cache-Control": "no-store, private",
  };

  try {
    const formData = await request.formData();

    const uid = String(formData.get("uid") ?? "");
    const token = String(formData.get("token") ?? "");
    const nonce = String(formData.get("nonce") ?? "");
    const turnstile = String(formData.get("cf-turnstile-response") ?? "");

    if (
      !/^[1-9]\d*$/.test(uid) ||
      !/^[a-zA-Z0-9]{20}$/.test(token) ||
      !nonce ||
      !turnstile
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Missing or invalid KYC security information.",
        },
        { status: 400, headers }
      );
    }

    const outgoing = new FormData();

    outgoing.set("action", "gfcm_submit_kyc");
    outgoing.set("uid", uid);
    outgoing.set("token", token);
    outgoing.set("nonce", nonce);
    outgoing.set("cf-turnstile-response", turnstile);

    const allowedFiles = new Set([
      "gfcm_kyc_id_upload",
      "gfcm_kyc_fundraiser_id",
      "gfcm_kyc_org_cert",
      "gfcm_kyc_auth_id",
    ]);

    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("gfcm_kyc_") && key !== "swift_bic") continue;

      if (typeof value === "string") {
        outgoing.set(key, value);
      } else if (allowedFiles.has(key) && value.size > 0) {
        outgoing.set(key, value);
      }
    }

    const response = await fetch(`${CMS_URL}/wp-admin/admin-ajax.php`, {
      method: "POST",
      body: outgoing,
      cache: "no-store",
      redirect: "error",
    });

    const result = (await response.json()) as {
      success?: boolean;
      data?: {
        message?: string;
        redirect?: string;
      };
    };

    if (!response.ok || result.success !== true) {
      return NextResponse.json(
        {
          success: false,
          message:
            result?.data?.message ||
            "KYC submission failed. Please try again.",
        },
        { status: 400, headers }
      );
    }

    // Sync chosen KYC payout details into fundraiser payout settings using system token + API key
    const information = buildKycPayoutInformation(formData);
    if (information) {
      try {
        const fundraiserId = Number(uid);
        const sysToken = await getSystemToken(request.nextUrl.origin);
        const payoutUrl = `${CMS_URL}/wp-json/growfund-currency-manager/v1/fundraiser/update-payout-method?fundraiser_id=${fundraiserId}`;

        const { response: payoutRes, data: payoutData } = await growfundJson(
          payoutUrl,
          {
            method: "POST",
            headers: {
              ...combinedHeaders(sysToken),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              fundraiser_id: fundraiserId,
              type: "others",
              information,
            }),
          }
        );

        if (!payoutRes.ok) {
          console.error(
            "[KYC Submit] Failed to sync fundraiser payout method:",
            payoutData
          );
        }
      } catch (syncErr) {
        console.error(
          "[KYC Submit] Error calling fundraiser/update-payout-method:",
          syncErr
        );
      }
    }

    return NextResponse.json(
      {
        success: true,
        status: "submitted",
        redirect: "/login/?kyc=success",
      },
      { headers }
    );
  } catch {
    return NextResponse.json(
      {
        success: false,
        message: "Unable to submit KYC verification.",
      },
      { status: 502, headers }
    );
  }
}