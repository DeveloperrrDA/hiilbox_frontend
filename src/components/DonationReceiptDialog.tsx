"use client";

import { useState } from "react";
import { jsPDF } from "jspdf";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const HIILBOX_LOGO_URL =
  "https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp";

export type DonationReceipt = {
  donationId?: number | null;
  donationUid?: string | null;
  orderId: number;
  transactionId?: string | null;
  campaignTitle: string;
  amount: number;
  tipAmount?: number;
  total: number;
  currency: string;
  usdAmount?: number | null;
  usdTipAmount?: number | null;
  usdTotal?: number | null;
  originalAmount?: number | null;
  originalCurrency?: string | null;
  exchangeRate?: number | null;
  receiptPdfUrl?: string | null;
  donorName?: string;
  paymentMethod?: string;
  paymentStatus?: string;
  date?: string;
};

function safe(value: unknown, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

/**
 * Normalizes typography to WinAnsi-safe characters so jsPDF's built-in
 * Helvetica/Courier fonts never render garbled glyph substitutes.
 */
function pdfSafeText(value: unknown, fallback = "-"): string {
  const raw = String(value ?? "")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, "")
    .trim();

  return raw || fallback;
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3)).trim()}...`;
}

function formatCurrencyCode(currencyCode: string): string {
  const code = String(currencyCode || "USD").trim().toUpperCase();
  return code === "SOS" ? "SLSH" : code;
}

function formatMoney(value: number, currencyCode: string): string {
  const formatted = Number(value || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const code = String(currencyCode || "USD").trim().toUpperCase();
  if (code === "USD") return `$${formatted}`;
  return `${formatCurrencyCode(code)} ${formatted}`;
}

function formatDateObj(date: Date): string {
  const datePart = date.toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
  const timePart = date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  return `${datePart}, ${timePart}`;
}

function formatPaymentTime(value?: string): string {
  if (!value || !value.trim()) {
    return formatDateObj(new Date());
  }

  const raw = value.trim();
  let parsed = new Date(raw);

  if (Number.isNaN(parsed.getTime())) {
    const match = raw.match(
      /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i
    );
    if (match) {
      const [, d, m, y, hh = "0", mm = "0", ss = "0", ampm] = match;
      let hour = Number(hh);
      if (ampm) {
        const upper = ampm.toUpperCase();
        if (upper === "PM" && hour < 12) hour += 12;
        if (upper === "AM" && hour === 12) hour = 0;
      }
      parsed = new Date(
        Number(y),
        Number(m) - 1,
        Number(d),
        hour,
        Number(mm),
        Number(ss)
      );
    }
  }

  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }

  return formatDateObj(parsed);
}

type LoadedLogo = {
  dataUrl: string;
  width: number;
  height: number;
};

let cachedLogoPromise: Promise<LoadedLogo | null> | null = null;

function loadHiilboxLogoPng(): Promise<LoadedLogo | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (cachedLogoPromise) return cachedLogoPromise;

  cachedLogoPromise = new Promise<LoadedLogo | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";

    const timer = window.setTimeout(() => {
      resolve(null);
    }, 1500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/png");
        resolve({ dataUrl, width: w, height: h });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      cachedLogoPromise = null;
      resolve(null);
    };

    img.src = HIILBOX_LOGO_URL;
  });

  return cachedLogoPromise;
}

function splitLines(doc: jsPDF, text: string, maxWidth: number): string[] {
  const raw = doc.splitTextToSize(text, maxWidth);
  return Array.isArray(raw) ? raw.map((line) => String(line)) : [String(raw)];
}

function drawDashedHorizontalLine(
  doc: jsPDF,
  x1: number,
  x2: number,
  y: number,
  dashLen = 1.8,
  gapLen = 1.4
) {
  for (let x = x1; x < x2; x += dashLen + gapLen) {
    doc.line(x, y, Math.min(x + dashLen, x2), y);
  }
}

function drawVectorCheckmark(
  doc: jsPDF,
  cx: number,
  cy: number,
  scale = 1
) {
  doc.setLineCap("round");
  doc.setLineJoin("round");
  doc.line(
    cx - 2.1 * scale,
    cy + 0.2 * scale,
    cx - 0.5 * scale,
    cy + 1.8 * scale
  );
  doc.line(
    cx - 0.5 * scale,
    cy + 1.8 * scale,
    cx + 2.4 * scale,
    cy - 1.5 * scale
  );
}

export default function DonationReceiptDialog({
  open,
  receipt,
  onOpenChange,
}: {
  open: boolean;
  receipt: DonationReceipt | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [downloading, setDownloading] = useState(false);

  if (!receipt) return null;

  const currentReceipt = receipt;

  const status = safe(currentReceipt.paymentStatus, "paid");
  const paid = ["paid", "processing", "completed"].includes(
    status.toLowerCase()
  );

  const receiptNumber =
    currentReceipt.donationUid?.trim() ||
    (currentReceipt.donationId
      ? `DON-${currentReceipt.donationId}`
      : `ORD-${currentReceipt.orderId}`);

  const refNumber = currentReceipt.donationId
    ? `#${currentReceipt.donationId}`
    : currentReceipt.orderId
      ? `#${currentReceipt.orderId}`
      : receiptNumber;

  const primaryCurrency =
    currentReceipt.currency?.trim().toUpperCase() || "USD";
  const origCurrency =
    currentReceipt.originalCurrency?.trim().toUpperCase() || "";

  const displayCurrency =
    primaryCurrency !== "USD"
      ? primaryCurrency
      : origCurrency && origCurrency !== "USD"
        ? origCurrency
        : "USD";

  const isForeignCurrency = displayCurrency !== "USD";

  const rate = Number(currentReceipt.exchangeRate ?? 0);
  const hasExchangeRate = Number.isFinite(rate) && rate > 0;

  const rawDonation = Number(currentReceipt.amount || 0);
  const rawTip = Number(currentReceipt.tipAmount || 0);
  const rawTotal = Number(currentReceipt.total || 0);

  let displayDonation = rawDonation;
  let displayTip = rawTip;
  let displayTotal = rawTotal;

  let usdDonation: number | null =
    currentReceipt.usdAmount != null &&
    Number.isFinite(Number(currentReceipt.usdAmount))
      ? Number(currentReceipt.usdAmount)
      : null;
  let usdTip: number | null =
    currentReceipt.usdTipAmount != null &&
    Number.isFinite(Number(currentReceipt.usdTipAmount))
      ? Number(currentReceipt.usdTipAmount)
      : null;
  let usdTotal: number | null =
    currentReceipt.usdTotal != null &&
    Number.isFinite(Number(currentReceipt.usdTotal))
      ? Number(currentReceipt.usdTotal)
      : null;

  if (isForeignCurrency) {
    if (primaryCurrency !== "USD") {
      displayDonation = rawDonation;
      displayTip = rawTip;
      displayTotal = rawTotal;

      if (hasExchangeRate) {
        if (usdDonation === null) usdDonation = rawDonation / rate;
        if (usdTip === null) usdTip = rawTip / rate;
        if (usdTotal === null) usdTotal = rawTotal / rate;
      }
    } else {
      if (usdDonation === null) usdDonation = rawDonation;
      if (usdTip === null) usdTip = rawTip;
      if (usdTotal === null) usdTotal = rawTotal;

      if (hasExchangeRate) {
        displayDonation = rawDonation * rate;
        displayTip = rawTip * rate;
        displayTotal =
          currentReceipt.originalAmount != null &&
          Number.isFinite(Number(currentReceipt.originalAmount)) &&
          Number(currentReceipt.originalAmount) > 0
            ? Number(currentReceipt.originalAmount)
            : rawTotal * rate;
      }
    }
  }

  const showUsdEquivalent =
    isForeignCurrency &&
    usdDonation !== null &&
    usdTip !== null &&
    usdTotal !== null;

  const formattedDonation = formatMoney(displayDonation, displayCurrency);
  const formattedTip = formatMoney(displayTip, displayCurrency);
  const formattedTotal = formatMoney(displayTotal, displayCurrency);

  const formattedUsdDonation =
    usdDonation !== null ? formatMoney(usdDonation, "USD") : "";
  const formattedUsdTip = usdTip !== null ? formatMoney(usdTip, "USD") : "";
  const formattedUsdTotal =
    usdTotal !== null ? formatMoney(usdTotal, "USD") : "";

  const formattedTime = formatPaymentTime(currentReceipt.date);
  const senderName = safe(currentReceipt.donorName, "Anonymous");
  const paymentMethodLabel = safe(currentReceipt.paymentMethod, "Payment");
  const campaignTitleLabel = safe(currentReceipt.campaignTitle, "Campaign");

  // External CMS receipt link disabled intentionally in favor of the generated PDF receipt:
  // const donationUid = currentReceipt.donationUid?.trim() || "";
  // const pdfReceiptUrl = donationUid
  //   ? `https://cms.hiilbox.com/public/#donations/${encodeURIComponent(donationUid)}/receipt`
  //   : null;

  async function downloadPdf() {
    if (downloading) return;
    setDownloading(true);

    try {
      const logo = await loadHiilboxLogoPng();

      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });

      const pageW = 210;
      const left = 18;
      const right = 192;
      const contentW = right - left;

      const safeCampaign = pdfSafeText(campaignTitleLabel, "Campaign");
      const safeSender = pdfSafeText(senderName, "Anonymous");
      const safeMethod = pdfSafeText(paymentMethodLabel, "Payment");
      const safeStatus = pdfSafeText(status, "Paid");
      const safeReceiptNo = pdfSafeText(receiptNumber, `ORD-${currentReceipt.orderId}`);
      const safeRefNo = pdfSafeText(refNumber, `#${currentReceipt.orderId}`);
      const safeTime = pdfSafeText(formattedTime);
      const displayCurrencyLabel = formatCurrencyCode(displayCurrency);

      // 1. Top Brand Accent Bar
      doc.setFillColor(1, 161, 75); // Hiilbox Emerald #01A14B
      doc.rect(0, 0, 154, 4.5, "F");
      doc.setFillColor(22, 50, 79); // Hiilbox Navy #16324F
      doc.rect(154, 0, pageW - 154, 4.5, "F");

      // 2. Header Row (Logo Left, Status Badge + Receipt Info Right)
      if (logo) {
        const logoH = 9.5;
        const logoW = Math.min(45, (logo.width / logo.height) * logoH);
        doc.addImage(logo.dataUrl, "PNG", left, 13.5, logoW, logoH);
      } else {
        // Crisp vector fallback brand mark
        doc.setFillColor(1, 161, 75);
        doc.roundedRect(left, 13.5, 9, 9, 2.2, 2.2, "F");
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.85);
        drawVectorCheckmark(doc, left + 4.5, 18, 0.85);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(18);
        doc.setTextColor(1, 161, 75);
        doc.text("Hiil", left + 11.5, 20.3);
        const hiilWidth = doc.getTextWidth("Hiil");
        doc.setTextColor(22, 50, 79);
        doc.text("box", left + 11.5 + hiilWidth, 20.3);
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(22, 50, 79);
      doc.text("OFFICIAL DONATION RECEIPT", left, 27.8);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text("hiilbox.com  |  Verified Contribution Statement", left, 32.2);

      // Right-hand Status Pill
      const badgeLabel = paid
        ? "PAID & CONFIRMED"
        : `STATUS: ${safeStatus.toUpperCase()}`;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      const badgeW = doc.getTextWidth(badgeLabel) + 11;
      const badgeX = right - badgeW;
      const badgeY = 13.5;
      const badgeH = 6.8;

      if (paid) {
        doc.setFillColor(220, 252, 231);
        doc.setDrawColor(134, 239, 172);
      } else {
        doc.setFillColor(254, 243, 199);
        doc.setDrawColor(252, 211, 77);
      }
      doc.setLineWidth(0.3);
      doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 3.4, 3.4, "FD");

      if (paid) {
        doc.setFillColor(1, 161, 75);
        doc.setTextColor(22, 101, 52);
      } else {
        doc.setFillColor(217, 119, 6);
        doc.setTextColor(180, 83, 9);
      }
      doc.circle(badgeX + 4.2, badgeY + badgeH / 2, 1.1, "F");
      doc.text(badgeLabel, badgeX + 7.2, badgeY + 4.5);

      // Receipt No & Issued Timestamp
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`Receipt: ${safeReceiptNo}`, right, 26.5, { align: "right" });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(100, 116, 139);
      doc.text(`Payment Date: ${safeTime}`, right, 31.8, { align: "right" });

      // Header Divider
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.35);
      doc.line(left, 36.8, right, 36.8);

      // 3. Thank-You Message Hero Banner
      let y = 41.5;
      const isNamedDonor =
        safeSender.toLowerCase() !== "anonymous" && safeSender !== "-";
      const thankYouHeading = isNamedDonor
        ? `Thank you for your donation, ${safeSender}!`
        : "Thank you for your generous donation!";

      const thankYouBody = paid
        ? `We deeply appreciate your generosity in supporting "${safeCampaign}". Your contribution has been received and recorded toward this campaign. Thank you for standing with this cause and making a meaningful difference.`
        : `Thank you for supporting "${safeCampaign}". Your contribution has been initiated with status "${safeStatus}" and will be updated as soon as final payment confirmation completes.`;

      const bannerTextX = left + 20;
      const bannerTextMaxW = contentW - 25;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11.5);
      const headingLines = splitLines(doc, thankYouHeading, bannerTextMaxW);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.8);
      const bodyLines = splitLines(doc, thankYouBody, bannerTextMaxW);

      const headingBlockH = headingLines.length * 5;
      const bodyBlockH = bodyLines.length * 4.2;
      const bannerH = Math.max(26, 9 + headingBlockH + 2 + bodyBlockH + 4.5);

      doc.setFillColor(240, 253, 244); // Soft Mint #F0FDF4
      doc.setDrawColor(187, 247, 208); // #BBF7D0
      doc.setLineWidth(0.35);
      doc.roundedRect(left, y, contentW, bannerH, 3.5, 3.5, "FD");

      // Circular Checkmark Emblem inside Banner
      const iconCx = left + 10.5;
      const iconCy = y + bannerH / 2;
      doc.setFillColor(1, 161, 75);
      doc.circle(iconCx, iconCy, 5.2, "F");
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.9);
      drawVectorCheckmark(doc, iconCx, iconCy, 0.95);

      let bannerCursorY = y + 8.5;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11.5);
      doc.setTextColor(6, 78, 59);
      doc.text(headingLines, bannerTextX, bannerCursorY);

      bannerCursorY += headingBlockH + 1.8;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.8);
      doc.setTextColor(51, 65, 85);
      doc.text(bodyLines, bannerTextX, bannerCursorY);

      y += bannerH + 6.5;

      // 4. Two-Column Details Cards (Donor & Payment vs. Campaign & References)
      const colGap = 6;
      const colW = (contentW - colGap) / 2;
      const colInnerW = colW - 10;
      const leftCardX = left;
      const rightCardX = left + colW + colGap;

      const leftFields: Array<[string, string]> = [
        ["DONOR / SENDER NAME", safeSender],
        ["PAYMENT METHOD", safeMethod],
        ["PAYMENT DATE & TIME", safeTime],
        [
          "PAYMENT STATUS",
          paid ? `${safeStatus.toUpperCase()} (Verified)` : safeStatus.toUpperCase(),
        ],
      ];

      const rightFields: Array<[string, string]> = [
        ["SUPPORTED CAMPAIGN", safeCampaign],
        [
          "REFERENCE & ORDER NO.",
          `Ref ${safeRefNo}  |  Order #${currentReceipt.orderId}`,
        ],
      ];

      if (currentReceipt.donationUid || currentReceipt.donationId) {
        const uidText = currentReceipt.donationUid
          ? pdfSafeText(currentReceipt.donationUid)
          : "";
        const idText = currentReceipt.donationId
          ? `#${currentReceipt.donationId}`
          : "";
        rightFields.push([
          "DONATION IDENTIFIER",
          uidText && idText ? `${uidText} (${idText})` : uidText || idText,
        ]);
      } else {
        rightFields.push(["RECEIPT NUMBER", safeReceiptNo]);
      }

      rightFields.push([
        "TRANSACTION REFERENCE",
        currentReceipt.transactionId
          ? pdfSafeText(currentReceipt.transactionId)
          : `Order #${currentReceipt.orderId}`,
      ]);

      const measureCardFields = (fields: Array<[string, string]>) => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        let totalH = 14; // Card title + top divider padding
        const prepared = fields.map(([label, val]) => {
          const lines = splitLines(doc, val, colInnerW).slice(0, 3);
          const itemH = 4 + lines.length * 4.2 + 2.6;
          totalH += itemH;
          return { label, lines, itemH };
        });
        return { totalH: totalH + 2.5, prepared };
      };

      const leftMeasured = measureCardFields(leftFields);
      const rightMeasured = measureCardFields(rightFields);
      const cardsH = Math.max(leftMeasured.totalH, rightMeasured.totalH);

      const renderDetailCard = (
        cardX: number,
        cardTitle: string,
        items: Array<{ label: string; lines: string[]; itemH: number }>
      ) => {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.35);
        doc.roundedRect(cardX, y, colW, cardsH, 3, 3, "FD");

        // Card Header
        doc.setFillColor(1, 161, 75);
        doc.circle(cardX + 5.8, y + 6.2, 1.1, "F");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.8);
        doc.setTextColor(22, 50, 79);
        doc.text(cardTitle, cardX + 8.5, y + 7.1);

        doc.setDrawColor(241, 245, 249);
        doc.setLineWidth(0.3);
        doc.line(cardX + 5, y + 10.2, cardX + colW - 5, y + 10.2);

        let itemY = y + 15.2;
        items.forEach(({ label, lines, itemH }) => {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(7.2);
          doc.setTextColor(100, 116, 139);
          doc.text(label, cardX + 5, itemY);

          doc.setFont("helvetica", "bold");
          doc.setFontSize(9);
          doc.setTextColor(15, 23, 42);
          doc.text(lines, cardX + 5, itemY + 4);

          itemY += itemH;
        });
      };

      renderDetailCard(
        leftCardX,
        "DONOR & PAYMENT DETAILS",
        leftMeasured.prepared
      );
      renderDetailCard(
        rightCardX,
        "CAMPAIGN & REFERENCES",
        rightMeasured.prepared
      );

      y += cardsH + 7;

      // 5. Itemized Financial Breakdown Table
      const tableX = left;
      const tableW = contentW;
      const headerH = 9;
      const lineRowH = 14;
      const hasRateRow = isForeignCurrency && hasExchangeRate;
      const rateRowH = hasRateRow ? 8.5 : 0;
      const totalRowH = showUsdEquivalent ? 17.5 : 15;
      const tableTotalH = headerH + lineRowH * 2 + rateRowH + totalRowH;

      // Outer Table Border
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.35);
      doc.roundedRect(tableX, y, tableW, tableTotalH, 3, 3, "FD");

      // Table Header Band
      doc.setFillColor(248, 250, 252);
      doc.rect(tableX + 0.4, y + 0.4, tableW - 0.8, headerH, "F");
      doc.setDrawColor(226, 232, 240);
      doc.line(tableX, y + headerH, tableX + tableW, y + headerH);

      const descColX = tableX + 5.5;
      const usdColX = tableX + tableW - 48;
      const amtColX = tableX + tableW - 5.5;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text("CONTRIBUTION BREAKDOWN", descColX, y + 5.8);
      if (showUsdEquivalent) {
        doc.text("USD EQUIVALENT", usdColX, y + 5.8, { align: "right" });
      }
      doc.text(`AMOUNT (${displayCurrencyLabel})`, amtColX, y + 5.8, {
        align: "right",
      });

      // Row 1: Campaign Donation
      let rowY = y + headerH;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text("Campaign Donation", descColX, rowY + 5.8);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Direct contribution to "${truncateText(safeCampaign, 64)}"`,
        descColX,
        rowY + 10.4
      );

      if (showUsdEquivalent) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text(pdfSafeText(formattedUsdDonation), usdColX, rowY + 7.8, {
          align: "right",
        });
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.8);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfSafeText(formattedDonation), amtColX, rowY + 7.8, {
        align: "right",
      });

      // Row Divider
      rowY += lineRowH;
      doc.setDrawColor(241, 245, 249);
      doc.line(tableX + 5, rowY, tableX + tableW - 5, rowY);

      // Row 2: Platform Tip
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text("Hiilbox Platform Tip", descColX, rowY + 5.8);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        "Voluntary support for Hiilbox platform operations",
        descColX,
        rowY + 10.4
      );

      if (showUsdEquivalent) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text(pdfSafeText(formattedUsdTip), usdColX, rowY + 7.8, {
          align: "right",
        });
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.8);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfSafeText(formattedTip), amtColX, rowY + 7.8, {
        align: "right",
      });

      rowY += lineRowH;

      // Optional Exchange Rate Row (SLSH / KES / Foreign Currencies)
      if (hasRateRow) {
        doc.setFillColor(248, 250, 252);
        doc.rect(tableX + 0.4, rowY, tableW - 0.8, rateRowH, "F");
        doc.setDrawColor(226, 232, 240);
        doc.line(tableX, rowY, tableX + tableW, rowY);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `Exchange Rate (${displayCurrencyLabel} to USD)`,
          descColX,
          rowY + 5.5
        );

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(51, 65, 85);
        doc.text(
          `1 USD = ${rate.toLocaleString("en-US", {
            maximumFractionDigits: 4,
          })} ${displayCurrencyLabel}`,
          amtColX,
          rowY + 5.5,
          { align: "right" }
        );

        rowY += rateRowH;
      }

      // Total Paid Highlight Bar
      doc.setFillColor(236, 253, 245); // #ECFDF5
      doc.rect(tableX + 0.4, rowY, tableW - 0.8, totalRowH - 0.4, "F");
      doc.setDrawColor(167, 243, 208);
      doc.line(tableX, rowY, tableX + tableW, rowY);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.8);
      doc.setTextColor(6, 78, 59);
      doc.text("TOTAL AMOUNT PAID", descColX, rowY + 6.8);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(4, 120, 87);
      doc.text(
        `Settled in ${displayCurrencyLabel} via ${safeMethod}`,
        descColX,
        rowY + 11.4
      );

      doc.setFont("helvetica", "bold");
      doc.setFontSize(13.5);
      doc.setTextColor(1, 139, 65);
      doc.text(
        pdfSafeText(formattedTotal),
        amtColX,
        rowY + (showUsdEquivalent ? 7.8 : 9.6),
        { align: "right" }
      );

      if (showUsdEquivalent) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.2);
        doc.setTextColor(4, 120, 87);
        doc.text(
          `Approx. ${pdfSafeText(formattedUsdTotal)} USD`,
          amtColX,
          rowY + 13.4,
          { align: "right" }
        );
      }

      y += tableTotalH + 6.5;

      // 6. Verification & Audit Strip
      const verifyH = 16.5;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.roundedRect(left, y, contentW, verifyH, 2.5, 2.5, "FD");

      doc.setFillColor(220, 252, 231);
      doc.circle(left + 8, y + verifyH / 2, 4, "F");
      doc.setDrawColor(1, 161, 75);
      doc.setLineWidth(0.7);
      drawVectorCheckmark(doc, left + 8, y + verifyH / 2, 0.72);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(22, 50, 79);
      doc.text("Authenticated Digital Receipt", left + 15, y + 6.8);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.6);
      doc.setTextColor(100, 116, 139);
      doc.text(
        "Official donation record generated by Hiilbox. Please keep for your personal records.",
        left + 15,
        y + 11.6
      );

      doc.setFont("courier", "bold");
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(`REC: ${safeReceiptNo}`, right - 4.5, y + 6.8, {
        align: "right",
      });
      doc.text(`ORD: #${currentReceipt.orderId}`, right - 4.5, y + 11.6, {
        align: "right",
      });

      y += verifyH;

      // 7. Perforated Bottom Footer
      const footerY = Math.max(y + 8, 268);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      drawDashedHorizontalLine(doc, left, right, footerY);

      doc.setFont("helvetica", "italic");
      doc.setFontSize(8.2);
      doc.setTextColor(71, 85, 105);
      doc.text(
        "Thank you once again for your kindness and for empowering communities through Hiilbox.",
        pageW / 2,
        footerY + 6.5,
        { align: "center" }
      );

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.8);
      doc.setTextColor(22, 50, 79);
      doc.text("Hiilbox  |  https://hiilbox.com", left, footerY + 13);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.setTextColor(148, 163, 184);
      doc.text(
        `Generated ${pdfSafeText(formatDateObj(new Date()))}  |  Page 1 of 1`,
        right,
        footerY + 13,
        { align: "right" }
      );

      doc.save(
        `hiilbox-receipt-${receiptNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`
      );
    } finally {
      setDownloading(false);
    }
  }

  const downloadIcon = (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[95vh] w-[calc(100%-2rem)] max-w-[420px] gap-0 overflow-y-auto border-0 bg-transparent p-2 shadow-none sm:rounded-none [&>button]:hidden">
        <div className="relative mx-auto w-full pt-8 drop-shadow-[0_18px_38px_rgba(0,0,0,0.22)]">
          {/* Floating Checkmark Badge */}
          <div className="absolute left-1/2 top-0 z-10 flex h-16 w-16 -translate-x-1/2 items-center justify-center rounded-full bg-white p-1.5 shadow-[0_6px_20px_rgba(18,196,139,0.32)]">
            <div className="flex h-full w-full items-center justify-center rounded-full bg-[#12C48B] text-white">
              <svg
                className="h-7 w-7"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
          </div>

          {/* Receipt Card Body */}
          <div className="rounded-t-[20px] bg-white px-6 pb-5 pt-12 sm:px-8">
            <DialogHeader className="items-center text-center">
              <DialogTitle className="text-[22px] font-bold tracking-tight text-[#1F2937] sm:text-2xl">
                {paid ? "Thank You for Your Donation!" : "Donation Initiated"}
              </DialogTitle>
              <DialogDescription className="mt-1.5 text-[13px] leading-relaxed text-[#6B7280] sm:text-sm">
                {paid
                  ? `Your generous support for "${campaignTitleLabel}" has been received.`
                  : `Your contribution to "${campaignTitleLabel}" is being confirmed.`}
              </DialogDescription>
            </DialogHeader>

            {/* Amounts Breakdown Box */}
            <div className="mt-5 rounded-xl bg-[#F8F9FA] px-5 py-4">
              <div className="space-y-3 text-[13.5px]">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[#6B7280]">Donation amount</span>
                  <span className="inline-flex items-baseline justify-end gap-1.5 text-right">
                    <strong className="font-bold text-[#1F2937]">
                      {formattedDonation}
                    </strong>
                    {showUsdEquivalent && (
                      <span className="text-xs font-normal text-[#7B818A]">
                        ({formattedUsdDonation})
                      </span>
                    )}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[#6B7280]">Platform Tip</span>
                  <span className="inline-flex items-baseline justify-end gap-1.5 text-right">
                    <strong className="font-bold text-[#1F2937]">
                      {formattedTip}
                    </strong>
                    {showUsdEquivalent && (
                      <span className="text-xs font-normal text-[#7B818A]">
                        ({formattedUsdTip})
                      </span>
                    )}
                  </span>
                </div>
              </div>

              <div className="my-3.5 border-t border-dashed border-[#D5D9DF]" />

              <div className="flex items-baseline justify-between gap-3 text-sm sm:text-[14.5px]">
                <span className="font-bold text-[#1F2937]">Total Amount</span>
                <span className="inline-flex items-baseline justify-end gap-1.5 text-right">
                  <strong className="font-bold text-[#12C48B]">
                    {formattedTotal}
                  </strong>
                  {showUsdEquivalent && (
                    <span className="text-xs font-normal text-[#7B818A]">
                      ({formattedUsdTotal})
                    </span>
                  )}
                </span>
              </div>
            </div>

            <div className="my-5 border-t border-[#ECEEF2]" />

            {/* 2x2 Metadata Grid */}
            <div className="grid grid-cols-2 gap-x-6 gap-y-4 text-left">
              <div>
                <p className="text-xs text-[#9CA3AF]">Ref Number</p>
                <p className="mt-1 text-[13.5px] font-bold text-[#1F2937]">
                  {refNumber}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#9CA3AF]">Payment Time</p>
                <p className="mt-1 text-[13.5px] font-bold text-[#1F2937]">
                  {formattedTime}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#9CA3AF]">Payment Method</p>
                <p className="mt-1 text-[13.5px] font-bold text-[#1F2937]">
                  {paymentMethodLabel}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#9CA3AF]">Sender Name</p>
                <p className="mt-1 truncate text-[13.5px] font-bold text-[#1F2937]">
                  {senderName}
                </p>
              </div>
            </div>

            <div className="my-5 border-t border-[#ECEEF2]" />

            {/* Generated PDF Receipt Action */}
            <div className="flex justify-center pt-0.5">
              <button
                type="button"
                onClick={() => void downloadPdf()}
                disabled={downloading}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#12C48B]/30 bg-[#ECFDF5] px-4 py-2.5 text-sm font-bold text-[#065F46] transition-colors hover:bg-[#D1FAE5] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {downloadIcon}
                {downloading ? "Preparing PDF Receipt..." : "Download PDF Receipt"}
              </button>
            </div>
          </div>

          {/* Scalloped Ticket Bottom Edge */}
          <svg
            viewBox="0 0 416 16"
            className="-mt-px block h-auto w-full text-white"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M 0 0 L 0 6 A 10 10 0 0 0 10 16 L 18 16 A 10 10 0 0 1 38 16 L 48 16 A 10 10 0 0 1 68 16 L 78 16 A 10 10 0 0 1 98 16 L 108 16 A 10 10 0 0 1 128 16 L 138 16 A 10 10 0 0 1 158 16 L 168 16 A 10 10 0 0 1 188 16 L 198 16 A 10 10 0 0 1 218 16 L 228 16 A 10 10 0 0 1 248 16 L 258 16 A 10 10 0 0 1 278 16 L 288 16 A 10 10 0 0 1 308 16 L 318 16 A 10 10 0 0 1 338 16 L 348 16 A 10 10 0 0 1 368 16 L 378 16 A 10 10 0 0 1 398 16 L 406 16 A 10 10 0 0 0 416 6 L 416 0 Z" />
          </svg>
        </div>
      </DialogContent>
    </Dialog>
  );
}