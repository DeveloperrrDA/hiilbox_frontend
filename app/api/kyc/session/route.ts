import { NextRequest, NextResponse } from "next/server";

const CMS_URL = "https://cms.hiilbox.com";

function extractJsonObjectAfter(source: string, markerRegex: RegExp): string | null {
  const match = markerRegex.exec(source);
  if (!match) return null;

  const start = source.indexOf("{", match.index + match[0].length - 1);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }

  return null;
}

export async function POST(request: NextRequest) {
  const headers = {
    "Cache-Control": "no-store, private",
  };

  try {
    const body = (await request.json()) as {
      uid?: string | number;
      token?: string;
    };

    const uid = String(body.uid ?? "").trim();
    const token = String(body.token ?? "").trim();

    if (!/^[1-9]\d*$/.test(uid) || !/^[a-zA-Z0-9]{20}$/.test(token)) {
      return NextResponse.json(
        {
          success: false,
          code: "INVALID_PARAMS",
          message: "Invalid KYC verification link.",
        },
        { status: 400, headers }
      );
    }

    const url = new URL("/fundraiser-kyc/", CMS_URL);
    url.searchParams.set("uid", uid);
    url.searchParams.set("token", token);
    url.searchParams.set("gfcm_internal", "1");
    url.searchParams.set("_cb", String(Date.now()));

    const response = await fetch(url.toString(), {
      method: "GET",
      cache: "no-store",
      redirect: "manual",
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "X-Hiilbox-Kyc-Proxy": "1",
        "Cache-Control": "no-cache",
      },
    });

    // Catch redirects explicitly instead of letting redirect:"error" throw a generic 502
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location") || "";
      console.error("[kyc/session] CMS redirected internal KYC fetch:", {
        status: response.status,
        location,
      });
      return NextResponse.json(
        {
          success: false,
          code: "CMS_REDIRECTED",
          status_code: response.status,
          location,
          message:
            "KYC initialization was redirected by the CMS. Bypass the redirect when gfcm_internal=1 is present.",
        },
        { status: 502, headers }
      );
    }

    if (!response.ok) {
      console.error("[kyc/session] CMS returned non-OK status:", {
        status: response.status,
      });
      return NextResponse.json(
        {
          success: false,
          code: "CMS_HTTP_ERROR",
          status_code: response.status,
          message: `Unable to connect to the CMS (${response.status}).`,
        },
        { status: 502, headers }
      );
    }

    const html = await response.text();

    const formExists = /id=["']gfcm-kyc-form["']/.test(html);
    if (!formExists) {
      return NextResponse.json(
        {
          success: false,
          code: "FORM_NOT_FOUND",
          message: "Invalid or expired KYC link.",
        },
        { status: 403, headers }
      );
    }

    const rawParamsJson = extractJsonObjectAfter(
      html,
      /(?:(?:var|let|const|window\.)\s*)?gfcm_kyc_params\s*=\s*\{/
    );

    if (!rawParamsJson) {
      console.error("[kyc/session] gfcm_kyc_params not found in HTML");
      return NextResponse.json(
        {
          success: false,
          code: "PARAMS_MISSING",
          message: "KYC configuration not found.",
        },
        { status: 502, headers }
      );
    }

    const params = JSON.parse(rawParamsJson) as { nonce?: unknown };

    if (typeof params.nonce !== "string" || !params.nonce) {
      console.error("[kyc/session] nonce missing in gfcm_kyc_params");
      return NextResponse.json(
        {
          success: false,
          code: "NONCE_MISSING",
          message: "KYC security nonce not found.",
        },
        { status: 502, headers }
      );
    }

    return NextResponse.json(
      {
        success: true,
        nonce: params.nonce,
      },
      { headers }
    );
  } catch (err) {
    console.error("[kyc/session] Unexpected error:", err);
    return NextResponse.json(
      {
        success: false,
        code: "UNEXPECTED_ERROR",
        message: "Unable to initialize KYC verification.",
      },
      { status: 502, headers }
    );
  }
}