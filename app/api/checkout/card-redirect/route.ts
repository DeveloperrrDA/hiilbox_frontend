
import { NextRequest, NextResponse } from "next/server";
import { wcAuthHeader, wcUrl } from "../_server";

interface WooCommerceOrder {
  id: number;
  order_key: string;
  payment_method: string;
  status: string;
}

interface CardPaymentResponse {
  success?: boolean;
  order_id?: number;
  payment_status?: string;
  redirect_url?: string;
}

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const id = Number(
    request.nextUrl.searchParams.get("order_id")
  );

  const key =
    request.nextUrl.searchParams.get("key") ?? "";

  const headers = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
  };

  const wordpress = "https://cms.hiilbox.com";

  let stage = "ORDER_VERIFICATION";

  if (!Number.isSafeInteger(id) || id <= 0 || !key) {
    return NextResponse.json(
      { message: "Invalid payment reference." },
      { status: 400, headers }
    );
  }

  try {
    const response = await fetch(
      wcUrl(`/orders/${id}`),
      {
        headers: {
          Authorization: wcAuthHeader(),
          Accept: "application/json",
        },
        cache: "no-store",
        redirect: "manual",
      }
    );

    if (!response.ok) {
      return NextResponse.json(
        {
          message: "Order could not be verified.",
          code: "ORDER_VERIFICATION_FAILED",
          upstream_status: response.status,
        },
        { status: 502, headers }
      );
    }

    const order =
      (await response.json()) as WooCommerceOrder;

    if (
      Number(order.id) !== id ||
      order.order_key !== key ||
      !/shalo|sifalo|card_pay/i.test(
        String(order.payment_method ?? "")
      )
    ) {
      return NextResponse.json(
        {
          message:
            "Payment reference does not match a card order.",
        },
        { status: 403, headers }
      );
    }

    if (
      !["pending", "failed"].includes(
        String(order.status)
      )
    ) {
      return NextResponse.json(
        { message: "Order is not awaiting payment." },
        { status: 409, headers }
      );
    }

    // Preserve the original checkout when disabled.
    if (
      process.env.HIILBOX_DIRECT_CARD_PAYMENT !== "true"
    ) {
      const url = new URL(
        `/checkout/order-pay/${id}/`,
        wordpress
      );

      url.searchParams.set("pay_for_order", "true");
      url.searchParams.set("key", key);

      return new Response(null, {
        status: 303,
        headers: {
          ...headers,
          Location: url.toString(),
        },
      });
    }

    if (order.payment_method !== "card_pay") {
      return NextResponse.json(
        { message: "Unsupported direct card gateway." },
        { status: 400, headers }
      );
    }

    stage = "CARD_CONFIGURATION";

    const secret =
      process.env.HIILBOX_CHECKOUT_SECRET?.trim();

    if (!secret) {
      return NextResponse.json(
        {
          message: "Card payment configuration unavailable.",
          code: "CARD_SECRET_MISSING",
        },
        { status: 503, headers }
      );
    }

    stage = "CARD_BRIDGE_CONNECTION";

    const paymentResponse = await fetch(
      `${wordpress}/wp-json/hiilbox/v1/card-payment`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Hiilbox-Secret": secret,
        },
        body: JSON.stringify({
          order_id: id,
          order_key: key,
        }),
        cache: "no-store",
        redirect: "manual",
      }
    );

    if (
      paymentResponse.status >= 300 &&
      paymentResponse.status < 400
    ) {
      return NextResponse.json(
        {
          message:
            "Unexpected payment server redirect. Contact support before retrying.",
          code: "CARD_BRIDGE_REDIRECT",
          upstream_status: paymentResponse.status,
          order_id: id,
        },
        { status: 502, headers }
      );
    }

    stage = "CARD_BRIDGE_RESPONSE";

    const payment = (await paymentResponse
      .json()
      .catch(() => null)) as CardPaymentResponse | null;

    if (
      !paymentResponse.ok ||
      payment?.success !== true ||
      Number(payment.order_id) !== id ||
      typeof payment.redirect_url !== "string"
    ) {
      return NextResponse.json(
        {
          message:
            "Unable to open secure card payment. Contact support before retrying.",
          code: "CARD_BRIDGE_REJECTED",
          upstream_status: paymentResponse.status,
          order_id: id,
        },
        {
          status:
            paymentResponse.status === 409 ? 409 : 502,
          headers,
        }
      );
    }

    stage = "SIFALO_URL_VALIDATION";

    const paymentUrl = new URL(payment.redirect_url);

    const allowedHosts = [
      "pay.sifalo.com",
      "pay.sifalo.net",
    ];

    if (
      paymentUrl.protocol !== "https:" ||
      !allowedHosts.includes(paymentUrl.hostname) ||
      paymentUrl.pathname !== "/checkout/" ||
      paymentUrl.username ||
      paymentUrl.password ||
      (paymentUrl.port && paymentUrl.port !== "443") ||
      !paymentUrl.searchParams.get("key") ||
      !paymentUrl.searchParams.get("token")
    ) {
      return NextResponse.json(
        {
          message: "Invalid secure payment destination.",
          code: "SIFALO_URL_INVALID",
          order_id: id,
        },
        { status: 502, headers }
      );
    }

    stage = "SIFALO_REDIRECT";

    return new Response(null, {
      status: 303,
      headers: {
        ...headers,
        Location: paymentUrl.toString(),
      },
    });

  } catch (error) {
    console.error("[HiilBox Card] Payment error", {
      orderId: id,
      stage,
      errorType:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    return NextResponse.json(
      {
        message:
          "Unable to open secure payment page. Contact support before retrying.",
        code: stage + "_FAILED",
        order_id: id,
      },
      { status: 502, headers }
    );
  }
}
