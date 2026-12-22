import { NextRequest, NextResponse } from "next/server";
import { getRuntimeEnv, sendPlatformEmail } from "@/lib/server/smtp";

const ENQUIRY_LABELS: Record<string, string> = {
  general: "General Enquiry",
  fundraiser: "Fundraiser & KYC Support",
  donation: "Donation & Payment Support",
  partnership: "Organization & Partnership",
  other: "Other Enquiry",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isValidEmail(email: string): boolean {
  return (
    email.length <= 254 &&
    /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email)
  );
}

export async function POST(request: NextRequest) {
  const headers = { "Cache-Control": "no-store, private" };

  try {
    const body = (await request.json().catch(() => null)) as {
      firstName?: unknown;
      lastName?: unknown;
      phone?: unknown;
      email?: unknown;
      enquiry?: unknown;
      message?: unknown;
      website?: unknown; // Honeypot field
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, message: "Invalid request payload." },
        { status: 400, headers }
      );
    }

    // Silent drop if hidden honeypot field was filled by an automated bot
    const honeypot = String(body.website ?? "").trim();
    if (honeypot) {
      return NextResponse.json(
        {
          success: true,
          message: "Thank you! Your message has been sent to our team.",
        },
        { status: 200, headers }
      );
    }

    const firstName = String(body.firstName ?? "").trim().slice(0, 80);
    const lastName = String(body.lastName ?? "").trim().slice(0, 80);
    const phone = String(body.phone ?? "").trim().slice(0, 40);
    const email = String(body.email ?? "").trim().slice(0, 254);
    const enquiryKey = String(body.enquiry ?? "general").trim().toLowerCase();
    const message = String(body.message ?? "").trim().slice(0, 5000);

    if (!firstName || !lastName) {
      return NextResponse.json(
        { success: false, message: "Please enter your first and last name." },
        { status: 400, headers }
      );
    }

    if (!phone || !/^[0-9+()\-\s]{6,30}$/.test(phone)) {
      return NextResponse.json(
        { success: false, message: "Please enter a valid phone number." },
        { status: 400, headers }
      );
    }

    if (!email || !isValidEmail(email)) {
      return NextResponse.json(
        { success: false, message: "Please enter a valid email address." },
        { status: 400, headers }
      );
    }

    if (!message || message.length < 5) {
      return NextResponse.json(
        { success: false, message: "Please enter your message." },
        { status: 400, headers }
      );
    }

    const enquiryLabel =
      ENQUIRY_LABELS[enquiryKey] ||
      String(body.enquiry || "General Enquiry").trim().slice(0, 80);
    const fullName = `${firstName} ${lastName}`.trim();

    const configuredTo = await getRuntimeEnv("CONTACT_TO_EMAILS");
    const configuredFrom = await getRuntimeEnv("SMTP_FROM");
    const configuredFromName = await getRuntimeEnv("SMTP_FROM_NAME");

    const recipients = configuredTo || "support@hiilbox.com,info@hiilbox.com";
    const fromEmail = configuredFrom || "no-reply@hiilbox.com";
    const fromName = configuredFromName || "Hiilbox";

    const clientIp =
      request.headers.get("CF-Connecting-IP") ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "Unknown";
    const submittedAt = new Date().toUTCString();

    const subject = `[Hiilbox Contact] ${enquiryLabel} - ${fullName}`;

    const text = [
      "New Contact Form Submission — Hiilbox",
      "--------------------------------------------------",
      `Name:       ${fullName}`,
      `Email:      ${email}`,
      `Phone:      ${phone}`,
      `Enquiry:    ${enquiryLabel}`,
      `Submitted:  ${submittedAt}`,
      `IP Address: ${clientIp}`,
      "--------------------------------------------------",
      "",
      "Message:",
      message,
      "",
      "--------------------------------------------------",
      "Tip: Click Reply in your email client to respond directly to the sender.",
    ].join("\n");

    const htmlMessage = escapeHtml(message).replace(/\r?\n/g, "<br />");

    const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background-color:#F6FAF7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#111c2d;">
  <div style="max-width:620px;margin:28px auto;padding:0 16px;">
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:18px;overflow:hidden;box-shadow:0 10px 30px rgba(15,45,65,0.06);">
      <div style="background:linear-gradient(135deg,#022A15 0%,#01A14B 100%);padding:24px 28px;color:#ffffff;">
        <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">Hiilbox Contact Form</div>
        <h1 style="margin:6px 0 0;font-size:21px;font-weight:800;">New ${escapeHtml(enquiryLabel)}</h1>
      </div>

      <div style="padding:26px 28px;">
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          <tr>
            <td style="padding:9px 0;color:#64748b;width:130px;font-weight:600;">Sender Name</td>
            <td style="padding:9px 0;color:#111c2d;font-weight:700;">${escapeHtml(fullName)}</td>
          </tr>
          <tr style="border-top:1px solid #f1f5f9;">
            <td style="padding:9px 0;color:#64748b;font-weight:600;">Email Address</td>
            <td style="padding:9px 0;"><a href="mailto:${escapeHtml(email)}" style="color:#01A14B;font-weight:700;text-decoration:none;">${escapeHtml(email)}</a></td>
          </tr>
          <tr style="border-top:1px solid #f1f5f9;">
            <td style="padding:9px 0;color:#64748b;font-weight:600;">Phone Number</td>
            <td style="padding:9px 0;color:#111c2d;font-weight:600;">${escapeHtml(phone)}</td>
          </tr>
          <tr style="border-top:1px solid #f1f5f9;">
            <td style="padding:9px 0;color:#64748b;font-weight:600;">Enquiry Type</td>
            <td style="padding:9px 0;"><span style="display:inline-block;background:#E6F6ED;color:#018b41;font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;">${escapeHtml(enquiryLabel)}</span></td>
          </tr>
          <tr style="border-top:1px solid #f1f5f9;">
            <td style="padding:9px 0;color:#64748b;font-weight:600;">Submitted</td>
            <td style="padding:9px 0;color:#475569;font-size:13px;">${escapeHtml(submittedAt)}</td>
          </tr>
        </table>

        <div style="margin-top:20px;padding:18px 20px;background:#F8FAFC;border:1px solid #e2e8f0;border-left:4px solid #01A14B;border-radius:12px;">
          <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;margin-bottom:8px;">Message</div>
          <div style="font-size:14.5px;line-height:1.65;color:#1e293b;">${htmlMessage}</div>
        </div>

        <div style="margin-top:20px;font-size:12.5px;color:#64748b;">
          Hit <strong>Reply</strong> in your email client to respond directly to <strong>${escapeHtml(fullName)}</strong> (${escapeHtml(email)}).
        </div>
      </div>

      <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 28px;font-size:11.5px;color:#94a3b8;display:flex;justify-content:space-between;">
        <span>Sent from no-reply@hiilbox.com · IP: ${escapeHtml(clientIp)}</span>
      </div>
    </div>
  </div>
</body>
</html>`;

    await sendPlatformEmail({
      fromEmail,
      fromName,
      to: recipients,
      replyToEmail: email,
      replyToName: fullName,
      subject,
      text,
      html,
    });

    return NextResponse.json(
      {
        success: true,
        message:
          "Thank you for reaching out! Your message has been sent to our team.",
      },
      { status: 200, headers }
    );
  } catch (err) {
    console.error("[Contact API] Failed to send contact email:", err);
    return NextResponse.json(
      {
        success: false,
        message:
          "Unable to send your message right now. Please try again or email support@hiilbox.com directly.",
      },
      { status: 502, headers }
    );
  }
}