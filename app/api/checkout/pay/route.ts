import { NextRequest, NextResponse } from "next/server";
import { gfcmHeaders, gfcmUrl, systemToken } from "../_server";
export async function POST(request: NextRequest) {
  try {
    const body: any = await request.json();
    const orderId = Number(body.order_id);
    if (!orderId) return NextResponse.json({ message: "order_id is required." }, { status: 400 });
const paymentUrl = gfcmUrl(`/orders/${orderId}/pay`);

console.log("[CHECKOUT] Payment URL:", paymentUrl);
console.log("[CHECKOUT] WooCommerce order ID:", orderId);

const token = await systemToken();

console.log("[CHECKOUT] System token obtained");

const response = await fetch(paymentUrl, {
      method: "POST", headers: gfcmHeaders(token), body: JSON.stringify({ account: String(body.account || "") }), cache: "no-store",
    });
    const data: any = await response.json().catch(() => null);

console.log("[CHECKOUT] HTTP status:", response.status);
console.log("[CHECKOUT] Response:", {
  success: data?.success,
  code: data?.code,
  message: data?.message,
  errors: data?.errors,
  order_id: data?.order_id,
  payment_status: data?.payment_status,
  has_redirect: Boolean(data?.redirect_url || data?.redirect),
});
    if (!response.ok) return NextResponse.json({ message: data?.message ?? "Payment failed.", details: data }, { status: response.status });
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Payment failed." }, { status: 500 });
  }
}
