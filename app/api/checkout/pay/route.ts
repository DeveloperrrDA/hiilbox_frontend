import { NextRequest, NextResponse } from "next/server";
import {
  gfcmHeaders,
  gfcmUrl,
  systemToken,
  triggerDonationD1Sync,
  wcUrl,
  wcAuthHeader,
} from "../_server";

const MOBILE_GATEWAYS = ["zes_pay", "edahab_pay"];

export async function POST(request: NextRequest) {
  try {
    const body: any = await request.json();

    const orderId = Number(body.order_id);
    const orderKey = String(body.order_key || "").trim();
    const paymentMethod = String(body.payment_method || "").trim();
    const account = String(body.account || "").trim();

    if (
      !Number.isSafeInteger(orderId) ||
      orderId <= 0 ||
      !orderKey ||
      !paymentMethod
    ) {
      return NextResponse.json(
        { message: "Invalid order payment reference." },
        { status: 400 }
      );
    }

    const directMobileEnabled =
      process.env.HIILBOX_DIRECT_MOBILE_PAYMENT === "true";

    const useDirectMobile =
      directMobileEnabled &&
      MOBILE_GATEWAYS.includes(paymentMethod);

    let paymentUrl: string;
    let headers: HeadersInit;
    let paymentBody: Record<string, unknown>;

    if (useDirectMobile) {
      const secret = (
        process.env.HIILBOX_CHECKOUT_SECRET || ""
      ).trim();

      if (!secret) {
        return NextResponse.json(
          { message: "Mobile payment is unavailable." },
          { status: 503 }
        );
      }

      if (!account) {
        return NextResponse.json(
          { message: "Mobile wallet number is required." },
          { status: 400 }
        );
      }

      paymentUrl =
        "https://cms.hiilbox.com/wp-json/hiilbox/v1/mobile-payment";

      headers = {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Hiilbox-Secret": secret,
      };

      paymentBody = {
        order_id: orderId,
        order_key: orderKey,
        account,
      };

      console.log(
        "[Checkout] Using direct mobile payment."
      );
    } else {
      // Verify the actual WooCommerce order before
      // allowing the legacy payment route.
      const verificationStarted = Date.now();

      const orderResponse = await fetch(
        wcUrl(`/orders/${orderId}`),
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: wcAuthHeader(),
          },
          cache: "no-store",
          redirect: "manual",
        }
      );

      const order: any = await orderResponse
        .json()
        .catch(() => null);

      if (
        !orderResponse.ok ||
        Number(order?.id) !== orderId ||
        order?.order_key !== orderKey ||
        order?.payment_method !== paymentMethod
      ) {
        return NextResponse.json(
          { message: "Unable to verify the order." },
          { status: 403 }
        );
      }

      if (
        directMobileEnabled &&
        MOBILE_GATEWAYS.includes(order.payment_method)
      ) {
        return NextResponse.json(
          { message: "Invalid mobile payment route." },
          { status: 409 }
        );
      }

      if (order.payment_method === "card_pay") {
        return NextResponse.json(
          { message: "Use the card payment redirect." },
          { status: 400 }
        );
      }

      const alreadyAttempted =
        Array.isArray(order.meta_data) &&
        order.meta_data.some(
          (meta: any) =>
            meta.key === "_hiilbox_mobile_attempted" &&
            Boolean(meta.value)
        );

      if (alreadyAttempted) {
        return NextResponse.json(
          {
            message:
              "Verify the previous payment attempt before retrying.",
          },
          { status: 409 }
        );
      }

      console.log(
        `[Checkout] Order verification took ${
          Date.now() - verificationStarted
        }ms`
      );

      paymentUrl = gfcmUrl(`/orders/${orderId}/pay`);

      const tokenStarted = Date.now();
      const token = await systemToken();

      console.log(
        `[Checkout] Payment authentication took ${
          Date.now() - tokenStarted
        }ms`
      );

      headers = gfcmHeaders(token);

      paymentBody = {
        account,
      };

      console.log(
        "[Checkout] Using legacy payment flow."
      );
    }

    console.log(
      "[CHECKOUT] WooCommerce order ID:",
      orderId
    );

    const paymentStarted = Date.now();

    // Never automatically retry or fall back to
    // another payment endpoint after this request.
    const response = await fetch(paymentUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(paymentBody),
      cache: "no-store",
      redirect: "manual",
    });

    const data: any = await response
      .json()
      .catch(() => null);

    console.log(
      `[Checkout] Payment request completed in ${
        Date.now() - paymentStarted
      }ms`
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
      order_id: data?.order_id,
      donation_id: donationId || null,
      payment_status: data?.payment_status,
      has_redirect: Boolean(
        data?.redirect_url || data?.redirect
      ),
    });

    if (!response.ok) {
      return NextResponse.json(
        {
          message: data?.message ?? "Payment failed.",
          details: data,
        },
        {
          status:
            response.status >= 400
              ? response.status
              : 502,
        }
      );
    }

    if (!data || typeof data !== "object") {
      return NextResponse.json(
        {
          message:
            "Unable to confirm the payment outcome.",
        },
        { status: 502 }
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
    console.error(
      "[Checkout] Payment request error:",
      error instanceof Error ? error.name : "Unknown error"
    );

    return NextResponse.json(
      {
        message:
          "Unable to confirm the payment outcome. Verify the payment before retrying.",
      },
      { status: 500 }
    );
  }
}