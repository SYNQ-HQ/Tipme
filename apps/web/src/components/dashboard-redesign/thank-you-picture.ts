import { posterCardFont } from '@/lib/poster-share-card';
import { shareCardImage } from '@/lib/share-card-image';

const SIZE = 1080;

/**
 * The square picture a person shares: the heart, the count and their link. Nothing else is passed
 * in, so a supporter's name, a note or an amount can never reach it.
 */
async function draw(words: string, link: string): Promise<HTMLCanvasElement> {
  const font = await posterCardFont();
  const heart = new Image();
  heart.src = '/illustrations/tip-heart-squeeze.webp';
  await heart.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#cdb4ff';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const side = SIZE * 0.62;
  ctx.drawImage(heart, (SIZE - side) / 2, SIZE * 0.1, side, side);
  ctx.fillStyle = '#0b0b0b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  // One line each, drawn smaller when it is long.
  const line = (text: string, weight: number, size: number, y: number) => {
    ctx.font = `${weight} ${size}px ${font}`;
    const fit = Math.min(1, (SIZE * 0.88) / ctx.measureText(text).width);
    ctx.font = `${weight} ${size * fit}px ${font}`;
    ctx.fillText(text, SIZE / 2, y);
  };
  line(words, 800, 74, SIZE * 0.815);
  line(link, 600, 38, SIZE * 0.88);
  return canvas;
}

/** Makes the picture and shares it, or only saves it. Never throws: 'failed' says it couldn't. */
export async function sendThankYouPicture(input: {
  words: string;
  link: string;
  file: string;
  title: string;
  save: boolean;
}): Promise<'shared' | 'closed' | 'saved' | 'failed'> {
  try {
    const canvas = await draw(input.words, input.link);
    return await shareCardImage(canvas, input.file, input.title, input.save);
  } catch {
    return 'failed';
  }
}
