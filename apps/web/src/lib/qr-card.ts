'use client';
import { qrMatrix, renderQrPixels, type QrStyle } from './qr-render.ts';

/** Draws the square share card: frame, "Scan to tip", the code on its light square, name, link. */
export function drawQrCard(
  canvas: HTMLCanvasElement,
  input: {
    url: string;
    label: string;
    name: string;
    style: QrStyle;
    size: number;
    /** The lettering's family (`interfaceFont()`), with Arial behind it; Arial alone when absent. */
    fontFamily?: string;
    /** False leaves out "Scan to tip", the name and the link (the poster's switch); default true. */
    lettered?: boolean;
  },
): void {
  const { size, style } = input;
  const family = input.fontFamily
    ? `${input.fontFamily}, Arial, sans-serif`
    : 'Arial, sans-serif';
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = style.frame.color;
  ctx.fillRect(0, 0, size, size);
  if (style.frame.color.toLowerCase() === '#ffffff') {
    ctx.strokeStyle = '#e5e5e5';
    ctx.lineWidth = size * 0.006;
    ctx.strokeRect(0, 0, size, size);
  }
  const matrix = qrMatrix(input.url);
  const scale = Math.max(2, Math.floor((size * 0.56) / (matrix.size + 8)));
  const pixels = renderQrPixels(matrix, style, { scale });
  const image = new ImageData(
    new Uint8ClampedArray(pixels.data),
    pixels.width,
    pixels.width,
  );
  const x = Math.round((size - pixels.width) / 2);
  // Without the lettering the code sits in the middle of the card.
  const y =
    input.lettered === false
      ? Math.round((size - pixels.width) / 2)
      : Math.round(size * 0.18);
  const pad = Math.round(size * 0.02);
  ctx.fillStyle = style.light;
  ctx.beginPath();
  ctx.roundRect(
    x - pad,
    y - pad,
    pixels.width + pad * 2,
    pixels.width + pad * 2,
    size * 0.03,
  );
  ctx.fill();
  ctx.putImageData(image, x, y);
  if (input.lettered === false) return;
  ctx.fillStyle = style.frameText;
  ctx.textAlign = 'center';
  ctx.font = `600 ${Math.round(size * 0.045)}px ${family}`;
  ctx.fillText('Scan to tip', size / 2, size * 0.12);
  ctx.font = `700 ${Math.round(size * 0.06)}px ${family}`;
  ctx.fillText(input.name, size / 2, y + pixels.width + size * 0.11);
  ctx.font = `400 ${Math.round(size * 0.038)}px ${family}`;
  ctx.fillText(input.label, size / 2, y + pixels.width + size * 0.17);
}

/**
 * The poster's paper card as a picture (Share image, the Print card sheet): the reference's .qrcardx
 * at 320 CSS pixels wide, scaled to `width`, without the grain or the clip (those are the screen's
 * props). The code is the same vector the card shows, so the picture reads the same link.
 */
export async function drawPaperCard(
  canvas: HTMLCanvasElement,
  input: {
    /** paperCodeSvg() for the code, or a picture's address (a Pro design). */
    code: { svg: string } | { src: string };
    card: { card: string; text: string };
    handle: string;
    label: string;
    lettered: boolean;
    width: number;
    fontFamily?: string;
  },
): Promise<void> {
  const k = input.width / 320;
  const family = input.fontFamily
    ? `${input.fontFamily}, Arial, sans-serif`
    : 'Arial, sans-serif';
  const pad = 22 * k;
  const box = 320 * k - pad * 2;
  const gap = 12 * k;
  const scanH = 18 * k;
  const nameH = 29 * k;
  const linkH = 18 * k;
  const height = input.lettered
    ? pad + scanH + gap + box + gap + nameH + gap + linkH + 20 * k
    : pad + box + 20 * k;
  canvas.width = Math.round(input.width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const image = new Image();
  image.decoding = 'async';
  image.src =
    'svg' in input.code
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(input.code.svg)}`
      : input.code.src;
  await image.decode();
  ctx.fillStyle = input.card.card;
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 4 * k);
  ctx.fill();
  const top = input.lettered ? pad + scanH + gap : pad;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(pad, top, box, box, 20 * k);
  ctx.fill();
  const inner = 10 * k;
  ctx.drawImage(
    image,
    pad + inner,
    top + inner,
    box - inner * 2,
    box - inner * 2,
  );
  if (!input.lettered) return;
  const centre = canvas.width / 2;
  ctx.fillStyle = input.card.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.globalAlpha = 0.7;
  ctx.font = `800 ${13 * k}px ${family}`;
  ctx.letterSpacing = `${0.08 * 13 * k}px`;
  ctx.fillText('SCAN TO TIP', centre, pad + scanH / 2);
  ctx.letterSpacing = '0px';
  ctx.globalAlpha = 1;
  ctx.font = `700 ${21 * k}px ${family}`;
  ctx.fillText(`@${input.handle}`, centre, top + box + gap + nameH / 2);
  ctx.globalAlpha = 0.6;
  ctx.font = `600 ${13 * k}px ${family}`;
  ctx.fillText(input.label, centre, top + box + gap + nameH + gap + linkH / 2);
  ctx.globalAlpha = 1;
}
