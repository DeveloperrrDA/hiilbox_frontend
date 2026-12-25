"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";
import { getCampaignUrl } from "@/lib/campaignUrl";

const OPEN_SHARE_EVENT = "hiilbox:open-campaign-share";
const HIILBOX_LOGO_URL =
  "https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp";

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
    const data = (1 << 3) | mask;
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
  size = 104,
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
/*  Canvas Helpers & Graphic Generators (Social Card + Vertical Story)        */
/* -------------------------------------------------------------------------- */

function loadCorsImage(url?: string): Promise<HTMLImageElement | null> {
  if (!url || !url.trim()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), 3500);
    img.crossOrigin = "anonymous";
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (lines.length === maxLines - 1) {
        let truncated = current || word;
        while (
          truncated.length > 1 &&
          ctx.measureText(`${truncated}…`).width > maxWidth
        ) {
          truncated = truncated.slice(0, -1);
        }
        lines.push(`${truncated}…`);
        return lines;
      }
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawVectorHiilboxLogo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale = 1,
  centered = false,
  lightText = false
) {
  ctx.save();
  const totalWidth = 178 * scale;
  const startX = centered ? x - totalWidth / 2 : x;
  const startY = centered ? y - 22 * scale : y;

  // Emerald rounded emblem
  ctx.fillStyle = "#01A14B";
  ctx.beginPath();
  ctx.roundRect(startX, startY, 44 * scale, 44 * scale, 12 * scale);
  ctx.fill();

  // White H/heart spark inside emblem
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 4.2 * scale;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(startX + 14 * scale, startY + 13 * scale);
  ctx.lineTo(startX + 14 * scale, startY + 31 * scale);
  ctx.moveTo(startX + 30 * scale, startY + 13 * scale);
  ctx.lineTo(startX + 30 * scale, startY + 31 * scale);
  ctx.moveTo(startX + 14 * scale, startY + 22 * scale);
  ctx.lineTo(startX + 30 * scale, startY + 22 * scale);
  ctx.stroke();

  // Wordmark
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${34 * scale}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = lightText ? "#FFFFFF" : "#111C2D";
  ctx.fillText("Hiil", startX + 54 * scale, startY + 23 * scale);
  const hiilW = ctx.measureText("Hiil").width;
  ctx.fillStyle = lightText ? "#34D399" : "#01A14B";
  ctx.fillText("Box", startX + 54 * scale + hiilW, startY + 23 * scale);
  ctx.restore();
}

function drawLogoOrFallback(
  ctx: CanvasRenderingContext2D,
  logoImg: HTMLImageElement | null,
  x: number,
  y: number,
  targetHeight: number,
  centered = false,
  lightText = false
) {
  if (logoImg && logoImg.naturalWidth > 0) {
    const ratio = logoImg.naturalWidth / logoImg.naturalHeight;
    const drawW = targetHeight * ratio;
    const drawX = centered ? x - drawW / 2 : x;
    const drawY = centered ? y - targetHeight / 2 : y;
    ctx.drawImage(logoImg, drawX, drawY, drawW, targetHeight);
  } else {
    drawVectorHiilboxLogo(
      ctx,
      x,
      y,
      targetHeight / 44,
      centered,
      lightText
    );
  }
}

function drawStickerPill(
  ctx: CanvasRenderingContext2D,
  opts: {
    cx: number;
    cy: number;
    angleDeg: number;
    text: string;
    fill: string;
    textColor: string;
    fontSize: number;
    padX: number;
    padY: number;
  }
) {
  ctx.save();
  ctx.translate(opts.cx, opts.cy);
  ctx.rotate((opts.angleDeg * Math.PI) / 180);
  ctx.font = `800 ${opts.fontSize}px system-ui, -apple-system, sans-serif`;
  const textW = ctx.measureText(opts.text).width;
  const innerW = textW + opts.padX * 2;
  const innerH = opts.fontSize + opts.padY * 2;
  const border = 8;
  const outerW = innerW + border * 2;
  const outerH = innerH + border * 2;

  ctx.shadowColor = "rgba(17, 28, 45, 0.14)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(-outerW / 2, -outerH / 2, outerW, outerH, outerH / 2);
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.fillStyle = opts.fill;
  ctx.beginPath();
  ctx.roundRect(-innerW / 2, -innerH / 2, innerW, innerH, innerH / 2);
  ctx.fill();

  ctx.fillStyle = opts.textColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(opts.text, 0, 1);
  ctx.restore();
}

function drawHeartSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleDeg = -12
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angleDeg * Math.PI) / 180);

  // Outer white sticker frame
  ctx.shadowColor = "rgba(17, 28, 45, 0.16)";
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(-50, -50, 100, 100, 26);
  ctx.fill();

  // Inner yellow square
  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#FDE047";
  ctx.beginPath();
  ctx.roundRect(-41, -41, 82, 82, 20);
  ctx.fill();

  // Heart outline
  ctx.strokeStyle = "#1F2937";
  ctx.lineWidth = 3.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(0, 18);
  ctx.bezierCurveTo(-24, 2, -26, -17, -12, -21);
  ctx.bezierCurveTo(-4, -23, 0, -16, 0, -12);
  ctx.bezierCurveTo(0, -16, 4, -23, 12, -21);
  ctx.bezierCurveTo(26, -17, 24, 2, 0, 18);
  ctx.stroke();

  ctx.restore();
}

