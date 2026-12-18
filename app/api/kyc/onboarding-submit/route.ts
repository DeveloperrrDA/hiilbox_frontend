import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import {
  apiBase,
  combinedHeaders,
  getSystemToken,
  growfundJson,
} from "../../dashboard/campaigns/_server";

const TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const ALLOWED_FILE_KEYS = [
  "gfcm_kyc_id_upload",
  "gfcm_kyc_fundraiser_id",
  "gfcm_kyc_org_cert",
  "gfcm_kyc_auth_id",
] as const;

async function getKycTurnstileSecret(): Promise<string> {
  const fromProcess = (process.env.KYC_TURNSTILE_SECRET_KEY || "").trim();
  if (fromProcess) return fromProcess;

  try {
    const { env } = await getCloudflareContext({ async: true });
    const typed = env as Record<string, unknown> | undefined;
    return String(typed?.KYC_TURNSTILE_SECRET_KEY ?? "").trim();
  } catch {
    return "";
  }
}

async function verifyKycTurnstile(
  request: NextRequest,
  token: string
): Promise<{ ok: boolean; reason?: string; codes?: string[] }> {
  if (!token) return { ok: false, reason: "MISSING_TOKEN" };

  const secretKey = await getKycTurnstileSecret();
  if (!secretKey) return { ok: false, reason: "MISSING_SECRET_KEY" };

  const clientIp =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "";

  const body = new URLSearchParams();
  body.set("secret", secretKey);
  body.set("response", token);
  if (clientIp) body.set("remoteip", clientIp);

  const res = await fetch(TURNSTILE_SITEVERIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  const data = (await res.json().catch(() => null)) as {
    success?: boolean;
    action?: string;
    "error-codes"?: string[];
  } | null;

  if (!res.ok || !data?.success) {
    return {
      ok: false,
      reason: "SITEVERIFY_FAILED",
      codes: data?.["error-codes"] ?? [],
    };
  }
  if (data.action && data.action !== "fundraiser_kyc") {
    return { ok: false, reason: "ACTION_MISMATCH" };
  }
  return { ok: true };
}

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
    return [
      String(formData.get("gfcm_kyc_bank_name") ?? "").trim(),
      String(formData.get("gfcm_kyc_bank_account_name") ?? "").trim(),
      String(formData.get("gfcm_kyc_bank_account_number") ?? "").trim(),
      String(formData.get("swift_bic") ?? "").trim(),
      currency,
    ]
      .filter(Boolean)
      .join(", ");
  }

  return [
    String(formData.get("gfcm_kyc_mobile_provider") ?? "").trim(),
    String(formData.get("gfcm_kyc_mobile_name") ?? "").trim(),
    String(formData.get("gfcm_kyc_mobile_number") ?? "").trim(),
    currency,
  ]
    .filter(Boolean)
    .join(", ");
}

async function uploadKycFileWithAuth(
  file: File,
  primaryHeaders: Record<string, string>,
  fallbackHeaders?: Record<string, string>
): Promise<string> {
  const attempt = async (authHeaders: Record<string, string>) => {
    const mediaForm = new FormData();
    mediaForm.append("images[]", file);

    const headers: Record<string, string> = { ...authHeaders };
    delete headers["Content-Type"];

    const res = await fetch(`${apiBase}/media`, {
      method: "POST",
      headers,
      body: mediaForm,
      cache: "no-store",
    });

    const data: any = await res.json().catch(() => null);
    return { res, data };
  };

  let { res, data } = await attempt(primaryHeaders);

  if (
    fallbackHeaders &&
    (res.status === 401 || res.status === 403)
  ) {
    ({ res, data } = await attempt(fallbackHeaders));
  }

  if (!res.ok || data?.success === false) {
    throw new Error(data?.message || "Unable to upload KYC document.");
  }

  const uploaded = Array.isArray(data?.images)
    ? data.images[0]
    : Array.isArray(data?.data?.images)
      ? data.data.images[0]
      : null;

  const ref = String(uploaded?.url || uploaded?.id || "").trim();
  if (!ref) {
    throw new Error("Uploaded KYC document returned no file URL.");
  }
  return ref;
}

