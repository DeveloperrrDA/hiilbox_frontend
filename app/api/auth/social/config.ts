
import { getCloudflareContext } from "@opennextjs/cloudflare";

export async function getSocialEnv(
  name: string
): Promise<string> {
  const fromProcess = process.env[name]?.trim();

  if (fromProcess) {
    return fromProcess;
  }

  try {
    const { env } = await getCloudflareContext({
      async: true,
    });

    const bindings = env as Record<string, unknown>;

    return String(bindings[name] ?? "").trim();
  } catch {
    return "";
  }
}

export async function getGoogleConfig() {
  const clientId = await getSocialEnv(
    "GOOGLE_CLIENT_ID"
  );

  const clientSecret = await getSocialEnv(
    "GOOGLE_CLIENT_SECRET"
  );

  const baseUrl = (
    await getSocialEnv("SOCIAL_AUTH_BASE_URL")
  ).replace(/\/+$/, "");

  if (!clientId || !clientSecret || !baseUrl) {
    throw new Error(
      "Google authentication is not configured."
    );
  }

  const origin = new URL(baseUrl);

  if (
    origin.protocol !== "https:" &&
    origin.hostname !== "localhost"
  ) {
    throw new Error("Invalid social authentication URL.");
  }

  return {
    clientId,
    clientSecret,
    baseUrl,
    redirectUri:
      `${baseUrl}/api/auth/social/google/callback`,
  };
}

export function randomToken(): string {
  const bytes = crypto.getRandomValues(
    new Uint8Array(32)
  );

  return toBase64Url(bytes);
}

export function toBase64Url(
  bytes: Uint8Array
): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function createCodeChallenge(
  verifier: string
): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  );

  return toBase64Url(new Uint8Array(digest));
}
