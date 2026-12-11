"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";

const OPEN_SHARE_EVENT = "hiilbox:open-campaign-share";

export function openCampaignShareModal() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_SHARE_EVENT));
  }
}

export function CampaignShareButton({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={openCampaignShareModal}
      className={className}
    >
      {children}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  Pure-TS ISO/IEC 18004 QR Matrix Encoder (Versions 1–6, ECC Level L)       */
/* -------------------------------------------------------------------------- */

const QR_VERSION_SPECS: Array<{
  total: number;
  ecPerBlock: number;
  blocks: number;
  dataPerBlock: number;
}> = [
  { total: 0, ecPerBlock: 0, blocks: 0, dataPerBlock: 0 },
  { total: 26, ecPerBlock: 7, blocks: 1, dataPerBlock: 19 },
  { total: 44, ecPerBlock: 10, blocks: 1, dataPerBlock: 34 },
  { total: 70, ecPerBlock: 15, blocks: 1, dataPerBlock: 55 },
  { total: 100, ecPerBlock: 20, blocks: 1, dataPerBlock: 80 },
  { total: 134, ecPerBlock: 26, blocks: 1, dataPerBlock: 108 },
  { total: 172, ecPerBlock: 18, blocks: 2, dataPerBlock: 68 },
];

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsComputeDivisor(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsGetRemainder(data: Uint8Array, degree: number): Uint8Array {
  const divisor = rsComputeDivisor(degree);
  const rem = new Uint8Array(degree);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[degree - 1] = 0;
    for (let j = 0; j < degree; j++) {
      rem[j] ^= gfMul(divisor[j], factor);
    }
  }
  return rem;
}

function encodeQrMatrix(rawText: string): boolean[][] {
  const encoder = new TextEncoder();
  let bytes = encoder.encode(rawText);
  if (bytes.length > 134) {
    try {
      const u = new URL(rawText);
      bytes = encoder.encode(`${u.origin}${u.pathname}`.slice(0, 134));
    } catch {
      bytes = bytes.slice(0, 134);
    }
  }

  let version = 1;
  while (version < 6) {
    const cap =
      QR_VERSION_SPECS[version].blocks *
        QR_VERSION_SPECS[version].dataPerBlock -
      2;
    if (bytes.length <= cap) break;
    version++;
  }

  const spec = QR_VERSION_SPECS[version];
  const totalDataCodewords = spec.blocks * spec.dataPerBlock;
  const totalDataBits = totalDataCodewords * 8;

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
  pushBits(0, Math.min(4, totalDataBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(totalDataCodewords);
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataBytes[i >>> 3] = b;
  }
  let padIdx = bits.length >>> 3;
  for (let p = 0; padIdx < totalDataCodewords; padIdx++, p++) {
    dataBytes[padIdx] = p % 2 === 0 ? 0xec : 0x11;
  }

  const codewords: number[] = [];
  if (spec.blocks === 1) {
    const ec = rsGetRemainder(dataBytes, spec.ecPerBlock);
    for (let i = 0; i < dataBytes.length; i++) codewords.push(dataBytes[i]);
    for (let i = 0; i < ec.length; i++) codewords.push(ec[i]);
  } else {
    const b0 = dataBytes.slice(0, spec.dataPerBlock);
    const b1 = dataBytes.slice(spec.dataPerBlock);
    const ec0 = rsGetRemainder(b0, spec.ecPerBlock);
    const ec1 = rsGetRemainder(b1, spec.ecPerBlock);
    for (let i = 0; i < spec.dataPerBlock; i++) {
      codewords.push(b0[i], b1[i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      codewords.push(ec0[i], ec1[i]);
    }
  }

  const size = version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false)
  );
  const isFunc: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false)
  );

  const setFunc = (r: number, c: number, dark: boolean) => {
    modules[r][c] = dark;
    isFunc[r][c] = true;
  };

  for (let i = 0; i < size; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  const drawFinder = (cy: number, cx: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const y = cy + dy;
        const x = cx + dx;
        if (x >= 0 && x < size && y >= 0 && y < size) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFunc(y, x, dist !== 2 && dist !== 4);
        }
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(3, size - 4);
  drawFinder(size - 4, 3);

  if (version >= 2) {
    const ac = size - 7;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        setFunc(
          ac + dy,
          ac + dx,
          Math.max(Math.abs(dx), Math.abs(dy)) !== 1
        );
      }
    }
  }

  const drawFormatBits = (mask: number) => {
    const data = (1 << 3) | mask; // ECC Level L = 01
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const word = ((data << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((word >>> i) & 1) !== 0;

    for (let i = 0; i <= 5; i++) setFunc(i, 8, bit(i));
    setFunc(7, 8, bit(6));
    setFunc(8, 8, bit(7));
    setFunc(8, 7, bit(8));
    for (let i = 9; i < 15; i++) setFunc(8, 14 - i, bit(i));

    for (let i = 0; i < 8; i++) setFunc(8, size - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) setFunc(size - 15 + i, 8, bit(i));
    setFunc(size - 8, 8, true);
  };

  drawFormatBits(0);

  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunc[y][x] && bitIdx < totalBits) {
          modules[y][x] =
            ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
          bitIdx++;
        }
      }
    }
  }

  // Mask 0: (row + col) % 2 === 0
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunc[r][c] && (r + c) % 2 === 0) {
        modules[r][c] = !modules[r][c];
      }
    }
  }
  drawFormatBits(0);

  return modules;
}

