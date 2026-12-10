"use client";

import { jsPDF } from "jspdf";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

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

export default function DonationReceiptDialog({
  open,
  receipt,
  onOpenChange,
}: {
  open: boolean;
  receipt: DonationReceipt | null;
  onOpenChange: (open: boolean) => void;
}) {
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

  function downloadPdf() {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const left = 20;
    const right = 190;
    let y = 24;

    doc.setFillColor(18, 196, 139);
    doc.rect(0, 0, 210, 24, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.text("HIILBOX", left, 16);

    doc.setTextColor(31, 41, 55);
    doc.setFontSize(18);
    y = 38;
    doc.text("Donation Receipt", left, y);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(107, 114, 128);
    y += 7;
    doc.text(`Ref Number: ${refNumber}`, left, y);
    doc.text(`Payment Time: ${formattedTime}`, right, y, { align: "right" });

    y += 12;
    doc.setDrawColor(229, 231, 235);
    doc.line(left, y, right, y);

    const rows: Array<[string, string]> = [
      ["Campaign", safe(currentReceipt.campaignTitle)],
      ["Ref Number", refNumber],
      ["Donation number", receiptNumber],
      ["Order number", `#${currentReceipt.orderId}`],
      ["Sender Name", senderName],
      [
        "Donation amount",
        showUsdEquivalent
          ? `${formattedDonation} (${formattedUsdDonation})`
          : formattedDonation,
      ],
      [
        "Platform Tip",
        showUsdEquivalent
          ? `${formattedTip} (${formattedUsdTip})`
          : formattedTip,
      ],
      [
        "Total Amount",
        showUsdEquivalent
          ? `${formattedTotal} (${formattedUsdTotal})`
          : formattedTotal,
      ],
      ["Payment Method", paymentMethodLabel],
      ["Payment Status", status],
    ];

    if (currentReceipt.donationUid) {
      rows.push(["Donation UID", currentReceipt.donationUid]);
    }
    if (currentReceipt.transactionId) {
      rows.push(["Transaction", safe(currentReceipt.transactionId)]);
    }

    y += 10;
    rows.forEach(([label, value]) => {
      doc.setFont("helvetica", "normal");
      doc.setTextColor(107, 114, 128);
      doc.text(label, left, y);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(31, 41, 55);
      const wrapped = doc.splitTextToSize(value, 92);
      doc.text(wrapped, right, y, { align: "right" });
      y += Math.max(9, wrapped.length * 5.5);
    });

    y += 2;
    doc.setDrawColor(229, 231, 235);
    doc.line(left, y, right, y);

    y += 12;
    doc.setFillColor(236, 253, 245);
    doc.roundedRect(left, y, 170, 22, 3, 3, "F");
    doc.setTextColor(5, 150, 105);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(
      paid
        ? "Thank you. Your payment has been successfully done."
        : "Your payment is being confirmed.",
      left + 8,
      y + 13
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(107, 114, 128);
    doc.text("Generated securely by Hiilbox.", left, 284);

    doc.save(
      `hiilbox-receipt-${receiptNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`
    );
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

  const donationUid = currentReceipt.donationUid?.trim() || "";
  const pdfReceiptUrl = donationUid
    ? `https://cms.hiilbox.com/public/#donations/${encodeURIComponent(donationUid)}/receipt`
    : currentReceipt.receiptPdfUrl?.startsWith("https://")
      ? currentReceipt.receiptPdfUrl
      : null;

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
                Payment Success!
              </DialogTitle>
              <DialogDescription className="mt-1 text-[13px] text-[#6B7280] sm:text-sm">
                Your payment has been successfully done.
              </DialogDescription>
            </DialogHeader>

            {/* Amounts Breakdown Box */}
            <div className="mt-6 rounded-xl bg-[#F8F9FA] px-5 py-4">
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
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 text-left">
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

            {/* PDF Receipt Action */}
            <div className="flex justify-center pt-1">
              {pdfReceiptUrl ? (
                <a
                  href={pdfReceiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex cursor-pointer items-center justify-center gap-2 py-1 text-sm font-semibold text-[#4B5563] transition-colors hover:text-[#111827]"
                >
                  {downloadIcon}
                  Get PDF Receipt
                </a>
              ) : (
                <button
                  type="button"
                  onClick={downloadPdf}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 py-1 text-sm font-semibold text-[#4B5563] transition-colors hover:text-[#111827]"
                >
                  {downloadIcon}
                  Get PDF Receipt
                </button>
              )}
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