export async function POST(request: NextRequest) {
  const headers = { "Cache-Control": "no-store, private" };

  try {
    const formData = await request.formData();

    const fundraiserId = Number(
      formData.get("fundraiser_id") ?? formData.get("uid") ?? 0
    );
    const turnstileToken = String(
      formData.get("cf-turnstile-response") ??
        formData.get("turnstile_token") ??
        ""
    ).trim();

    const authHeader = request.headers.get("Authorization") || "";
    const userBearer = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";

    if (!Number.isSafeInteger(fundraiserId) || fundraiserId <= 0) {
      return NextResponse.json(
        {
          success: false,
          code: "MISSING_FUNDRAISER_ID",
          message:
            "Missing fundraiser ID. Please open the KYC link sent to your email.",
        },
        { status: 400, headers }
      );
    }

    const turnstileCheck = await verifyKycTurnstile(request, turnstileToken);
    if (!turnstileCheck.ok) {
      console.error("[KYC Onboarding Submit] Turnstile rejected:", turnstileCheck);
      return NextResponse.json(
        {
          success: false,
          code: turnstileCheck.reason || "TURNSTILE_FAILED",
          message: "Security verification expired or failed. Please try again.",
        },
        { status: 403, headers }
      );
    }

    const sysToken = await getSystemToken(request.nextUrl.origin);
    const sysHeaders = combinedHeaders(sysToken);
    const userHeaders = userBearer
      ? { ...sysHeaders, Authorization: `Bearer ${userBearer}` }
      : undefined;

    // Prevent unauthenticated overwrite if KYC is already submitted or approved
    if (!userBearer) {
      const checkUrl = `${apiBase}/fundraiser/kyc?fundraiser_id=${fundraiserId}&user_id=${fundraiserId}`;
      const { response: checkRes, data: checkData }: any = await growfundJson(
        checkUrl,
        {
          method: "GET",
          headers: sysHeaders,
        }
      );

      const existingStatus = String(
        checkData?.status ?? checkData?.data?.status ?? ""
      )
        .trim()
        .toLowerCase();

      if (
        checkRes.ok &&
        ["submitted", "approved", "verified", "active"].includes(existingStatus)
      ) {
        return NextResponse.json(
          {
            success: false,
            code: "KYC_ALREADY_SUBMITTED",
            message:
              "KYC has already been submitted for this account. Please contact support if you need to update it.",
          },
          { status: 403, headers }
        );
      }
    }

    const kycType = String(formData.get("gfcm_kyc_type") ?? "myself");
    const payload: Record<string, any> = {
      fundraiser_id: fundraiserId,
      user_id: fundraiserId,
      gfcm_kyc_consent: true,
    };

    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("gfcm_kyc_") && key !== "swift_bic") continue;
      if (typeof value === "string") {
        payload[key] = value;
      }
    }

    payload.gfcm_kyc_payout_currency =
      kycType === "organization"
        ? String(
            formData.get("gfcm_kyc_payout_currency_org") ||
              formData.get("gfcm_kyc_payout_currency") ||
              "USD"
          )
        : String(formData.get("gfcm_kyc_payout_currency") || "USD");
    payload.gfcm_kyc_consent = true;

    for (const fileKey of ALLOWED_FILE_KEYS) {
      const entry = formData.get(fileKey);
      if (entry instanceof File && entry.size > 0) {
        payload[fileKey] = await uploadKycFileWithAuth(
          entry,
          sysHeaders,
          userHeaders
        );
      }
    }

    // Always authenticate /fundraiser/kyc/submit with API key + system token
    const submitUrl = `${apiBase}/fundraiser/kyc/submit`;
    const { response: kycRes, data: kycData }: any = await growfundJson(
      submitUrl,
      {
        method: "POST",
        headers: {
          ...sysHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }
    );

    if (!kycRes.ok || kycData?.success === false) {
      console.error("[KYC Onboarding Submit] WordPress rejected KYC:", {
        status: kycRes.status,
        data: kycData,
      });
      return NextResponse.json(
        {
          success: false,
          code: "WP_KYC_REJECTED",
          status_code: kycRes.status,
          message:
            kycData?.message ||
            "Unable to submit KYC verification. Please try again.",
        },
        { status: kycRes.status || 400, headers }
      );
    }

    const information = buildKycPayoutInformation(formData);
    if (information) {
      await growfundJson(
        `${apiBase}/fundraiser/update-payout-method?fundraiser_id=${fundraiserId}`,
        {
          method: "POST",
          headers: {
            ...sysHeaders,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            fundraiser_id: fundraiserId,
            type: "others",
            information,
          }),
        }
      ).catch((err) =>
        console.error("[KYC Onboarding Submit] Payout sync error:", err)
      );
    }

    return NextResponse.json(
      {
        success: true,
        status: "submitted",
        redirect: "/login/?kyc=success",
      },
      { headers }
    );
  } catch (err) {
    console.error("[KYC Onboarding Submit] Unexpected error:", err);
    return NextResponse.json(
      {
        success: false,
        code: "ONBOARDING_SUBMIT_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Unable to submit KYC verification.",
      },
      { status: 502, headers }
    );
  }
}