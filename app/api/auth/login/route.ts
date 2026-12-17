import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { cacheAuthSession } from "../../dashboard/campaigns/_server";

const LOGIN_URL =
  "https://cms.hiilbox.com/wp-json/growfund-currency-manager/v1/auth/login";

const TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

type FundraiserBlockCode =
  | "EMAIL_NOT_VERIFIED"
  | "KYC_INCOMPLETE"
  | "KYC_PENDING_APPROVAL";

type FundraiserBlockResult = {
  code: FundraiserBlockCode;
  title: string;
  message: string;
};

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

async function verifyLoginTurnstile(
  request: NextRequest,
  rawToken: unknown
): Promise<NextResponse | null> {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (!token) {
    return NextResponse.json(
      {
        success: false,
        code: "TURNSTILE_MISSING",
        message: "Please complete the security verification before signing in.",
      },
      { status: 400 }
    );
  }

  const secretKey = await getKycTurnstileSecret();
  if (!secretKey) {
    console.error("[auth/login] KYC_TURNSTILE_SECRET_KEY is not configured.");
    return NextResponse.json(
      {
        success: false,
        code: "TURNSTILE_MISCONFIGURED",
        message: "Security verification is not configured on the server.",
      },
      { status: 500 }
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
    console.error("[auth/login] Turnstile siteverify fetch error:", err);
    return NextResponse.json(
      {
        success: false,
        code: "TURNSTILE_UNAVAILABLE",
        message: "Unable to verify security check. Please try again.",
      },
      { status: 502 }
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
      { status: 403 }
    );
  }

  if (verifyData.action && verifyData.action !== "login") {
    return NextResponse.json(
      {
        success: false,
        code: "TURNSTILE_ACTION_MISMATCH",
        message: "Invalid security verification context. Please try again.",
      },
      { status: 403 }
    );
  }

  return null;
}

function isEmailNotVerifiedPayload(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const obj = payload as Record<string, unknown>;

  const candidates: string[] = [];
  if (typeof obj.message === "string") candidates.push(obj.message);
  if (typeof obj.code === "string") candidates.push(obj.code);
  if (Array.isArray(obj.errors)) {
    for (const err of obj.errors) {
      if (typeof err === "string") {
        candidates.push(err);
      } else if (err && typeof err === "object" && "message" in err) {
        candidates.push(String((err as { message?: unknown }).message ?? ""));
      }
    }
  }

  return candidates.some((text) => {
    const t = text.toLowerCase();
    return (
      t.includes("email verification required") ||
      t.includes("email_not_verified") ||
      t.includes("verify your email")
    );
  });
}

function extractLoginToken(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as Record<string, unknown>;
  const nested =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : null;

  const rawToken =
    obj.token ??
    obj.access_token ??
    nested?.token ??
    nested?.access_token;

  return typeof rawToken === "string" && rawToken.trim()
    ? rawToken.trim()
    : null;
}

function extractUserRecord(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as Record<string, unknown>;
  const nested =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : null;

  if (obj.user && typeof obj.user === "object") {
    return obj.user as Record<string, unknown>;
  }
  if (nested?.user && typeof nested.user === "object") {
    return nested.user as Record<string, unknown>;
  }
  return null;
}

function isAccountNotApprovedPayload(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const obj = payload as Record<string, unknown>;

  const candidates: string[] = [];
  if (typeof obj.message === "string") {
    candidates.push(obj.message);
  }
  if (Array.isArray(obj.errors)) {
    for (const err of obj.errors) {
      if (typeof err === "string") {
        candidates.push(err);
      } else if (err && typeof err === "object" && "message" in err) {
        candidates.push(String((err as { message?: unknown }).message ?? ""));
      }
    }
  }

  return candidates.some((text) =>
    text.toLowerCase().includes("your account is not approved yet")
  );
}

function buildBlockedResponse(
  blocked: FundraiserBlockResult,
  email?: string
) {
  const blockedResponse = NextResponse.json(
    {
      success: false,
      code: blocked.code,
      title: blocked.title,
      message: blocked.message,
      drop_session: true,
      ...(email ? { email } : {}),
    },
    {
      status: 403,
      headers: {
        "Cache-Control": "no-store, private",
      },
    }
  );

  blockedResponse.cookies.delete("access_token");
  blockedResponse.cookies.delete("refresh_token");
  return blockedResponse;
}

function evaluateFundraiserAccess(
  user: Record<string, unknown> | null
): FundraiserBlockResult | null {
  if (!user) return null;

  const rawRoles = Array.isArray(user.roles)
    ? user.roles
    : user.roles && typeof user.roles === "object"
      ? Object.values(user.roles as Record<string, unknown>)
      : typeof user.role === "string"
        ? [user.role]
        : [];

  const normalizedRoles = rawRoles.map((role) =>
    String(role ?? "").trim().toLowerCase()
  );

  const isFundraiser =
    normalizedRoles.includes("growfund_fundraiser") ||
    normalizedRoles.includes("fundraiser");

  if (!isFundraiser) {
    return null;
  }

  // 1. Check email verification
  const isEmailVerified =
    Number(user.is_email_verified) === 1 || user.is_email_verified === true;

  if (!isEmailVerified) {
    return {
      code: "EMAIL_NOT_VERIFIED",
      title: "Verify Your Email Address",
      message: "Check your email and verify your email address.",
    };
  }

  // 2. Check fundraiser account status & KYC status
  const userStatus = String(user.growfund_user_status ?? "")
    .trim()
    .toLowerCase();
  const kycStatus = String(user.kyc_status ?? "")
    .trim()
    .toLowerCase();

  if (userStatus !== "active") {
    if (kycStatus !== "submitted") {
      return {
        code: "KYC_INCOMPLETE",
        title: "Complete KYC Verification",
        message:
          "Check your email and complete the KYC information, then await for verification and approval.",
      };
    }

    return {
      code: "KYC_PENDING_APPROVAL",
      title: "Account Awaiting Approval",
      message: "Contact support and enquire about platform access.",
    };
  }

  return null;
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid login request payload.",
        },
        { status: 400 }
      );
    }

    const { turnstile_token, ...credentials } = rawBody as Record<
      string,
      unknown
    >;

    const turnstileFailure = await verifyLoginTurnstile(
      request,
      turnstile_token
    );
    if (turnstileFailure) {
      return turnstileFailure;
    }

    const response = await fetch(LOGIN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(credentials),
      cache: "no-store",
    });

    let data: unknown;

    try {
      data = await response.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          message: "The WordPress backend returned an invalid response.",
        },
        { status: 502 }
      );
    }

    if (!response.ok) {
      if (isEmailNotVerifiedPayload(data)) {
        const emailFromCreds =
          typeof credentials.email === "string"
            ? credentials.email
            : typeof credentials.username === "string" &&
                credentials.username.includes("@")
              ? credentials.username
              : undefined;

        return buildBlockedResponse(
          {
            code: "EMAIL_NOT_VERIFIED",
            title: "Verify Your Email Address",
            message: "Check your email and verify your email address.",
          },
          emailFromCreds
        );
      }

      if (isAccountNotApprovedPayload(data)) {
        return buildBlockedResponse({
          code: "KYC_PENDING_APPROVAL",
          title: "Account Awaiting Approval",
          message:
            "Your account is not approved yet. Contact support and enquire about platform access.",
        });
      }

      return NextResponse.json(data, {
        status: response.status,
      });
    }

    const user = extractUserRecord(data);
    const blocked = evaluateFundraiserAccess(user);

    if (blocked) {
      return buildBlockedResponse(
        blocked,
        typeof user?.email === "string" ? user.email : undefined
      );
    }

    const token = extractLoginToken(data);
    console.log("[auth/login] token extracted", {
      hasToken: Boolean(token),
      topKeys: data && typeof data === "object" ? Object.keys(data) : [],
    });

    if (token) {
      const cacheT0 = Date.now();
      const cached = await cacheAuthSession(token, data);
      console.log("[auth/login] cacheAuthSession done", {
        cached,
        ms: Date.now() - cacheT0,
      });
    }

    return NextResponse.json(data, {
      status: response.status,
    });
  } catch (error) {
    console.error("LOGIN PROXY ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Failed to connect to the WordPress backend.",
      },
      { status: 502 }
    );
  }
}