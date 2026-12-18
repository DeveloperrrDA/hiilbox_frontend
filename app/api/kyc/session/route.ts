import { NextRequest, NextResponse } from "next/server";

const CMS_URL = "https://cms.hiilbox.com";

export async function POST(request: NextRequest) {
  const headers = {
    "Cache-Control": "no-store, private",
  };

  try {
    const body = (await request.json()) as {
  uid?: string | number;
  token?: string;
};

    const uid = String(body.uid ?? "");
    const token = String(body.token ?? "");

    if (
      !/^[1-9]\d*$/.test(uid) ||
      !/^[a-zA-Z0-9]{20}$/.test(token)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid KYC verification link.",
        },
        { status: 400, headers }
      );
    }

    const url = new URL("/fundraiser-kyc/", CMS_URL);
    url.searchParams.set("uid", uid);
    url.searchParams.set("token", token);
    url.searchParams.set("gfcm_internal", "1");

    const response = await fetch(url.toString(), {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      headers: {
        Accept: "text/html",
        "X-Hiilbox-Kyc-Proxy": "1",
      },
    });

    if (!response.ok) {
      throw new Error("Unable to connect to the CMS.");
    }

    const html = await response.text();

    const formExists =
      /id=["']gfcm-kyc-form["']/.test(html);

    if (!formExists) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid or expired KYC link.",
        },
        { status: 403, headers }
      );
    }

    const paramsMatch = html.match(
      /(?:var\s+)?gfcm_kyc_params\s*=\s*(\{[^;]*?\})\s*;/
    );

    if (!paramsMatch) {
      throw new Error("KYC configuration not found.");
    }

    const params = JSON.parse(paramsMatch[1]);

    if (typeof params.nonce !== "string" || !params.nonce) {
      throw new Error("KYC security nonce not found.");
    }

    return NextResponse.json(
      {
        success: true,
        nonce: params.nonce,
      },
      { headers }
    );
  } catch {
    return NextResponse.json(
      {
        success: false,
        message: "Unable to initialize KYC verification.",
      },
      { status: 502, headers }
    );
  }
}