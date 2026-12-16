import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";

const REGISTER_URL =
  "https://cms.hiilbox.com/wp-json/growfund-currency-manager/v1/auth/register";

const TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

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

async function verifySignupTurnstile(
  request: NextRequest,
  rawToken: unknown,
  responseHeaders: Record<string, string>
): Promise<NextResponse | null> {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (!token) {
    return NextResponse.json(
      {
        success: false,
        code: "TURNSTILE_MISSING",
        message:
          "Please complete the security verification before creating your account.",
      },
      { status: 400, headers: responseHeaders }
    );
  }

  const secretKey = await getKycTurnstileSecret();
  if (!secretKey) {
    console.error("[auth/register] KYC_TURNSTILE_SECRET_KEY is not configured.");
    return NextResponse.json(
      {
        success: false,
        code: "TURNSTILE_MISCONFIGURED",
        message: "Security verification is not configured on the server.",
      },
      { status: 500, headers: responseHeaders }
    );
  }

  const clientIp =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "";

  const formData = new URLSearchParams();
  formData.set("secret", secretKey);
  formData.set("response", token);
  if (clientIp) {
    formData.set("remoteip", clientIp);
  }

  let verifyRes: Response;
  try {
    verifyRes = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
      cache: "no-store",
    });
  } catch (err) {
    console.error("[auth/register] Turnstile siteverify fetch error:", err);
    return NextResponse.json(
      {
        success: false,
        code: "TURNSTILE_UNAVAILABLE",
        message: "Unable to verify security check. Please try again.",
      },
      { status: 502, headers: responseHeaders }
    );
  }

  const verifyData = (await verifyRes.json().catch(() => null)) as {
    success?: boolean;
    action?: string;
    "error-codes"?: string[];
  } | null;

  if (!verifyRes.ok || !verifyData?.success) {
    return NextResponse.json(
      {
        success: false,
        code: "TURNSTILE_FAILED",
        message: "Security verification expired or failed. Please try again.",
      },
      { status: 403, headers: responseHeaders }
    );
  }

  if (verifyData.action && verifyData.action !== "signup") {
    return NextResponse.json(
      {
        success: false,
        code: "TURNSTILE_ACTION_MISMATCH",
        message: "Invalid security verification context. Please try again.",
      },
      { status: 403, headers: responseHeaders }
    );
  }

  return null;
}

export async function POST(request: NextRequest) {
  const headers = {
    "Cache-Control": "no-store, private",
  };

  try {
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid registration request payload.",
        },
        { status: 400, headers }
      );
    }

    const { turnstile_token, ...registrationPayload } = rawBody as Record<
      string,
      unknown
    >;

    const turnstileFailure = await verifySignupTurnstile(
      request,
      turnstile_token,
      headers
    );
    if (turnstileFailure) {
      return turnstileFailure;
    }

    const response = await fetch(REGISTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(registrationPayload),
      cache: "no-store",
      redirect: "manual",
    });

    // Surface any unexpected WordPress/Cloudflare redirect instead of throwing
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location") || "unknown";
      console.error("[auth/register] Unexpected redirect from WordPress:", {
        status: response.status,
        location,
      });

      return NextResponse.json(
        {
          success: false,
          message: `WordPress registration endpoint redirected (${response.status} -> ${location}).`,
        },
        { status: 502, headers }
      );
    }

    const rawText = await response.text();
    let data: unknown;

    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      console.error("[auth/register] Non-JSON response from WordPress:", {
        status: response.status,
        preview: rawText.slice(0, 300),
      });

      return NextResponse.json(
        {
          success: false,
          message: "The WordPress backend returned an invalid response.",
        },
        { status: 502, headers }
      );
    }

    return NextResponse.json(data, {
      status: response.status,
      headers,
    });
  } catch (error) {
    console.error("REGISTER PROXY ERROR:", error);

    const detail =
      error instanceof Error && error.message ? ` (${error.message})` : "";

    return NextResponse.json(
      {
        success: false,
        message: `Failed to connect to the WordPress registration service.${detail}`,
      },
      { status: 502, headers }
    );
  }
}