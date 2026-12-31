// The app's icons and logo, made from the website's own art, so there is one source for both.
// Run by hand when that art changes: `node scripts/make-art.mjs`. The results are committed.
import { createRequire } from 'node:module';
import path from 'node:path';

const here = path.resolve(import.meta.dirname, '..');
const root = path.resolve(here, '../..');
const require = createRequire(path.join(root, 'apps/api/package.json'));
const sharp = require('sharp');
const brand = (name) => path.join(root, 'apps/web/public/brand', name);
const out = (name) => path.join(here, 'assets', name);

/** The mark in one colour, from its mask. */
async function mark(color, width) {
  const mask = await sharp(brand('tipme-mark.png'))
    .resize({ width })
    .ensureAlpha()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = mask.info;
  const alpha = await sharp(mask.data).extractChannel('alpha').toBuffer();
  return sharp({
    create: { width: w, height: h, channels: 3, background: color },
  })
    .joinChannel(alpha)
    .png()
    .toBuffer();
}
const onSquare = async (size, background, art) =>
  sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: art, gravity: 'centre' }])
    .png();

const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const white = '#ffffff';
// The app icon: no see-through parts, Apple refuses those.
await (
  await onSquare(1024, '#7a32f9', await mark(white, 600))
)
  .flatten({ background: '#7a32f9' })
  .removeAlpha()
  .toFile(out('icon.png'));
// Android crops the outer third into its own shape. Of its 108 the mark is 53 across: Google asks for 48 to 66.
await (
  await onSquare(1024, CLEAR, await mark(white, 500))
).toFile(out('icon-foreground.png'));
await (
  await onSquare(1024, CLEAR, await mark(white, 500))
).toFile(out('icon-mono.png'));
// Beside a notification it is 24 wide, with one to spare at each side.
await (
  await onSquare(192, CLEAR, await mark(white, 176))
).toFile(out('icon-notice.png'));
// Android's launch screen: the heart, glad (src/ui/heart.tsx), four pixels to each it is wide.
const eye = await sharp(out('heart/eye.webp'))
  .resize(59, 70, { fit: 'contain', background: CLEAR })
  .toBuffer();
const mouth = (color, width, down) =>
  `<path d="M250 334Q320 384 393 334" transform="translate(0 ${down})" stroke="${color}" stroke-width="${width}" stroke-linecap="round" fill="none"/>`;
const heart = await sharp(out('heart/blank.webp'))
  .resize(640, 640)
  .composite([
    ...[249, 389].map((x) => ({
      input: eye,
      left: Math.round(x - 29.5),
      top: 237,
    })),
    {
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640">${mouth('#a26bff', 13, 8)}${mouth('#0d0713', 15, 0)}</svg>`,
      ),
    },
  ])
  .png()
  .toBuffer();
await sharp(heart).resize(528, 528).png().toFile(out('splash.png'));

for (const part of ['ink', 'accent'])
  await sharp(brand(`tipme-wordmark-${part}.png`)).toFile(
    out(`brand/wordmark-${part}.png`),
  );
