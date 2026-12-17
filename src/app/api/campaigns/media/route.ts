import { NextRequest, NextResponse } from "next/server";
import { apiBase, bearer, jsonFrom } from "../_authProxy";

export async function POST(req: NextRequest) {
  const auth = bearer(req);
  if (!auth) {
    return NextResponse.json(
      { message: "Please sign in to upload media." },
      { status: 401 }
    );
  }

  const contentType = req.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return NextResponse.json(
      { message: "Expected multipart/form-data media upload." },
      { status: 400 }
    );
  }

  if (!req.body) {
    return NextResponse.json(
      { message: "Empty upload payload." },
      { status: 400 }
    );
  }

  const apiKey = (
    process.env.GROWFUND_CLIENT_API_KEY ||
    process.env.NEXT_PUBLIC_GROWFUND_CLIENT_API_KEY ||
    ""
  ).trim();

  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: auth,
    "Content-Type": contentType,
  };

  const contentLength = req.headers.get("content-length");
  if (contentLength) {
    headers["Content-Length"] = contentLength;
  }

  if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  try {
    const upstream = await fetch(
      `${apiBase}/media`,
      {
        method: "POST",
        headers,
        body: req.body,
        cache: "no-store",
        // Required by Node / Undici / Workers fetch when streaming a ReadableStream body
        duplex: "half",
      } as RequestInit & { duplex: "half" }
    );

    return jsonFrom(upstream);
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to upload media to WordPress.",
      },
      { status: 502 }
    );
  }
}