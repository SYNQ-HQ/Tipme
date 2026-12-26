import { posterCardFont } from '@/lib/poster-share-card';
import { squareCardLines } from '@/lib/redesign-qr';
import { shareCardImage } from '@/lib/share-card-image';

// The saved and shared QR picture: the square card as the screen shows it, large enough to print.
const SIDE = 1600;

async function draw(input: QrPicture): Promise<HTMLCanvasElement> {
  const font = await posterCardFont();
  const code = new Image();
  code.src = input.code;
  await code.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = input.card.card;
  ctx.fillRect(0, 0, SIDE, SIDE);
  const at = squareCardLines(SIDE, input.lettered);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(
    at.code.x,
    at.code.y,
    at.code.side,
    at.code.side,
    at.code.side * 0.07,
  );
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(at.code.x, at.code.y, at.code.side, at.code.side);
  ctx.drawImage(code, at.code.x, at.code.y, at.code.side, at.code.side);
  ctx.restore();
  if (at.scan === null || at.name === null) return canvas;
  ctx.fillStyle = input.card.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // One line each, drawn smaller when it is long.
  const line = (text: string, size: number, y: number) => {
    ctx.font = `700 ${size}px ${font}`;
    const fit = Math.min(1, (SIDE * 0.92) / ctx.measureText(text).width);
    ctx.font = `700 ${size * fit}px ${font}`;
    ctx.fillText(text, SIDE / 2, y);
  };
  line('Scan to tip', SIDE * 0.07, at.scan);
  line(`@${input.handle}`, SIDE * 0.06, at.name);
  return canvas;
}

export interface QrPicture {
  /** The code's picture: an address of ours, or the vector as one. */
  code: string;
  card: { card: string; text: string };
  handle: string;
  lettered: boolean;
}

/** Makes the picture and shares it with its link, or only saves it. Never throws. */
export async function sendQrPicture(
  picture: QrPicture,
  to: { file: string; title: string; url: string; save: boolean },
): Promise<'shared' | 'closed' | 'saved' | 'failed'> {
  try {
    return await shareCardImage(
      await draw(picture),
      to.file,
      to.title,
      to.save,
      to.url,
    );
  } catch {
    return 'failed';
  }
}

export const svgAddress = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
