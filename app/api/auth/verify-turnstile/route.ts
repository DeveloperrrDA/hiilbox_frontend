import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";

const SITEVERIFY_URL =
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

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as {
      token?: unknown;
    } | null;
    const token = typeof body?.token === "string" ? body.token.trim() : "";

    if (!token) {
      return NextResponse.json(
        { success: false, message: "Please complete the security check." },
        { status: 400 }
      );
    }

    const secretKey = await getKycTurnstileSecret();
    if (!secretKey) {
      return NextResponse.json(
        {
          success: false,
          message: "KYC_TURNSTILE_SECRET_KEY is not configured on the server.",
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

    const verifyRes = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
      cache: "no-store",
    });

    const verifyData = (await verifyRes.json().catch(() => null)) as {
      success?: boolean;
      action?: string;
      "error-codes"?: string[];
    } | null;

    if (!verifyRes.ok || !verifyData?.success) {
      return NextResponse.json(
        {
          success: false,
          message: "Security verification expired or failed. Please try again.",
          codes: verifyData?.["error-codes"] ?? [],
        },
        { status: 403 }
      );
    }

    if (verifyData.action && verifyData.action !== "login") {
      return NextResponse.json(
        { success: false, message: "Invalid security verification context." },
        { status: 403 }
      );
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      {
        success: false,
        message: "Unable to verify security check. Please try again.",
      },
      { status: 500 }
    );
  }
}