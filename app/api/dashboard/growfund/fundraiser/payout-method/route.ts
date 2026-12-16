import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

export async function GET(req: NextRequest) {
  const wpBase = (
    process.env.NEXT_PUBLIC_WORDPRESS_URL ||
    process.env.WORDPRESS_URL ||
    "https://cms.hiilbox.com"
  ).replace(/\/$/, "");

  const apiKey =
    process.env.GROWFUND_CLIENT_API_KEY ||
    process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
    "";

  const fundraiserId = req.nextUrl.searchParams.get("fundraiser_id") || "";
  const cookieStore = await cookies();

  const allCookies = cookieStore.getAll();
  const tokenFromCookie =
    cookieStore.get("hiilbox_token")?.value ||
    cookieStore.get("wp_jwt_token")?.value ||
    cookieStore.get("jwt_token")?.value ||
    cookieStore.get("token")?.value ||
    "";

  const authHeader = req.headers.get("authorization") || tokenFromCookie;

  const targetUrl = new URL(
    `${wpBase}/wp-json/growfund-currency-manager/v1/fundraiser/get-payout-method`
  );
  if (fundraiserId) {
    targetUrl.searchParams.set("fundraiser_id", fundraiserId);
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (authHeader) {
    headers.Authorization = authHeader.startsWith("Bearer ")
      ? authHeader
      : `Bearer ${authHeader}`;
  }

  if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  if (allCookies.length > 0) {
    headers.Cookie = allCookies.map((c) => `${c.name}=${c.value}`).join("; ");
  }

  try {
    const response = await fetch(targetUrl.toString(), {
      method: "GET",
      headers,
      cache: "no-store",
    });

    const payload = await response.json().catch(() => null);
    const safeStatus = response.status === 401 ? 403 : response.status;

    return NextResponse.json(payload ?? { success: false, data: null }, {
      status: safeStatus,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        message:
          err instanceof Error
            ? err.message
            : "Failed to load fundraiser payout method.",
      },
      { status: 500 }
    );
  }
}