function QrCodeSvg({
  value,
  size = 112,
}: {
  value: string;
  size?: number;
}) {
  const matrix = useMemo(() => encodeQrMatrix(value), [value]);
  const count = matrix.length;
  const quiet = 2;
  const viewSize = count + quiet * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="Campaign QR code"
      className="block rounded-lg bg-white"
    >
      <rect width={viewSize} height={viewSize} fill="#FFFFFF" />
      {matrix.map((row, r) =>
        row.map((dark, c) =>
          dark ? (
            <rect
              key={`${r}-${c}`}
              x={c + quiet}
              y={r + quiet}
              width={1}
              height={1}
              fill="#111C2D"
            />
          ) : null
        )
      )}
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/*  Story Poster Canvas Generator (1080 x 1920 PNG)                           */
/* -------------------------------------------------------------------------- */

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

async function generateStoryPosterDataUrl(opts: {
  title: string;
  fundraiserName: string;
  raisedAmount: number;
  goalAmount: number;
  progress: number;
  shareUrl: string;
  imageUrl?: string;
}): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // Rich emerald background gradient
  const bg = ctx.createLinearGradient(0, 0, 1080, 1920);
  bg.addColorStop(0, "#022A15");
  bg.addColorStop(0.5, "#043F21");
  bg.addColorStop(1, "#011A0D");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1920);

  // Decorative glow
  const glow = ctx.createRadialGradient(540, 320, 60, 540, 320, 620);
  glow.addColorStop(0, "rgba(18, 196, 139, 0.28)");
  glow.addColorStop(1, "rgba(18, 196, 139, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1000);

  // Brand pill header
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 52px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("HiilBox", 540, 130);

  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.font = "600 26px system-ui, -apple-system, sans-serif";
  ctx.fillText("VERIFIED CAMPAIGN", 540, 178);

  // Main white story card
  const cardX = 76;
  const cardY = 235;
  const cardW = 928;
  const cardH = 1480;
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 44);
  ctx.fill();

  // Attempt CORS-safe campaign image draw
  let drewHeroImage = false;
  if (opts.imageUrl) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        const timer = window.setTimeout(() => reject(new Error("timeout")), 2500);
        el.crossOrigin = "anonymous";
        el.onload = () => {
          window.clearTimeout(timer);
          resolve(el);
        };
        el.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error("img-error"));
        };
        el.src = opts.imageUrl!;
      });

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(cardX + 36, cardY + 36, cardW - 72, 460, 28);
      ctx.clip();
      const scale = Math.max(
        (cardW - 72) / img.width,
        460 / img.height
      );
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(
        img,
        cardX + 36 + (cardW - 72 - dw) / 2,
        cardY + 36 + (460 - dh) / 2,
        dw,
        dh
      );
      ctx.restore();
      drewHeroImage = true;
    } catch {
      drewHeroImage = false;
    }
  }

  if (!drewHeroImage) {
    const heroGrad = ctx.createLinearGradient(
      cardX + 36,
      cardY + 36,
      cardX + cardW - 36,
      cardY + 496
    );
    heroGrad.addColorStop(0, "#01A14B");
    heroGrad.addColorStop(1, "#046C36");
    ctx.fillStyle = heroGrad;
    ctx.beginPath();
    ctx.roundRect(cardX + 36, cardY + 36, cardW - 72, 460, 28);
    ctx.fill();

    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = "800 54px system-ui, -apple-system, sans-serif";
    ctx.fillText("Support This Cause", 540, cardY + 280);
  }

  // Organizer & Title
  ctx.textAlign = "left";
  ctx.fillStyle = "#01A14B";
  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `Organized by ${opts.fundraiserName}`,
    cardX + 56,
    cardY + 565
  );

  ctx.fillStyle = "#111C2D";
  ctx.font = "800 46px system-ui, -apple-system, sans-serif";
  const titleLines = wrapCanvasText(ctx, opts.title, cardW - 112, 3);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, cardX + 56, cardY + 635 + idx * 58);
  });

  // Progress bar
  const barY = cardY + 850;
  const barW = cardW - 112;
  ctx.fillStyle = "#E5E7EB";
  ctx.beginPath();
  ctx.roundRect(cardX + 56, barY, barW, 24, 12);
  ctx.fill();

  const fillW = Math.max(24, (Math.min(100, opts.progress) / 100) * barW);
  ctx.fillStyle = "#01A14B";
  ctx.beginPath();
  ctx.roundRect(cardX + 56, barY, fillW, 24, 12);
  ctx.fill();

  ctx.fillStyle = "#111C2D";
  ctx.font = "800 44px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `$${opts.raisedAmount.toLocaleString()} raised`,
    cardX + 56,
    barY + 82
  );

  ctx.fillStyle = "#5A6A85";
  ctx.font = "600 30px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `of $${opts.goalAmount.toLocaleString()} USD goal (${opts.progress}%)`,
    cardX + 56,
    barY + 128
  );

  // QR Box inside poster
  const qrMatrix = encodeQrMatrix(opts.shareUrl);
  const qrBoxY = barY + 185;
  ctx.fillStyle = "#F8FAFC";
  ctx.beginPath();
  ctx.roundRect(cardX + 56, qrBoxY, barW, 340, 28);
  ctx.fill();

  const cell = Math.floor(250 / (qrMatrix.length + 4));
  const qrDrawSize = cell * (qrMatrix.length + 4);
  const qrX = cardX + 92;
  const qrY = qrBoxY + Math.floor((340 - qrDrawSize) / 2);

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(qrX, qrY, qrDrawSize, qrDrawSize);
  ctx.fillStyle = "#111C2D";
  qrMatrix.forEach((row, r) => {
    row.forEach((dark, c) => {
      if (dark) {
        ctx.fillRect(
          qrX + (c + 2) * cell,
          qrY + (r + 2) * cell,
          cell,
          cell
        );
      }
    });
  });

  ctx.fillStyle = "#111C2D";
  ctx.font = "800 34px system-ui, -apple-system, sans-serif";
  ctx.fillText("Scan to Donate", qrX + qrDrawSize + 40, qrBoxY + 135);

  ctx.fillStyle = "#5A6A85";
  ctx.font = "500 25px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    "Point your phone camera at the",
    qrX + qrDrawSize + 40,
    qrBoxY + 185
  );
  ctx.fillText(
    "QR code or visit the link below.",
    qrX + qrDrawSize + 40,
    qrBoxY + 220
  );

  // Footer URL
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "600 26px system-ui, -apple-system, sans-serif";
  ctx.fillText(opts.shareUrl, 540, 1815);

  try {
    return canvas.toDataURL("image/png");
  } catch {
    return opts.imageUrl
      ? generateStoryPosterDataUrl({ ...opts, imageUrl: undefined })
      : "";
  }
}

