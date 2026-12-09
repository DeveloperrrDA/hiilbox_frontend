import { NextRequest, NextResponse } from "next/server";

const REGISTER_URL =
  "https://cms.hiilbox.com/wp-json/growfund-currency-manager/v1/auth/register";

export async function POST(request: NextRequest) {
  const headers = {
    "Cache-Control": "no-store, private",
  };

  try {
    const body = await request.json();

    const response = await fetch(REGISTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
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
          message:
            "The WordPress backend returned an invalid response.",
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