async function generateSocialCardDataUrl(opts: {
  title: string;
  fundraiserName: string;
  raisedAmount: number;
  progress: number;
  imageUrl?: string;
}): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const [campaignImg, logoImg] = await Promise.all([
    loadCorsImage(opts.imageUrl),
    loadCorsImage(HIILBOX_LOGO_URL),
  ]);

  // Soft neutral canvas backdrop
  ctx.fillStyle = "#F3F4F6";
  ctx.fillRect(0, 0, 1200, 630);

  // Main white rounded card
  const cardX = 48;
  const cardY = 40;
  const cardW = 1104;
  const cardH = 550;
  const radius = 36;

  ctx.save();
  ctx.shadowColor = "rgba(17, 28, 45, 0.08)";
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, radius);
  ctx.fill();
  ctx.restore();

  // Clip inside card for right photo panel
  const photoX = 492;
  const photoY = cardY;
  const photoW = cardX + cardW - photoX;
  const photoH = 382;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, radius);
  ctx.clip();

  ctx.save();
  ctx.beginPath();
  ctx.rect(photoX, photoY, photoW, photoH);
  ctx.clip();

  if (campaignImg && campaignImg.naturalWidth > 0) {
    // Soft ambient background fill (handles portrait images cleanly)
    const bgScale =
      Math.max(photoW / campaignImg.naturalWidth, photoH / campaignImg.naturalHeight) *
      1.15;
    const bgW = campaignImg.naturalWidth * bgScale;
    const bgH = campaignImg.naturalHeight * bgScale;
    ctx.filter = "blur(22px) brightness(0.88)";
    ctx.drawImage(
      campaignImg,
      photoX + (photoW - bgW) / 2,
      photoY + (photoH - bgH) / 2,
      bgW,
      bgH
    );
    ctx.filter = "none";

    // Crisp foreground image
    const fgScale = Math.min(
      photoW / campaignImg.naturalWidth,
      photoH / campaignImg.naturalHeight
    );
    const coversWell =
      campaignImg.naturalWidth / campaignImg.naturalHeight >= 1.15;
    const finalScale = coversWell
      ? Math.max(
          photoW / campaignImg.naturalWidth,
          photoH / campaignImg.naturalHeight
        )
      : fgScale;
    const fgW = campaignImg.naturalWidth * finalScale;
    const fgH = campaignImg.naturalHeight * finalScale;
    ctx.drawImage(
      campaignImg,
      photoX + (photoW - fgW) / 2,
      photoY + (photoH - fgH) / 2,
      fgW,
      fgH
    );
  } else {
    // Branded HiilBox Logo Fallback Panel
    const grad = ctx.createLinearGradient(
      photoX,
      photoY,
      photoX + photoW,
      photoY + photoH
    );
    grad.addColorStop(0, "#ECFDF5");
    grad.addColorStop(0.5, "#D1FAE5");
    grad.addColorStop(1, "#E6FFFA");
    ctx.fillStyle = grad;
    ctx.fillRect(photoX, photoY, photoW, photoH);

    // Decorative soft rings
    ctx.fillStyle = "rgba(1, 161, 75, 0.07)";
    ctx.beginPath();
    ctx.arc(photoX + photoW * 0.82, photoY + 70, 140, 0, Math.PI * 2);
    ctx.fill();

    drawLogoOrFallback(
      ctx,
      logoImg,
      photoX + photoW / 2,
      photoY + photoH / 2 - 10,
      74,
      true,
      false
    );
  }
  ctx.restore();
  ctx.restore();

  // Left Column: Brand Mark + Title + Organizer
  drawLogoOrFallback(ctx, logoImg, cardX + 52, cardY + 50, 38, false, false);

  ctx.fillStyle = "#18181B";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = "800 42px system-ui, -apple-system, sans-serif";
  const titleLines = wrapCanvasText(ctx, opts.title, 355, 4);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, cardX + 52, cardY + 152 + idx * 52);
  });

  ctx.fillStyle = "#52525B";
  ctx.font = "700 24px system-ui, -apple-system, sans-serif";
  ctx.fillText("Organized by", cardX + 52, cardY + 432);

  ctx.fillStyle = "#71717A";
  ctx.font = "500 28px system-ui, -apple-system, sans-serif";
  const orgLines = wrapCanvasText(ctx, opts.fundraiserName, 340, 1);
  ctx.fillText(orgLines[0] || "Organizer", cardX + 52, cardY + 472);

  // Sticker 1: Tilted Yellow Heart overlapping top-left of photo
  drawHeartSticker(ctx, photoX + 8, cardY + 110, -13);

  // Sticker 2: Circular Progress Gauge overlapping bottom-left of photo
  const ringCx = photoX + 66;
  const ringCy = cardY + 420;
  ctx.save();
  ctx.shadowColor = "rgba(17, 28, 45, 0.12)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(ringCx, ringCy, 108, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Track ring
  ctx.strokeStyle = "#F1F5F9";
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(ringCx, ringCy, 80, 0, Math.PI * 2);
  ctx.stroke();

  // Active emerald arc
  const clamped = Math.max(0, Math.min(100, opts.progress));
  if (clamped > 0) {
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + (clamped / 100) * Math.PI * 2;
    const ringGrad = ctx.createLinearGradient(
      ringCx - 80,
      ringCy - 80,
      ringCx + 80,
      ringCy + 80
    );
    ringGrad.addColorStop(0, "#86EFAC");
    ringGrad.addColorStop(1, "#01A14B");
    ctx.strokeStyle = ringGrad;
    ctx.lineWidth = 18;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(ringCx, ringCy, 80, startAngle, endAngle);
    ctx.stroke();
  }

  ctx.fillStyle = "#18181B";
  ctx.font = "800 38px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`${clamped}%`, ringCx, ringCy + 2);

  // Sticker 3: Tilted Mint-Lime "$X raised" Pill
  drawStickerPill(ctx, {
    cx: photoX + 318,
    cy: cardY + 402,
    angleDeg: -3.5,
    text: `$${opts.raisedAmount.toLocaleString()} raised`,
    fill: "#BEF264",
    textColor: "#14532D",
    fontSize: 29,
    padX: 30,
    padY: 13,
  });

  // Sticker 4: Tilted Warm-Amber "Donate now!" Pill
  drawStickerPill(ctx, {
    cx: photoX + 388,
    cy: cardY + 474,
    angleDeg: 2.5,
    text: "Donate now!",
    fill: "#FDE047",
    textColor: "#18181B",
    fontSize: 27,
    padX: 28,
    padY: 12,
  });

  try {
    return canvas.toDataURL("image/png");
  } catch {
    return opts.imageUrl
      ? generateSocialCardDataUrl({ ...opts, imageUrl: undefined })
      : "";
  }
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

  const [campaignImg, logoImg] = await Promise.all([
    loadCorsImage(opts.imageUrl),
    loadCorsImage(HIILBOX_LOGO_URL),
  ]);

  const bg = ctx.createLinearGradient(0, 0, 1080, 1920);
  bg.addColorStop(0, "#022A15");
  bg.addColorStop(0.5, "#043F21");
  bg.addColorStop(1, "#011A0D");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1920);

  const glow = ctx.createRadialGradient(540, 300, 50, 540, 300, 620);
  glow.addColorStop(0, "rgba(18, 196, 139, 0.3)");
  glow.addColorStop(1, "rgba(18, 196, 139, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 980);

  drawLogoOrFallback(ctx, logoImg, 540, 118, 56, true, true);

  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.textAlign = "center";
  ctx.font = "700 24px system-ui, -apple-system, sans-serif";
  ctx.fillText("OFFICIAL CAMPAIGN STORY", 540, 182);

  const cardX = 76;
  const cardY = 235;
  const cardW = 928;
  const cardH = 1485;
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 44);
  ctx.fill();

  const mediaX = cardX + 36;
  const mediaY = cardY + 36;
  const mediaW = cardW - 72;
  const mediaH = 470;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(mediaX, mediaY, mediaW, mediaH, 30);
  ctx.clip();

  if (campaignImg && campaignImg.naturalWidth > 0) {
    const scale = Math.max(
      mediaW / campaignImg.naturalWidth,
      mediaH / campaignImg.naturalHeight
    );
    const dw = campaignImg.naturalWidth * scale;
    const dh = campaignImg.naturalHeight * scale;
    ctx.drawImage(
      campaignImg,
      mediaX + (mediaW - dw) / 2,
      mediaY + (mediaH - dh) / 2,
      dw,
      dh
    );
  } else {
    // HiilBox Logo Fallback inside Story Hero
    const heroGrad = ctx.createLinearGradient(
      mediaX,
      mediaY,
      mediaX + mediaW,
      mediaY + mediaH
    );
    heroGrad.addColorStop(0, "#ECFDF5");
    heroGrad.addColorStop(1, "#D1FAE5");
    ctx.fillStyle = heroGrad;
    ctx.fillRect(mediaX, mediaY, mediaW, mediaH);

    drawLogoOrFallback(
      ctx,
      logoImg,
      mediaX + mediaW / 2,
      mediaY + mediaH / 2,
      92,
      true,
      false
    );
  }
  ctx.restore();

  // Playful Heart Sticker on corner of hero
  drawHeartSticker(ctx, mediaX + mediaW - 74, mediaY + 66, 10);

  ctx.textAlign = "left";
  ctx.fillStyle = "#01A14B";
  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `Organized by ${opts.fundraiserName}`,
    cardX + 56,
    cardY + 575
  );

  ctx.fillStyle = "#111C2D";
  ctx.font = "800 46px system-ui, -apple-system, sans-serif";
  const titleLines = wrapCanvasText(ctx, opts.title, cardW - 112, 3);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, cardX + 56, cardY + 645 + idx * 58);
  });

  const barY = cardY + 855;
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

  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.86)";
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
/*  Live DOM Preview of the Shareable Sticker Graphic (with Logo Fallback)    */
/* -------------------------------------------------------------------------- */

