import { NextRequest, NextResponse } from "next/server";
import {
  gfcmHeaders,
  gfcmUrl,
  systemToken,
  triggerDonationD1Sync,
} from "../_server";

export async function POST(request: NextRequest) {
  try {
    const body: any = await request.json();
    const orderId = Number(body.order_id);
    if (!orderId) {
      return NextResponse.json(
        { message: "order_id is required." },
        { status: 400 }
      );
    }

    const paymentUrl = gfcmUrl(`/orders/${orderId}/pay`);

    console.log("[CHECKOUT] Payment URL:", paymentUrl);
    console.log("[CHECKOUT] WooCommerce order ID:", orderId);

    const tokenStarted = Date.now();
    const token = await systemToken();
    console.log(
      `[Checkout] Payment authentication took ${Date.now() - tokenStarted}ms`
    );

    const paymentStarted = Date.now();
    const response = await fetch(paymentUrl, {
      method: "POST",
      headers: gfcmHeaders(token),
      body: JSON.stringify({
        account: String(body.account || ""),
      }),
      cache: "no-store",
    });

    const data: any = await response.json().catch(() => null);

    console.log(
      `[Checkout] Payment request completed in ${Date.now() - paymentStarted}ms`
    );

    const donationId = Number(
      data?.donation_id ??
        data?.data?.donation_id ??
        data?.donation?.id ??
        data?.data?.donation?.id ??
        0
    );

    console.log("[CHECKOUT] HTTP status:", response.status);
    console.log("[CHECKOUT] Response:", {
      success: data?.success,
      code: data?.code,
      message: data?.message,
      errors: data?.errors,
      order_id: data?.order_id,
      donation_id: donationId || null,
      payment_status: data?.payment_status,
      has_redirect: Boolean(data?.redirect_url || data?.redirect),
    });

    if (!response.ok) {
      return NextResponse.json(
        { message: data?.message ?? "Payment failed.", details: data },
        { status: response.status }
      );
    }

    if (
      data?.success !== false &&
      Number.isSafeInteger(donationId) &&
      donationId > 0
    ) {
      await triggerDonationD1Sync(donationId);
    }

    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      {
        message: error instanceof Error ? error.message : "Payment failed.",
      },
      { status: 500 }
    );
  }
}