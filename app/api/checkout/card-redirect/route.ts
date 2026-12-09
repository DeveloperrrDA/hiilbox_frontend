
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
  message?: string;
  errors?: string[];
}

export const dynamic = "force-dynamic";


export async function GET(request: NextRequest) {

  // Temporary Cloudflare environment diagnostic.
  if (request.nextUrl.searchParams.get("diagnostic") === "1") {
    return NextResponse.json(
      {
        secretConfigured: Boolean(
          process.env.HIILBOX_CHECKOUT_SECRET?.trim()
        ),
        directCardEnabled:
          process.env.HIILBOX_DIRECT_CARD_PAYMENT === "true",
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const id = Number(
    request.nextUrl.searchParams.get("order_id")
  );


  const key =
    request.nextUrl.searchParams.get("key") ?? "";

  const headers = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  };

  if (!Number.isSafeInteger(id) || id <= 0 || !key) {
    return NextResponse.json(
      { message: "Invalid payment reference." },
      { status: 400, headers }
    );
  }

  try {
    // Verify the existing WooCommerce order.
    const response = await fetch(
      wcUrl(`/orders/${id}`),
      {
        headers: {
          Authorization: wcAuthHeader(),
          Accept: "application/json",
        },
        cache: "no-store",
      }
    );

    if (!response.ok) {
      return NextResponse.json(
        { message: "Order could not be verified." },
        { status: 502, headers }
      );
    }

    const order = (await response.json()) as WooCommerceOrder;

    if (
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

    const wordpress = (
      process.env.NEXT_PUBLIC_WORDPRESS_URL ||
      "https://cms.hiilbox.com"
    ).replace(/\/$/, "");

    // Preserve the original checkout when direct
    // card payments are disabled.
    if (
      process.env.HIILBOX_DIRECT_CARD_PAYMENT !== "true"
    ) {
      const url = new URL(
        `/checkout/order-pay/${id}/`,
        wordpress
      );

      url.searchParams.set("pay_for_order", "true");
      url.searchParams.set("key", key);

      return NextResponse.redirect(url, {
        status: 303,
        headers,
      });
    }

    // Only the original Sifalo card gateway is supported.
    if (order.payment_method !== "card_pay") {
      return NextResponse.json(
        { message: "Unsupported direct card gateway." },
        { status: 400, headers }
      );
    }

    const secret =
      process.env.HIILBOX_CHECKOUT_SECRET;

    if (!secret) {
      console.error(
        "[HiilBox Card] Checkout secret is missing."
      );

      return NextResponse.json(
        {
          message:
            "Card payment configuration is unavailable.",
        },
        { status: 503, headers }
      );
    }

    // Initiate payment through the WordPress bridge.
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
        redirect: "error",
      }
    );

const payment = (await paymentResponse
  .json()
  .catch(() => null)) as CardPaymentResponse | null;


    if (
      !paymentResponse.ok ||
      payment?.success !== true ||
      typeof payment?.redirect_url !== "string"
    ) {
      console.error(
        "[HiilBox Card] Payment initiation failed.",
        {
          orderId: id,
          status: paymentResponse.status,
        }
      );

      return NextResponse.json(
        {
          message:
            "Unable to open secure card payment. Please contact support before retrying.",
          order_id: id,
        },
        {
          status:
            paymentResponse.status === 409 ? 409 : 502,
          headers,
        }
      );
    }

    // Validate the hosted Sifalo payment destination.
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
      console.error(
        "[HiilBox Card] Invalid payment destination.",
        { orderId: id }
      );

      return NextResponse.json(
        {
          message: "Invalid secure payment destination.",
        },
        { status: 502, headers }
      );
    }

    // Redirect directly to Sifalo hosted card checkout.
    return NextResponse.redirect(paymentUrl, {
      status: 303,
      headers,
    });

  } catch {
    console.error(
      "[HiilBox Card] Unexpected payment error.",
      { orderId: id }
    );

    return NextResponse.json(
      {
        message: "Unable to open secure payment page.",
      },
      { status: 502, headers }
    );
  }
}
