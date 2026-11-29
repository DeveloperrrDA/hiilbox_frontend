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
      redirect: "error",
    });

    let data: unknown;

    try {
      data = await response.json();
    } catch {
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
  } catch {
    return NextResponse.json(
      {
        success: false,
        message:
          "Failed to connect to the WordPress registration service.",
      },
      { status: 502, headers }
    );
  }
}