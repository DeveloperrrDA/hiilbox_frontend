import { NextRequest, NextResponse } from "next/server";

const CMS_URL = "https://cms.hiilbox.com";

export async function POST(request: NextRequest) {
  const headers = {
    "Cache-Control": "no-store, private",
  };

  try {
    const formData = await request.formData();

    const uid = String(formData.get("uid") ?? "");
    const token = String(formData.get("token") ?? "");
    const nonce = String(formData.get("nonce") ?? "");

    const turnstile = String(
      formData.get("cf-turnstile-response") ?? ""
    );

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
      if (!key.startsWith("gfcm_kyc_")) continue;

      if (typeof value === "string") {
        outgoing.set(key, value);
      } else if (allowedFiles.has(key) && value.size > 0) {
        outgoing.set(key, value);
      }
    }

    const response = await fetch(
      `${CMS_URL}/wp-admin/admin-ajax.php`,
      {
        method: "POST",
        body: outgoing,
        cache: "no-store",
        redirect: "error",
      }
    );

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