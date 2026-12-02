import { NextRequest, NextResponse } from "next/server";
import { cacheAuthSession } from "../../dashboard/campaigns/_server";

const LOGIN_URL =
  "https://cms.hiilbox.com/wp-json/growfund-currency-manager/v1/auth/login";

function extractLoginToken(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as Record<string, unknown>;
  const nested = obj.data && typeof obj.data === "object" ? (obj.data as Record<string, unknown>) : null;

  const rawToken =
    obj.token ??
    obj.access_token ??
    nested?.token ??
    nested?.access_token;

  return typeof rawToken === "string" && rawToken.trim() ? rawToken.trim() : null;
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

    if (response.ok) {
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