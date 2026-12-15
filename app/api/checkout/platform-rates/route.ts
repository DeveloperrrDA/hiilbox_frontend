import { NextResponse } from "next/server";
import { loadCheckoutRates } from "../_rates";

export async function GET() {
  try {
    const data = await loadCheckoutRates();

    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : "Unable to load platform rates.",
      },
      { status: 503 }
    );
  }
}