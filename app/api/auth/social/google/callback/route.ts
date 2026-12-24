
import { NextRequest, NextResponse } from "next/server";

import {
  createRemoteJWKSet,
  jwtVerify,
} from "jose";

import {
  getGoogleConfig,
  getSocialEnv,
  randomToken,
} from "../../config";

import {
  cacheAuthSession,
} from "../../../../dashboard/campaigns/_server";

export const dynamic = "force-dynamic";

const GOOGLE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs")
);

const COOKIE_NAME = "hiilbox_google_oauth";

function finish(
  body: Record<string, unknown>,
  status: number
) {
  const response = NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });

  response.cookies.set(COOKIE_NAME, "", {
    path: "/api/auth/social/google",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 0,
  });

  return response;
}

export async function GET(request: NextRequest) {
  try {
    const config = await getGoogleConfig();

    const code =
      request.nextUrl.searchParams.get("code");

    const state =
      request.nextUrl.searchParams.get("state");

    const error =
      request.nextUrl.searchParams.get("error");

    const savedCookie =
      request.cookies.get(COOKIE_NAME)?.value;

    if (error) {
      return finish(
        {
          success: false,
          message: "Google sign-in was cancelled.",
        },
        400
      );
    }

    if (!code || !state || !savedCookie) {
      return finish(
        {
          success: false,
          message:
            "Invalid or expired Google authentication request.",
        },
        400
      );
    }

    const saved = JSON.parse(savedCookie);

    if (
      typeof saved.state !== "string" ||
      typeof saved.nonce !== "string" ||
      typeof saved.codeVerifier !== "string" ||
      state !== saved.state
    ) {
      return finish(
        {
          success: false,
          message: "Invalid OAuth state.",
        },
        400
      );
    }

    // Exchange the authorization code for tokens.
    const tokenResponse = await fetch(
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          code,
          client_id: config.clientId,
          client_secret: config.clientSecret,
          redirect_uri: config.redirectUri,
          grant_type: "authorization_code",
          code_verifier: saved.codeVerifier,
        }),
        cache: "no-store",
      }
    );

    if (!tokenResponse.ok) {
      return finish(
        {
          success: false,
          message:
            "Unable to complete Google authentication.",
        },
        401
      );
    }

    const tokens = await tokenResponse.json() as {
      id_token?: string;
    };

    if (!tokens.id_token) {
      return finish(
        {
          success: false,
          message: "Google identity token is missing.",
        },
        401
      );
    }

    // Verify Google's cryptographic signature.
    const { payload } = await jwtVerify(
      tokens.id_token,
      GOOGLE_JWKS,
      {
        issuer: [
          "https://accounts.google.com",
          "accounts.google.com",
        ],
        audience: config.clientId,
        algorithms: ["RS256"],
        requiredClaims: [
          "sub",
          "exp",
          "iat",
          "nonce",
        ],
      }
    );

    if (
      payload.nonce !== saved.nonce ||
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      payload.email_verified !== true
    ) {
      return finish(
        {
          success: false,
          message:
            "Google identity verification failed.",
        },
        401
      );
    }

    // Google identity is verified at this point.
    // WordPress account integration is still required.
    // Do not issue a Hiilbox session yet.

  
const sharedSecret = await getSocialEnv(
  "SOCIAL_AUTH_SHARED_SECRET"
);

if (sharedSecret.length < 32) {
  return finish(
    {
      success: false,
      message: "Social authentication is not configured.",
    },
    503
  );
}

const wpResponse = await fetch(
  "https://cms.hiilbox.com/wp-json/growfund-currency-manager/v1/auth/social/google",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Hiilbox-Social-Secret": sharedSecret,
    },
    body: JSON.stringify({
      google_sub: payload.sub,
      email: payload.email,
      email_verified: payload.email_verified,
      first_name:
        typeof payload.given_name === "string"
          ? payload.given_name
          : "",
      last_name:
        typeof payload.family_name === "string"
          ? payload.family_name
          : "",
      mode:
        saved.mode === "signup"
          ? "signup"
          : "login",
      user_type:
        saved.userType === "fundraiser"
          ? "fundraiser"
          : "donor",
    }),
    cache: "no-store",
    redirect: "error",
  }
);

const data = (await wpResponse.json()) as {
  success?: boolean;
  access_token?: string;
  refresh_token?: string;
  message?: string;
  user?: {
    id: number;
    username: string;
    email: string;
    first_name: string;
    last_name: string;
    roles: string[];
    is_email_verified: number;
    growfund_user_status: string;
    kyc_status: string;
  };
};

if (
  !wpResponse.ok ||
  !data.success ||
  typeof data.access_token !== "string" ||
  typeof data.refresh_token !== "string" ||
  !data.user
) {
  return finish(
    {
      success: false,
      message:
        typeof data.message === "string"
          ? data.message
          : "Unable to authenticate your Hiilbox account.",
    },
    wpResponse.ok ? 502 : wpResponse.status
  );
}

await cacheAuthSession(
  data.access_token,
  data
);

const scriptNonce = randomToken();

const session = JSON.stringify({
  access_token: data.access_token,
  refresh_token: data.refresh_token,
  user: data.user,
})
  .replace(/</g, "\\u003c")
  .replace(/>/g, "\\u003e")
  .replace(/&/g, "\\u0026")
  .replace(/\u2028/g, "\\u2028")
  .replace(/\u2029/g, "\\u2029");

const response = new NextResponse(
  `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport"
        content="width=device-width, initial-scale=1">
      <title>Signing in to Hiilbox</title>
    </head>
    <body>
      <p>Signing you in to Hiilbox...</p>

      <script nonce="${scriptNonce}">
        try {
          const session = ${session};

          localStorage.setItem(
            "access_token",
            session.access_token
          );

          localStorage.setItem(
            "refresh_token",
            session.refresh_token
          );

          localStorage.setItem(
            "auth_user",
            JSON.stringify(session.user)
          );

          window.dispatchEvent(
            new Event("hiilbox-auth-changed")
          );

          window.location.replace("/dashboard");

        } catch {
          document.body.textContent =
            "Unable to save your session. Please try again.";
        }
      </script>
    </body>
  </html>`,
  {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, private",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; " +
        "script-src 'nonce-" + scriptNonce + "'; " +
        "base-uri 'none'; " +
        "frame-ancestors 'none'; " +
        "form-action 'none'",
    },
  }
);

response.cookies.set(
  COOKIE_NAME,
  "",
  {
    path: "/api/auth/social/google",
    httpOnly: true,
    secure: config.baseUrl.startsWith("https://"),
    sameSite: "lax",
    maxAge: 0,
  }
);

return response;

  } catch {
    return finish(
      {
        success: false,
        message:
          "Google authentication could not be completed.",
      },
      500
    );
  }
}
