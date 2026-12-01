import { NextRequest, NextResponse } from "next/server";
import {
  bearer,
  invalidateAuthSession,
} from "../../dashboard/campaigns/_server";

export async function POST(request: NextRequest) {
  const authorization = bearer(request);

  if (authorization) {
    await invalidateAuthSession(authorization);
  }

  return NextResponse.json(
    {
      success: true,
      message: "Logged out.",
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store",
      },
    }
  );
}