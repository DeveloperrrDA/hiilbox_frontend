import { NextRequest, NextResponse } from "next/server";
import { cacheAuthSession } from "../../dashboard/campaigns/_server";

const LOGIN_URL =
  "https://cms.hiilbox.com/wp-json/growfund-currency-manager/v1/auth/login";

type FundraiserBlockCode =
  | "EMAIL_NOT_VERIFIED"
  | "KYC_INCOMPLETE"
  | "KYC_PENDING_APPROVAL";

type FundraiserBlockResult = {
  code: FundraiserBlockCode;
  title: string;
  message: string;
};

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

  return typeof rawToken === "string" && rawToken.trim() ? rawToken.trim() : null;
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

function buildBlockedResponse(blocked: FundraiserBlockResult) {
  const blockedResponse = NextResponse.json(
    {
      success: false,
      code: blocked.code,
      title: blocked.title,
      message: blocked.message,
      drop_session: true,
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
    const body = await request.json();

    const response = await fetch(LOGIN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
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
      return buildBlockedResponse(blocked);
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