/* -------------------------------------------------------------------------- */
/*  Main Quick Share Modal Component                                          */
/* -------------------------------------------------------------------------- */

export interface CampaignQuickShareModalProps {
  campaignId: number | string;
  title: string;
  fundraiserName?: string;
  imageUrl?: string;
  raisedAmount: number;
  goalAmount: number;
  progress: number;
}

type ModalView = "main" | "poster" | "widget";
type MessageLang = "en" | "so";

export default function CampaignQuickShareModal({
  campaignId,
  title,
  fundraiserName = "Organizer",
  imageUrl,
  raisedAmount,
  goalAmount,
  progress,
}: CampaignQuickShareModalProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<ModalView>("main");
  const [origin, setOrigin] = useState("https://hiilbox.com");
  const [canNativeShare, setCanNativeShare] = useState(false);

  const [linkCopied, setLinkCopied] = useState(false);
  const [msgCopied, setMsgCopied] = useState(false);
  const [widgetCopied, setWidgetCopied] = useState(false);

  const [lang, setLang] = useState<MessageLang>("en");
  const [customMessages, setCustomMessages] = useState<{
    en: string;
    so: string;
  }>(() => ({
    en: `Please join me in supporting "${title}" on HiilBox. Every donation and share makes a real difference!`,
    so: `Fadlan igala qayb qaado taageerada ololahan "${title}" ee HiilBox. Deeq kasta iyo faafin kastaba wax weyn ayay taraysaa!`,
  }));

  const [posterUrl, setPosterUrl] = useState<string>("");
  const [generatingPoster, setGeneratingPoster] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
      setCanNativeShare(typeof navigator.share === "function");
    }
  }, []);

  useEffect(() => {
    const handleOpen = () => {
      setView("main");
      setOpen(true);
    };
    window.addEventListener(OPEN_SHARE_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_SHARE_EVENT, handleOpen);
  }, []);

  const shareUrl = `${origin}/campaigns/${campaignId}`;
  const activeMessage = customMessages[lang];
  const fullShareText = `${activeMessage}\n${shareUrl}`;

  const copyText = async (
    text: string,
    setter: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      window.setTimeout(() => setter(false), 2200);
    } catch {
      // Fallback copy
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setter(true);
      window.setTimeout(() => setter(false), 2200);
    }
  };

  const openPopupWindow = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer,width=640,height=660");
  };

  const handleOpenPoster = useCallback(
    async (autoDownload = false) => {
      setView("poster");
      let dataUrl = posterUrl;
      if (!dataUrl) {
        setGeneratingPoster(true);
        dataUrl = await generateStoryPosterDataUrl({
          title,
          fundraiserName,
          raisedAmount,
          goalAmount,
          progress,
          shareUrl,
          imageUrl,
        });
        setPosterUrl(dataUrl);
        setGeneratingPoster(false);
      }
      if (autoDownload && dataUrl) {
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = `hiilbox-campaign-${campaignId}-story.png`;
        a.click();
      }
    },
    [
      posterUrl,
      title,
      fundraiserName,
      raisedAmount,
      goalAmount,
      progress,
      shareUrl,
      imageUrl,
      campaignId,
    ]
  );

  const handlePrintQr = () => {
    const matrix = encodeQrMatrix(shareUrl);
    const size = matrix.length + 4;
    const rects = matrix
      .flatMap((row, r) =>
        row.map((dark, c) =>
          dark
            ? `<rect x="${c + 2}" y="${r + 2}" width="1" height="1" fill="#111C2D"/>`
            : ""
        )
      )
      .join("");

    const win = window.open("", "_blank", "width=720,height=900");
    if (!win) return;
    win.document.write(`<!doctype html>
      <html>
        <head>
          <title>${title.replace(/</g, "&lt;")} - QR Poster</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 48px 32px; text-align: center; color: #111c2d; }
            .card { max-width: 520px; margin: 0 auto; border: 2px solid #e5e7eb; border-radius: 28px; padding: 40px 32px; }
            .brand { color: #01A14B; font-weight: 800; font-size: 28px; letter-spacing: -0.02em; }
            h1 { font-size: 26px; line-height: 1.3; margin: 16px 0 8px; }
            .org { color: #5a6a85; font-size: 15px; margin-bottom: 28px; }
            .qr { display: inline-block; padding: 16px; border: 1px solid #e5e7eb; border-radius: 20px; background: #fff; }
            .cta { font-weight: 800; font-size: 20px; margin-top: 24px; color: #01A14B; }
            .url { color: #5a6a85; font-size: 13px; margin-top: 8px; word-break: break-all; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="brand">HiilBox</div>
            <h1>${title.replace(/</g, "&lt;")}</h1>
            <div class="org">Organized by ${fundraiserName.replace(/</g, "&lt;")}</div>
            <div class="qr">
              <svg width="240" height="240" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">
                <rect width="${size}" height="${size}" fill="#FFFFFF"/>
                ${rects}
              </svg>
            </div>
            <div class="cta">Scan with your phone camera to donate</div>
            <div class="url">${shareUrl}</div>
          </div>
          <script>window.onload = () => { window.print(); };</script>
        </body>
      </html>`);
    win.document.close();
  };

  const widgetSnippet = `<a href="${shareUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:10px;background:#01A14B;color:#ffffff;font-family:system-ui,sans-serif;font-weight:700;font-size:15px;padding:12px 24px;border-radius:9999px;text-decoration:none;box-shadow:0 6px 18px rgba(1,161,75,0.25);">Donate on HiilBox</a>`;

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      className="relative z-[9999]"
    >
      {/* Frosted Backdrop */}
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-xs transition-opacity"
        aria-hidden="true"
      />

      <div className="fixed inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
        <DialogPanel className="relative flex max-h-[92dvh] w-full sm:max-w-[500px] flex-col overflow-hidden rounded-t-[28px] sm:rounded-[26px] border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-[#111827] text-[#111c2d] dark:text-white shadow-[0_24px_70px_rgba(0,0,0,0.35)] transition-all">
          {/* Sticky Header */}
          <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800/90 px-6 py-4 shrink-0">
            <div className="flex items-center gap-2.5">
              {view !== "main" && (
                <button
                  type="button"
                  onClick={() => setView("main")}
                  aria-label="Back to quick share"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                >
                  <svg
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
              )}
              <DialogTitle className="text-[20px] font-extrabold tracking-tight text-[#111c2d] dark:text-white">
                {view === "poster"
                  ? "Shareable Story Poster"
                  : view === "widget"
                    ? "Website Donate Button"
                    : "Quick share"}
              </DialogTitle>
            </div>

            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close modal"
              className="flex h-9 w-9 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white transition-colors"
            >
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="overflow-y-auto px-6 py-5 space-y-6">
            {view === "main" && (
              <>
                {/* 1. Unique Link Copy Box */}
                <div className="space-y-2.5">
                  <div className="flex items-stretch rounded-2xl border border-gray-200 dark:border-gray-700/90 bg-gray-50/70 dark:bg-gray-900/70 p-1.5 focus-within:border-[#01A14B] transition-colors">
                    <div className="min-w-0 flex-1 px-3 py-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Your unique link
                      </p>
                      <p className="truncate text-sm font-semibold text-[#111c2d] dark:text-gray-100">
                        {shareUrl}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => copyText(shareUrl, setLinkCopied)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
                        linkCopied
                          ? "bg-[#01A14B] text-white shadow-xs"
                          : "bg-white dark:bg-gray-800 text-[#111c2d] dark:text-white border border-gray-200 dark:border-gray-700 hover:border-[#01A14B] dark:hover:border-[#12C48B]"
                      }`}
                    >
                      {linkCopied ? (
                        <>
                          <svg
                            className="h-4 w-4"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          Copied!
                        </>
                      ) : (
                        <>
                          <svg
                            className="h-4 w-4"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.1"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <rect
                              width="14"
                              height="14"
                              x="8"
                              y="8"
                              rx="2"
                              ry="2"
                            />
                            <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                          </svg>
                          Copy link
                        </>
                      )}
                    </button>
                  </div>

                  {canNativeShare && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator
                          .share({
                            title,
                            text: activeMessage,
                            url: shareUrl,
                          })
                          .catch(() => {});
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-50 dark:bg-[#01A14B]/15 py-2.5 text-xs font-bold text-[#01A14B] dark:text-[#12C48B] hover:bg-emerald-100/80 dark:hover:bg-[#01A14B]/25 transition-colors"
                    >
                      <svg
                        className="h-4 w-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                        <polyline points="16 6 12 2 8 6" />
                        <line x1="12" x2="12" y1="2" y2="15" />
                      </svg>
                      Share directly via your device apps
                    </button>
                  )}
                </div>

                {/* 2. Reach More Donors + Bilingual Tailored Message */}
                <div>
                  <h3 className="text-[17px] font-extrabold text-[#111c2d] dark:text-white">
                    Reach more donors by sharing
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#5a6a85] dark:text-gray-400">
                    We&apos;ve written tailored messages and auto-generated
                    posters based on this fundraiser for you to share.
                  </p>

                  {/* Tailored Message Switcher */}
                  <div className="mt-3.5 rounded-2xl border border-gray-200/80 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-900/60 p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="inline-flex rounded-lg bg-gray-200/70 dark:bg-gray-800 p-0.5 text-xs font-bold">
                        <button
                          type="button"
                          onClick={() => setLang("en")}
                          className={`rounded-md px-2.5 py-1 transition-colors ${
                            lang === "en"
                              ? "bg-white dark:bg-gray-700 text-[#111c2d] dark:text-white shadow-2xs"
                              : "text-gray-600 dark:text-gray-400"
                          }`}
                        >
                          English
                        </button>
                        <button
                          type="button"
                          onClick={() => setLang("so")}
                          className={`rounded-md px-2.5 py-1 transition-colors ${
                            lang === "so"
                              ? "bg-white dark:bg-gray-700 text-[#111c2d] dark:text-white shadow-2xs"
                              : "text-gray-600 dark:text-gray-400"
                          }`}
                        >
                          Af-Soomaali
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => copyText(fullShareText, setMsgCopied)}
                        className="text-xs font-bold text-[#01A14B] dark:text-[#12C48B] hover:underline"
                      >
                        {msgCopied ? "Message copied!" : "Copy message"}
                      </button>
                    </div>

                    <textarea
                      rows={2}
                      value={activeMessage}
                      onChange={(e) =>
                        setCustomMessages((prev) => ({
                          ...prev,
                          [lang]: e.target.value,
                        }))
                      }
                      aria-label="Tailored share message"
                      className="w-full resize-none bg-transparent text-xs leading-relaxed text-gray-700 dark:text-gray-200 focus:outline-none"
                    />
                  </div>

                  {/* 3. Two-Column Social & Action Grid */}
                  <div className="mt-4 grid grid-cols-2 gap-2.5">
                    {/* WhatsApp */}
                    <button
                      type="button"
                      onClick={() =>
                        openPopupWindow(
                          `https://api.whatsapp.com/send?text=${encodeURIComponent(fullShareText)}`
                        )
                      }
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white shadow-xs group-hover:scale-105 transition-transform">
                        <svg
                          className="h-5 w-5"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                        >
                          <path d="M12.03 2c-5.52 0-10 4.48-10 10 0 1.77.46 3.49 1.34 5.01L2 22l5.13-1.34A9.96 9.96 0 0 0 12.03 22c5.52 0 10-4.48 10-10s-4.48-10-10-10Zm5.82 14.15c-.24.68-1.41 1.3-1.95 1.38-.5.08-1.13.11-1.83-.11-.42-.14-.97-.32-1.67-.62-2.94-1.27-4.86-4.24-5.01-4.44-.15-.2-1.2-1.59-1.2-3.04 0-1.44.76-2.15 1.03-2.45.27-.29.59-.37.79-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.25.59.84 2.05.91 2.2.07.15.12.32.02.52-.1.2-.15.32-.3.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.76 1.26 1.64 2.04 1.13 1 2.08 1.31 2.37 1.46.29.15.46.12.63-.07.17-.2.74-.86.94-1.15.2-.29.39-.25.66-.15.27.1 1.72.81 2.02.96.29.15.49.22.56.34.08.13.08.73-.17 1.41Z" />
                        </svg>
                      </span>
                      <span className="text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        WhatsApp
                      </span>
                    </button>

                    {/* Facebook */}
                    <button
                      type="button"
                      onClick={() =>
                        openPopupWindow(
                          `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(activeMessage)}`
                        )
                      }
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-white shadow-xs group-hover:scale-105 transition-transform">
                        <svg
                          className="h-5 w-5"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                        >
                          <path d="M22 12c0-5.52-4.48-10-10-10S2 6.48 2 12c0 4.84 3.44 8.87 8 9.8V15H8v-3h2V9.5C10 7.57 11.57 6 13.5 6H16v3h-2c-.55 0-1 .45-1 1v2h3v3h-3v6.95c5.05-.5 9-4.76 9-9.95Z" />
                        </svg>
                      </span>
                      <span className="text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        Facebook
                      </span>
                    </button>

                    {/* Story Poster (NEW!) */}
                    <button
                      type="button"
                      onClick={() => handleOpenPoster(false)}
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white shadow-xs group-hover:scale-105 transition-transform">
                        <svg
                          className="h-5 w-5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect
                            width="18"
                            height="18"
                            x="3"
                            y="3"
                            rx="5"
                            ry="5"
                          />
                          <circle cx="12" cy="12" r="4" />
                          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
                        </svg>
                      </span>
                      <span className="flex items-center gap-1.5 text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        Story
                        <span className="rounded-full bg-emerald-100 dark:bg-[#01A14B]/25 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#01A14B] dark:text-[#12C48B]">
                          NEW!
                        </span>
                      </span>
                    </button>

                    {/* Telegram */}
                    <button
                      type="button"
                      onClick={() =>
                        openPopupWindow(
                          `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(activeMessage)}`
                        )
                      }
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#229ED9] text-white shadow-xs group-hover:scale-105 transition-transform">
                        <svg
                          className="h-5 w-5"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                        >
                          <path d="M11.94 2C6.45 2 2 6.45 2 11.94s4.45 9.94 9.94 9.94 9.94-4.45 9.94-9.94S17.43 2 11.94 2Zm4.87 6.82-1.64 7.73c-.12.55-.45.68-.9.42l-2.5-1.84-1.2 1.16c-.14.13-.25.25-.51.25l.18-2.55 4.64-4.19c.2-.18-.04-.28-.31-.1l-5.73 3.61-2.47-.77c-.54-.17-.55-.54.11-.8l9.65-3.72c.45-.16.84.11.68.8Z" />
                        </svg>
                      </span>
                      <span className="text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        Telegram
                      </span>
                    </button>

                    {/* Email */}
                    <a
                      href={`mailto:?subject=${encodeURIComponent(`Support "${title}" on HiilBox`)}&body=${encodeURIComponent(fullShareText)}`}
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 group-hover:scale-105 transition-transform">
                        <svg
                          className="h-5 w-5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect width="20" height="16" x="2" y="4" rx="2" />
                          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                        </svg>
                      </span>
                      <span className="text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        Email
                      </span>
                    </a>

                    {/* LinkedIn */}
                    <button
                      type="button"
                      onClick={() =>
                        openPopupWindow(
                          `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`
                        )
                      }
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0A66C2] text-white shadow-xs group-hover:scale-105 transition-transform">
                        <svg
                          className="h-4 w-4"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                        >
                          <path d="M6.94 5a2 2 0 1 1-4-.002 2 2 0 0 1 4 .002ZM7 8.48H3V21h4V8.48Zm6.32 0H9.34V21h3.94v-6.57c0-3.66 4.77-4 4.77 0V21H22v-7.93c0-6.17-7.06-5.94-8.72-2.91l.04-1.68Z" />
                        </svg>
                      </span>
                      <span className="text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        LinkedIn
                      </span>
                    </button>

                    {/* X */}
                    <button
                      type="button"
                      onClick={() =>
                        openPopupWindow(
                          `https://twitter.com/intent/tweet?text=${encodeURIComponent(activeMessage)}&url=${encodeURIComponent(shareUrl)}`
                        )
                      }
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black dark:bg-white text-white dark:text-black shadow-xs group-hover:scale-105 transition-transform">
                        <svg
                          className="h-4 w-4"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                        >
                          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                        </svg>
                      </span>
                      <span className="text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        X
                      </span>
                    </button>

                    {/* Print QR Code */}
                    <button
                      type="button"
                      onClick={handlePrintQr}
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 group-hover:scale-105 transition-transform">
                        <svg
                          className="h-5 w-5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect width="5" height="5" x="3" y="3" rx="1" />
                          <rect width="5" height="5" x="16" y="3" rx="1" />
                          <rect width="5" height="5" x="3" y="16" rx="1" />
                          <path d="M21 16h-3a2 2 0 0 0-2 2v3" />
                          <path d="M21 21v.01" />
                          <path d="M12 7v3a2 2 0 0 1-2 2H7" />
                          <path d="M3 12h.01" />
                          <path d="M12 3h.01" />
                          <path d="M12 16v.01" />
                          <path d="M16 12h1" />
                          <path d="M21 12v.01" />
                          <path d="M12 21v-1" />
                        </svg>
                      </span>
                      <span className="text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        Print QR code
                      </span>
                    </button>

                    {/* Website Widget */}
                    <button
                      type="button"
                      onClick={() => setView("widget")}
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 group-hover:scale-105 transition-transform">
                        <svg
                          className="h-5 w-5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="16 18 22 12 16 6" />
                          <polyline points="8 6 2 12 8 18" />
                        </svg>
                      </span>
                      <span className="text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        Website widget
                      </span>
                    </button>

                    {/* SMS / Text Message */}
                    <a
                      href={`sms:?&body=${encodeURIComponent(fullShareText)}`}
                      className="group flex items-center gap-3 rounded-xl border border-transparent hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 group-hover:scale-105 transition-transform">
                        <svg
                          className="h-5 w-5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                      </span>
                      <span className="text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        SMS / Text
                      </span>
                    </a>
                  </div>
                </div>

                {/* 4. Scannable QR Code Card */}
                <div className="flex items-center gap-4 rounded-2xl border border-gray-200/70 dark:border-gray-800 bg-[#F5F7F9] dark:bg-gray-900/80 p-4">
                  <div className="shrink-0 rounded-xl bg-white p-2 shadow-xs">
                    <QrCodeSvg value={shareUrl} size={104} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-extrabold text-[#111c2d] dark:text-white">
                      Prefer to share from your phone?
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-[#5a6a85] dark:text-gray-400">
                      Scan using your mobile camera to open this campaign and
                      share via your favorite apps.
                    </p>
                  </div>
                </div>

                {/* 5. Shareable Graphics Callout Card */}
                <div className="rounded-2xl border border-amber-200/80 dark:border-emerald-500/25 bg-[#FEF6E4] dark:bg-gradient-to-br dark:from-emerald-950/60 dark:to-gray-900 p-4">
                  <div className="flex items-start gap-3.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-300/70 dark:bg-[#01A14B]/25 text-amber-950 dark:text-[#12C48B]">
                      <svg
                        className="h-5 w-5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect
                          width="18"
                          height="18"
                          x="3"
                          y="3"
                          rx="2"
                          ry="2"
                        />
                        <circle cx="9" cy="9" r="2" />
                        <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                      </svg>
                    </span>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-sm font-extrabold text-gray-900 dark:text-white">
                        Shareable graphics
                      </h4>
                      <p className="mt-0.5 text-xs leading-relaxed text-gray-700 dark:text-gray-300">
                        Download an auto-generated story poster to post on
                        WhatsApp Status, Instagram, or TikTok.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleOpenPoster(true)}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-gray-300/90 dark:border-emerald-500/40 bg-white dark:bg-[#01A14B] px-4 py-1.5 text-xs font-extrabold text-gray-900 dark:text-white shadow-2xs hover:bg-gray-50 dark:hover:bg-[#018b41] transition-colors"
                      >
                        <svg
                          className="h-3.5 w-3.5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M12 3v12" />
                          <path d="m7 10 5 5 5-5" />
                          <path d="M5 20h14" />
                        </svg>
                        Download
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* Sub-view: Story Poster Preview & Download */}
            {view === "poster" && (
              <div className="space-y-4 text-center">
                <p className="text-xs text-[#5a6a85] dark:text-gray-400">
                  Sized for WhatsApp Status, Instagram Stories, and TikTok
                  (1080×1920).
                </p>

                <div className="mx-auto flex min-h-[340px] max-w-[240px] items-center justify-center overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-900 shadow-md">
                  {generatingPoster ? (
                    <p className="px-4 text-xs font-semibold text-gray-500 dark:text-gray-400">
                      Generating your poster...
                    </p>
                  ) : posterUrl ? (
                    <img
                      src={posterUrl}
                      alt={`${title} shareable poster`}
                      className="h-auto w-full object-contain"
                    />
                  ) : (
                    <p className="px-4 text-xs text-gray-500">
                      Unable to preview poster.
                    </p>
                  )}
                </div>

                {posterUrl && (
                  <a
                    href={posterUrl}
                    download={`hiilbox-campaign-${campaignId}-story.png`}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#01A14B] hover:bg-[#018b41] py-3.5 text-sm font-extrabold text-white transition-colors"
                  >
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 3v12" />
                      <path d="m7 10 5 5 5-5" />
                      <path d="M5 20h14" />
                    </svg>
                    Download HD Story Poster
                  </a>
                )}
              </div>
            )}

            {/* Sub-view: Website Embed Widget */}
            {view === "widget" && (
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-[#5a6a85] dark:text-gray-400">
                  Copy and paste this snippet into your website, blog, or
                  community page to link directly to this campaign.
                </p>

                <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900 p-6">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    Live Button Preview
                  </span>
                  <span className="inline-flex items-center gap-2 rounded-full bg-[#01A14B] px-6 py-3 text-sm font-bold text-white shadow-md">
                    Donate on HiilBox
                  </span>
                </div>

                <pre className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-950 p-3.5 text-[11px] leading-relaxed text-emerald-300">
                  <code>{widgetSnippet}</code>
                </pre>

                <button
                  type="button"
                  onClick={() => copyText(widgetSnippet, setWidgetCopied)}
                  className="w-full rounded-full bg-[#01A14B] hover:bg-[#018b41] py-3.5 text-sm font-extrabold text-white transition-colors"
                >
                  {widgetCopied ? "Embed Code Copied!" : "Copy Embed Code"}
                </button>
              </div>
            )}
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}