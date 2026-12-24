
import { NextRequest, NextResponse } from "next/server";

import {
  getGoogleConfig,
  randomToken,
  createCodeChallenge,
} from "../config";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const config = await getGoogleConfig();

    const mode =
      request.nextUrl.searchParams.get("mode") === "signup"
        ? "signup"
        : "login";

    const userType =
      request.nextUrl.searchParams.get("user_type") ===
      "fundraiser"
        ? "fundraiser"
        : "donor";

    const state = randomToken();
    const nonce = randomToken();
    const codeVerifier = randomToken();

    const codeChallenge =
      await createCodeChallenge(codeVerifier);

    const googleUrl = new URL(
      "https://accounts.google.com/o/oauth2/v2/auth"
    );

    googleUrl.searchParams.set(
      "client_id",
      config.clientId
    );

    googleUrl.searchParams.set(
      "redirect_uri",
      config.redirectUri
    );

    googleUrl.searchParams.set(
      "response_type",
      "code"
    );

    googleUrl.searchParams.set(
      "scope",
      "openid email profile"
    );

    googleUrl.searchParams.set("state", state);
    googleUrl.searchParams.set("nonce", nonce);

    googleUrl.searchParams.set(
      "code_challenge",
      codeChallenge
    );

    googleUrl.searchParams.set(
      "code_challenge_method",
      "S256"
    );

    googleUrl.searchParams.set(
      "prompt",
      "select_account"
    );

    const response = NextResponse.redirect(googleUrl);

    response.headers.set("Cache-Control", "no-store");

    response.cookies.set(
      "hiilbox_google_oauth",
      JSON.stringify({
        state,
        nonce,
        codeVerifier,
        mode,
        userType,
      }),
      {
        httpOnly: true,
        secure: config.baseUrl.startsWith("https://"),
        sameSite: "lax",
        path: "/api/auth/social/google",
        maxAge: 600,
      }
    );

    return response;
  } catch {
    return NextResponse.json(
      {
        success: false,
        message:
          "Google authentication is currently unavailable.",
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