function ShareableGraphicLiveCard({
  title,
  fundraiserName,
  raisedAmount,
  progress,
  imageUrl,
}: {
  title: string;
  fundraiserName: string;
  raisedAmount: number;
  progress: number;
  imageUrl?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const hasCampaignImage = Boolean(imageUrl && imageUrl.trim()) && !imgFailed;
  const clamped = Math.max(0, Math.min(100, progress));
  const ringSize = 68;
  const stroke = 6.5;
  const r = (ringSize - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-gray-200/90 dark:border-gray-700/80 bg-white dark:bg-[#161F30] shadow-sm select-none">
      <div className="grid grid-cols-12 min-h-[196px]">
        {/* Left Copy Column */}
        <div className="col-span-5 flex flex-col justify-between p-4 pr-2 z-10">
          <div>
            <img
              src={HIILBOX_LOGO_URL}
              alt="HiilBox"
              className="h-5 w-auto object-contain"
            />
            <p className="mt-2.5 line-clamp-3 text-[13px] sm:text-[14px] font-extrabold leading-snug text-[#111c2d] dark:text-white">
              {title}
            </p>
          </div>

          <div className="mt-4 pt-2">
            <p className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
              Organized by
            </p>
            <p className="truncate text-[11px] font-medium text-gray-600 dark:text-gray-300">
              {fundraiserName}
            </p>
          </div>
        </div>

        {/* Right Photo / Fallback Logo Column */}
        <div className="col-span-7 relative flex flex-col">
          <div className="relative h-[132px] w-full overflow-hidden bg-gradient-to-br from-emerald-50 via-emerald-100/70 to-teal-50 dark:from-emerald-950/60 dark:via-emerald-900/30 dark:to-gray-900">
            {hasCampaignImage ? (
              <>
                <img
                  src={imageUrl}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 h-full w-full scale-110 object-cover blur-md opacity-75"
                />
                <img
                  src={imageUrl}
                  alt={title}
                  onError={() => setImgFailed(true)}
                  className="relative h-full w-full object-cover"
                />
              </>
            ) : (
              <div className="flex h-full w-full items-center justify-center p-6">
                <img
                  src={HIILBOX_LOGO_URL}
                  alt="HiilBox"
                  className="max-h-10 w-auto object-contain drop-shadow-xs"
                />
              </div>
            )}
          </div>

          {/* Bottom white strip behind stickers */}
          <div className="flex-1 bg-white dark:bg-[#161F30]" />

          {/* Tilted Yellow Heart Sticker */}
          <div className="absolute -left-3.5 top-4 -rotate-12 rounded-xl bg-white p-1 shadow-md">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FDE047] text-gray-900">
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
              </svg>
            </div>
          </div>

          {/* Circular Progress Gauge Sticker */}
          <div className="absolute -left-3 bottom-2.5 flex h-[76px] w-[76px] items-center justify-center rounded-full bg-white dark:bg-[#1E293B] p-1 shadow-md">
            <svg
              width={ringSize}
              height={ringSize}
              viewBox={`0 0 ${ringSize} ${ringSize}`}
              className="-rotate-90"
            >
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={r}
                fill="transparent"
                stroke="currentColor"
                strokeWidth={stroke}
                className="text-gray-100 dark:text-gray-700"
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={r}
                fill="transparent"
                stroke="#16A34A"
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={offset}
              />
            </svg>
            <span className="absolute text-xs font-extrabold text-gray-900 dark:text-white">
              {clamped}%
            </span>
          </div>

          {/* Tilted Mint-Lime Raised Sticker */}
          <div className="absolute left-14 bottom-9 -rotate-3 rounded-full bg-white p-0.5 shadow-md">
            <div className="rounded-full bg-[#BEF264] px-2.5 py-0.5 text-[11px] font-extrabold text-[#14532D] whitespace-nowrap">
              ${raisedAmount.toLocaleString()} raised
            </div>
          </div>

          {/* Tilted Warm-Yellow Donate Now Sticker */}
          <div className="absolute right-2.5 bottom-2 rotate-2 rounded-full bg-white p-0.5 shadow-md">
            <div className="rounded-full bg-[#FDE047] px-2.5 py-0.5 text-[10.5px] font-extrabold text-gray-900 whitespace-nowrap">
              Donate now!
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Website Widget Builder (Large, Medium, Small Live Preview + Embed HTML)   */
/* -------------------------------------------------------------------------- */

type WidgetSize = "large" | "medium" | "small";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildEmbedWidgetHtml(opts: {
  size: WidgetSize;
  shareUrl: string;
  donateUrl: string;
  title: string;
  imageUrl?: string;
  raisedAmount: number;
  goalAmount: number;
  progress: number;
}): string {
  const safeTitle = escapeHtml(opts.title);
  const clamped = Math.max(0, Math.min(100, opts.progress));
  const hasImg = Boolean(opts.imageUrl && opts.imageUrl.trim());
  const heroSrc = hasImg ? escapeHtml(opts.imageUrl!.trim()) : HIILBOX_LOGO_URL;

  if (opts.size === "small") {
    return `<div class="hiilbox-embed" data-url="${opts.shareUrl}/widget/small" style="max-width:260px;font-family:system-ui,-apple-system,sans-serif;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;padding:16px;box-sizing:border-box;box-shadow:0 4px 14px rgba(0,0,0,0.05);text-align:center;"><a href="${opts.shareUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-bottom:12px;text-decoration:none;"><img src="${HIILBOX_LOGO_URL}" alt="HiilBox" style="height:24px;width:auto;object-fit:contain;" /></a><a href="${opts.donateUrl}" target="_blank" rel="noopener noreferrer" style="display:block;width:100%;background:#043F21;color:#A7F3D0;font-weight:800;font-size:14px;padding:11px 18px;border-radius:9999px;text-decoration:none;box-sizing:border-box;">Donate</a></div>`;
  }

  const mediaBlock =
    opts.size === "large"
      ? hasImg
        ? `<a href="${opts.shareUrl}" target="_blank" rel="noopener noreferrer" style="display:block;width:100%;height:170px;background:#ecfdf5;overflow:hidden;"><img src="${heroSrc}" alt="${safeTitle}" onerror="this.src='${HIILBOX_LOGO_URL}';this.style.objectFit='contain';this.style.padding='36px';" style="width:100%;height:100%;object-fit:cover;display:block;" /></a>`
        : `<a href="${opts.shareUrl}" target="_blank" rel="noopener noreferrer" style="display:flex;align-items:center;justify-content:center;width:100%;height:170px;background:linear-gradient(135deg,#ecfdf5,#d1fae5);text-decoration:none;"><img src="${HIILBOX_LOGO_URL}" alt="HiilBox" style="height:40px;width:auto;object-fit:contain;" /></a>`
      : "";

  return `<div class="hiilbox-embed" data-url="${opts.shareUrl}/widget/${opts.size}" style="max-width:300px;font-family:system-ui,-apple-system,sans-serif;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;box-sizing:border-box;box-shadow:0 4px 16px rgba(0,0,0,0.06);"><div style="padding:14px 16px;text-align:center;background:#ffffff;"><a href="${opts.shareUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;text-decoration:none;"><img src="${HIILBOX_LOGO_URL}" alt="HiilBox" style="height:24px;width:auto;object-fit:contain;" /></a></div>${mediaBlock}<div style="padding:16px 18px 18px;"><a href="${opts.shareUrl}" target="_blank" rel="noopener noreferrer" style="display:block;color:#111c2d;font-weight:800;font-size:15px;line-height:1.35;text-decoration:none;margin-bottom:12px;">${safeTitle}</a><div style="height:8px;width:100%;background:#f1f5f9;border-radius:9999px;overflow:hidden;margin-bottom:10px;"><div style="height:100%;width:${clamped}%;background:linear-gradient(90deg,#4ade80,#01A14B);border-radius:9999px;"></div></div><div style="font-size:12.5px;font-weight:800;color:#111c2d;margin-bottom:16px;">$${opts.raisedAmount.toLocaleString()} raised of $${opts.goalAmount.toLocaleString()} goal</div><a href="${opts.donateUrl}" target="_blank" rel="noopener noreferrer" style="display:block;width:100%;background:#043F21;color:#A7F3D0;font-weight:800;font-size:14px;text-align:center;padding:12px 18px;border-radius:9999px;text-decoration:none;box-sizing:border-box;">Donate</a></div></div>`;
}

function WebsiteWidgetPreviewCard({
  size,
  title,
  imageUrl,
  raisedAmount,
  goalAmount,
  progress,
}: {
  size: WidgetSize;
  title: string;
  imageUrl?: string;
  raisedAmount: number;
  goalAmount: number;
  progress: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const hasCampaignImage = Boolean(imageUrl && imageUrl.trim()) && !imgFailed;
  const clamped = Math.max(0, Math.min(100, progress));

  if (size === "small") {
    return (
      <div className="mx-auto w-full max-w-[250px] rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#161F30] p-4 text-center shadow-sm transition-all">
        <div className="flex justify-center pb-3">
          <img
            src={HIILBOX_LOGO_URL}
            alt="HiilBox"
            className="h-6 w-auto object-contain"
          />
        </div>
        <p className="mb-3 line-clamp-1 text-xs font-bold text-[#111c2d] dark:text-gray-200">
          {title}
        </p>
        <div className="w-full rounded-full bg-[#043F21] py-2.5 text-center text-sm font-extrabold text-[#A7F3D0]">
          Donate
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[290px] overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#161F30] shadow-sm transition-all">
      {/* Top Centered Brand Header */}
      <div className="flex items-center justify-center py-3.5 px-4 bg-white dark:bg-[#161F30]">
        <img
          src={HIILBOX_LOGO_URL}
          alt="HiilBox"
          className="h-6 w-auto object-contain"
        />
      </div>

      {/* Large Size Media Banner (Blurred backdrop + photo, or HiilBox Logo fallback) */}
      {size === "large" && (
        <div className="relative h-40 w-full overflow-hidden bg-gradient-to-br from-emerald-50 via-emerald-100/70 to-teal-50 dark:from-emerald-950/60 dark:to-gray-900">
          {hasCampaignImage ? (
            <>
              <img
                src={imageUrl}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full scale-110 object-cover blur-md opacity-80"
              />
              <img
                src={imageUrl}
                alt={title}
                onError={() => setImgFailed(true)}
                className="relative mx-auto h-full w-full object-contain"
              />
            </>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6">
              <img
                src={HIILBOX_LOGO_URL}
                alt="HiilBox"
                className="h-9 w-auto object-contain"
              />
            </div>
          )}
        </div>
      )}

      {/* Card Body */}
      <div className="p-4.5 px-5 pb-5 pt-4 text-left">
        <h4 className="line-clamp-2 text-[15px] font-extrabold leading-snug text-[#111c2d] dark:text-white">
          {title}
        </h4>

        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#52b946] to-[#01A14B]"
            style={{ width: `${clamped}%` }}
          />
        </div>

        <p className="mt-2.5 text-xs font-extrabold text-[#111c2d] dark:text-gray-200">
          ${raisedAmount.toLocaleString()} raised of $
          {goalAmount.toLocaleString()} goal
        </p>

        <div className="mt-4 w-full rounded-full bg-[#043F21] py-2.5 text-center text-sm font-extrabold text-[#A7F3D0]">
          Donate
        </div>
      </div>
    </div>
  );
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
type GraphicFormat = "card" | "story";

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

  const [widgetSize, setWidgetSize] = useState<WidgetSize>("large");
  const [graphicFormat, setGraphicFormat] = useState<GraphicFormat>("card");

  const [lang, setLang] = useState<MessageLang>("en");
  const [customMessages, setCustomMessages] = useState<{
    en: string;
    so: string;
  }>(() => ({
    en: `Please join me in supporting "${title}" on HiilBox. Every donation and share makes a real difference!`,
    so: `Fadlan igala qayb qaado taageerada ololahan "${title}" ee HiilBox. Deeq kasta iyo faafin kastaba wax weyn ayay taraysaa!`,
  }));

  const [cardDataUrl, setCardDataUrl] = useState<string>("");
  const [storyDataUrl, setStoryDataUrl] = useState<string>("");
  const [generatingGraphic, setGeneratingGraphic] = useState(false);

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

  const shareUrl =
  `${origin}${getCampaignUrl(campaignId, title)}`;
  const donateUrl = `${origin}/checkout?campaign=${campaignId}&title=${encodeURIComponent(title)}`;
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

  const ensureGraphicGenerated = useCallback(
    async (format: GraphicFormat): Promise<string> => {
      if (format === "card" && cardDataUrl) return cardDataUrl;
      if (format === "story" && storyDataUrl) return storyDataUrl;

      setGeneratingGraphic(true);
      try {
        if (format === "card") {
          const url = await generateSocialCardDataUrl({
            title,
            fundraiserName,
            raisedAmount,
            progress,
            imageUrl,
          });
          setCardDataUrl(url);
          return url;
        } else {
          const url = await generateStoryPosterDataUrl({
            title,
            fundraiserName,
            raisedAmount,
            goalAmount,
            progress,
            shareUrl,
            imageUrl,
          });
          setStoryDataUrl(url);
          return url;
        }
      } finally {
        setGeneratingGraphic(false);
      }
    },
    [
      cardDataUrl,
      storyDataUrl,
      title,
      fundraiserName,
      raisedAmount,
      goalAmount,
      progress,
      shareUrl,
      imageUrl,
    ]
  );

  const handleOpenGraphicsStudio = useCallback(
    async (format: GraphicFormat, autoDownload = false) => {
      setGraphicFormat(format);
      if (!autoDownload) {
        setView("poster");
      }
      const dataUrl = await ensureGraphicGenerated(format);
      if (autoDownload && dataUrl) {
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = `hiilbox-campaign-${campaignId}-${format}.png`;
        a.click();
      }
    },
    [ensureGraphicGenerated, campaignId]
  );

  useEffect(() => {
    if (view === "poster") {
      ensureGraphicGenerated(graphicFormat);
    }
  }, [view, graphicFormat, ensureGraphicGenerated]);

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
          <title>${escapeHtml(title)} - QR Flyer</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 48px 32px; text-align: center; color: #111c2d; }
            .card { max-width: 520px; margin: 0 auto; border: 2px solid #e5e7eb; border-radius: 28px; padding: 40px 32px; }
            .logo { height: 34px; width: auto; object-fit: contain; }
            h1 { font-size: 26px; line-height: 1.3; margin: 20px 0 8px; }
            .org { color: #5a6a85; font-size: 15px; margin-bottom: 28px; }
            .qr { display: inline-block; padding: 16px; border: 1px solid #e5e7eb; border-radius: 20px; background: #fff; }
            .cta { font-weight: 800; font-size: 20px; margin-top: 24px; color: #01A14B; }
            .url { color: #5a6a85; font-size: 13px; margin-top: 8px; word-break: break-all; }
          </style>
        </head>
        <body>
          <div class="card">
            <img src="${HIILBOX_LOGO_URL}" alt="HiilBox" class="logo" />
            <h1>${escapeHtml(title)}</h1>
            <div class="org">Organized by ${escapeHtml(fundraiserName)}</div>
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

  const widgetSnippet = useMemo(
    () =>
      buildEmbedWidgetHtml({
        size: widgetSize,
        shareUrl,
        donateUrl,
        title,
        imageUrl,
        raisedAmount,
        goalAmount,
        progress,
      }),
    [
      widgetSize,
      shareUrl,
      donateUrl,
      title,
      imageUrl,
      raisedAmount,
      goalAmount,
      progress,
    ]
  );

  const activeGraphicUrl =
    graphicFormat === "card" ? cardDataUrl : storyDataUrl;

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      className="relative z-[9999]"
    >
      {/* Frosted Backdrop */}
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-sm transition-opacity"
        aria-hidden="true"
      />

      <div className="fixed inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
        <DialogPanel className="relative flex max-h-[92dvh] w-full sm:max-w-[520px] flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px] border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-[#0F172A] text-[#111c2d] dark:text-white shadow-[0_28px_80px_rgba(0,0,0,0.4)] transition-all">
          {/* Top Navigation Bar */}
          <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800/80 px-6 py-4 shrink-0 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md">
            {view !== "main" ? (
              <button
                type="button"
                onClick={() => setView("main")}
                aria-label="Back to quick share"
                className="flex h-9 w-9 items-center justify-center rounded-full text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800 transition-colors"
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
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
            ) : (
              <div>
                <DialogTitle className="text-[21px] font-extrabold tracking-tight text-[#111c2d] dark:text-white">
                  Quick share
                </DialogTitle>
              </div>
            )}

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
                {/* 1. Unique Link Copy Bar */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 rounded-2xl border border-gray-200 dark:border-gray-700/80 bg-[#F8FAFC] dark:bg-gray-900/80 p-2 pl-4 focus-within:border-[#01A14B] transition-colors">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                        Your unique link
                      </p>
                      <p className="truncate text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        {shareUrl}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => copyText(shareUrl, setLinkCopied)}
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-extrabold transition-all ${
                        linkCopied
                          ? "bg-[#01A14B] text-white shadow-sm"
                          : "bg-white dark:bg-gray-800 text-[#111c2d] dark:text-white border border-gray-200 dark:border-gray-700 hover:border-[#01A14B] dark:hover:border-[#12C48B] shadow-sm"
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
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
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
                      className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-50 dark:bg-[#01A14B]/15 py-2.5 text-xs font-bold text-[#01A14B] dark:text-[#34D399] hover:bg-emerald-100/80 dark:hover:bg-[#01A14B]/25 transition-colors"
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
                      Share via your device apps
                    </button>
                  )}
                </div>

                {/* 2. Reach More Donors + Bilingual Tailored Message */}
                <div>
                  <h3 className="text-[18px] font-extrabold tracking-tight text-[#111c2d] dark:text-white">
                    Reach more donors by sharing
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#5a6a85] dark:text-gray-400">
                    We&apos;ve written tailored messages and auto-generated
                    posters based on this fundraiser for you to share.
                  </p>

                  {/* Bilingual Tailored Note */}
                  <div className="mt-3.5 rounded-2xl border border-gray-200/80 dark:border-gray-800 bg-[#F8FAFC] dark:bg-gray-900/60 p-3.5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="inline-flex rounded-full bg-gray-200/75 dark:bg-gray-800 p-0.5 text-xs font-bold">
                        <button
                          type="button"
                          onClick={() => setLang("en")}
                          className={`cursor-pointer rounded-full px-3 py-1 transition-all ${
                            lang === "en"
                              ? "bg-white dark:bg-gray-700 text-[#111c2d] dark:text-white shadow-sm"
                              : "text-gray-600 dark:text-gray-400"
                          }`}
                        >
                          English
                        </button>
                        <button
                          type="button"
                          onClick={() => setLang("so")}
                          className={`cursor-pointer rounded-full px-3 py-1 transition-all ${
                            lang === "so"
                              ? "bg-white dark:bg-gray-700 text-[#111c2d] dark:text-white shadow-sm"
                              : "text-gray-600 dark:text-gray-400"
                          }`}
                        >
                          Af-Soomaali
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => copyText(fullShareText, setMsgCopied)}
                        className="cursor-pointer text-xs font-extrabold text-[#01A14B] dark:text-[#34D399] hover:underline"
                      >
                        {msgCopied ? "Copied!" : "Copy message"}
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

                  {/* 3. Polished Two-Column Channel Tiles */}
                  <div className="mt-4 grid grid-cols-2 gap-2.5">
                    {/* Facebook */}
                    <button
                      type="button"
                      onClick={() =>
                        openPopupWindow(
                          `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(activeMessage)}`
                        )
                      }
                      className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-white shadow-sm group-hover:scale-105 transition-transform">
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

                    {/* WhatsApp */}
                    <button
                      type="button"
                      onClick={() =>
                        openPopupWindow(
                          `https://api.whatsapp.com/send?text=${encodeURIComponent(fullShareText)}`
                        )
                      }
                      className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white shadow-sm group-hover:scale-105 transition-transform">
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

                    {/* Telegram */}
                    <button
                      type="button"
                      onClick={() =>
                        openPopupWindow(
                          `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(activeMessage)}`
                        )
                      }
                      className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#229ED9] text-white shadow-sm group-hover:scale-105 transition-transform">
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

                    {/* Story Poster (NEW!) */}
                    <button
                      type="button"
                      onClick={() => handleOpenGraphicsStudio("story", false)}
                      className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white shadow-sm group-hover:scale-105 transition-transform">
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
                          <circle
                            cx="17.5"
                            cy="6.5"
                            r="1"
                            fill="currentColor"
                          />
                        </svg>
                      </span>
                      <span className="flex items-center gap-1.5 text-sm font-bold text-[#111c2d] dark:text-gray-100">
                        Story
                        <span className="rounded-full bg-[#BEF264] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#14532D]">
                          NEW!
                        </span>
                      </span>
                    </button>

                    {/* Email */}
                    <a
                      href={`mailto:?subject=${encodeURIComponent(`Support "${title}" on HiilBox`)}&body=${encodeURIComponent(fullShareText)}`}
                      className="group flex items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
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
                      className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0A66C2] text-white shadow-sm group-hover:scale-105 transition-transform">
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
                      className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black dark:bg-white text-white dark:text-black shadow-sm group-hover:scale-105 transition-transform">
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
                      className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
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
                      onClick={() => {
                        setWidgetCopied(false);
                        setView("widget");
                      }}
                      className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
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

                    {/* SMS / Text */}
                    <a
                      href={`sms:?&body=${encodeURIComponent(fullShareText)}`}
                      className="group flex items-center gap-3 rounded-2xl border border-gray-100 dark:border-gray-800/90 bg-gray-50/50 dark:bg-gray-900/40 hover:border-gray-200 dark:hover:border-gray-700 hover:bg-gray-100/70 dark:hover:bg-gray-800/70 p-2.5 text-left transition-all"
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

                {/* 4. Scannable QR Card */}
                <div className="flex items-center gap-4 rounded-2xl border border-gray-200/70 dark:border-gray-800 bg-[#F5F7F9] dark:bg-gray-900/80 p-4">
                  <div className="shrink-0 rounded-xl bg-white p-2 shadow-sm">
                    <QrCodeSvg value={shareUrl} size={96} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-extrabold text-[#111c2d] dark:text-white">
                      Prefer to share from your phone?
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-[#5a6a85] dark:text-gray-400">
                      Scan using your mobile camera to share via your favorite
                      apps.
                    </p>
                  </div>
                </div>

                {/* 5. Shareable Graphics Showcase + Live Sticker Card Preview */}
                <div className="rounded-2xl border border-amber-200/80 dark:border-gray-800 bg-[#FEF7E6] dark:bg-gray-900/90 p-4 space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FDE047] text-gray-900 shadow-sm">
                        <svg
                          className="h-4 w-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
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
                      <div>
                        <h4 className="text-sm font-extrabold text-gray-900 dark:text-white">
                          Shareable graphics
                        </h4>
                        <p className="mt-0.5 text-xs text-gray-700 dark:text-gray-400">
                          Auto-generated social cards &amp; story posters ready
                          to post.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Live Personalized Sticker Card Preview */}
                  <ShareableGraphicLiveCard
                    title={title}
                    fundraiserName={fundraiserName}
                    raisedAmount={raisedAmount}
                    progress={progress}
                    imageUrl={imageUrl}
                  />

                  <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleOpenGraphicsStudio("card", true)}
                      disabled={generatingGraphic}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-gray-300 dark:border-gray-700 bg-white dark:bg-[#01A14B] px-4 py-2 text-xs font-extrabold text-gray-900 dark:text-white shadow-sm hover:bg-gray-50 dark:hover:bg-[#018b41] transition-colors disabled:opacity-60"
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
                      {generatingGraphic ? "Preparing..." : "Download"}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenGraphicsStudio("card", false)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full px-3.5 py-2 text-xs font-bold text-gray-700 hover:bg-black/5 dark:text-gray-300 dark:hover:bg-white/5 transition-colors"
                    >
                      More sizes (Story &amp; Feed) →
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Sub-view 1: Website Widget (Large / Medium / Small Tabs) */}
            {view === "widget" && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-extrabold tracking-tight text-[#111c2d] dark:text-white">
                    Website widget
                  </h2>
                  <p className="mt-1.5 text-sm text-[#5a6a85] dark:text-gray-400">
                    Embed your fundraiser so others can donate directly on your
                    website.
                  </p>
                </div>

                {/* Paste HTML Section */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-extrabold text-[#111c2d] dark:text-white">
                      Paste this HTML into your website
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(widgetSnippet, setWidgetCopied)}
                      className={`cursor-pointer rounded-full border px-4 py-1.5 text-xs font-extrabold transition-all ${
                        widgetCopied
                          ? "border-[#01A14B] bg-[#01A14B] text-white"
                          : "border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-[#111c2d] dark:text-white hover:border-gray-900 dark:hover:border-gray-500"
                      }`}
                    >
                      {widgetCopied ? "Copied!" : "Copy code"}
                    </button>
                  </div>

                  <div className="max-h-24 overflow-y-auto rounded-2xl border border-gray-200 dark:border-gray-800 bg-[#F4F5F7] dark:bg-gray-900 p-4 text-xs leading-relaxed font-mono text-gray-700 dark:text-gray-300 break-all">
                    {widgetSnippet}
                  </div>
                </div>

                {/* Choose Your Widget Size Section */}
                <div className="space-y-3">
                  <h3 className="text-sm font-extrabold text-[#111c2d] dark:text-white">
                    Choose your widget size
                  </h3>

                  <div className="rounded-2xl bg-[#F8F9FA] dark:bg-gray-900/70 border border-gray-100 dark:border-gray-800/90 p-5 space-y-5">
                    {/* Large | Medium | Small Pill Tabs */}
                    <div className="flex items-center justify-center gap-1.5">
                      {(["large", "medium", "small"] as WidgetSize[]).map(
                        (sz) => {
                          const active = widgetSize === sz;
                          const label =
                            sz.charAt(0).toUpperCase() + sz.slice(1);
                          return (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => {
                                setWidgetSize(sz);
                                setWidgetCopied(false);
                              }}
                              className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold transition-all ${
                                active
                                  ? "bg-[#1F242D] text-white dark:bg-white dark:text-[#111c2d] shadow-sm"
                                  : "text-gray-700 hover:bg-gray-200/70 dark:text-gray-300 dark:hover:bg-gray-800"
                              }`}
                            >
                              {label}
                            </button>
                          );
                        }
                      )}
                    </div>

                    {/* Live Widget Card Preview */}
                    <WebsiteWidgetPreviewCard
                      size={widgetSize}
                      title={title}
                      imageUrl={imageUrl}
                      raisedAmount={raisedAmount}
                      goalAmount={goalAmount}
                      progress={progress}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Sub-view 2: Shareable Graphics Studio (Social Card + Story Poster) */}
            {view === "poster" && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-2xl font-extrabold tracking-tight text-[#111c2d] dark:text-white">
                    Shareable graphics
                  </h2>
                  <p className="mt-1 text-sm text-[#5a6a85] dark:text-gray-400">
                    Choose a format to download and post on social media.
                  </p>
                </div>

                {/* Format Switcher Pills */}
                <div className="flex items-center justify-center gap-2 rounded-2xl bg-[#F8F9FA] dark:bg-gray-900/70 p-2 border border-gray-100 dark:border-gray-800">
                  <button
                    type="button"
                    onClick={() => setGraphicFormat("card")}
                    className={`flex-1 cursor-pointer rounded-xl py-2 text-xs font-extrabold transition-all ${
                      graphicFormat === "card"
                        ? "bg-[#1F242D] text-white dark:bg-white dark:text-[#111c2d] shadow-sm"
                        : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                    }`}
                  >
                    Social Card (Feed / Link)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGraphicFormat("story")}
                    className={`flex-1 cursor-pointer rounded-xl py-2 text-xs font-extrabold transition-all ${
                      graphicFormat === "story"
                        ? "bg-[#1F242D] text-white dark:bg-white dark:text-[#111c2d] shadow-sm"
                        : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                    }`}
                  >
                    Story Poster (9:16)
                  </button>
                </div>

                {/* Preview Stage */}
                <div className="rounded-2xl border border-gray-200/80 dark:border-gray-800 bg-[#F4F5F7] dark:bg-gray-900/80 p-4">
                  {generatingGraphic ? (
                    <div className="flex min-h-[220px] items-center justify-center text-xs font-bold text-gray-500 dark:text-gray-400">
                      Rendering high-resolution graphic...
                    </div>
                  ) : activeGraphicUrl ? (
                    <img
                      src={activeGraphicUrl}
                      alt={`${title} shareable graphic`}
                      className={`mx-auto rounded-xl shadow-md object-contain ${
                        graphicFormat === "story"
                          ? "max-h-[340px] w-auto"
                          : "w-full h-auto"
                      }`}
                    />
                  ) : (
                    <ShareableGraphicLiveCard
                      title={title}
                      fundraiserName={fundraiserName}
                      raisedAmount={raisedAmount}
                      progress={progress}
                      imageUrl={imageUrl}
                    />
                  )}
                </div>

                {activeGraphicUrl && (
                  <a
                    href={activeGraphicUrl}
                    download={`hiilbox-campaign-${campaignId}-${graphicFormat}.png`}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-[#01A14B] hover:bg-[#018b41] py-3.5 text-sm font-extrabold text-white shadow-sm transition-colors"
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
                    Download{" "}
                    {graphicFormat === "card"
                      ? "Social Card PNG"
                      : "Story Poster PNG"}
                  </a>
                )}
              </div>
            )}
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}