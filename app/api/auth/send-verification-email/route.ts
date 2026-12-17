import { NextRequest, NextResponse } from "next/server";
import { gfcmHeaders, gfcmUrl, systemToken } from "../../checkout/_server";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { email?: unknown };
    const email = body?.email;

    if (
      typeof email !== "string" ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    ) {
      return NextResponse.json(
        { success: false, message: "Enter a valid email address." },
        { status: 400 }
      );
    }

    const token = await systemToken();

    const response = await fetch(
      gfcmUrl("/auth/send-verification-email"),
      {
        method: "POST",
        headers: gfcmHeaders(token),
        body: JSON.stringify({ email: email.trim() }),
        cache: "no-store",
      }
    );

    const payload = (await response.json().catch(() => null)) as {
      success?: boolean;
      message?: string;
    } | null;

    if (!response.ok) {
      return NextResponse.json(
        {
          success: false,
          message:
            payload?.message ||
            "Unable to schedule verification email. Please try again.",
        },
        { status: response.status >= 500 ? 502 : response.status }
      );
    }

    return NextResponse.json({
      success: true,
      message:
        payload?.message ||
        "Verification email has been scheduled. Please check your inbox.",
    });
  } catch {
    return NextResponse.json(
      {
        success: false,
        message: "Verification email service is temporarily unavailable.",
      },
      { status: 502 }
    );
  }
}