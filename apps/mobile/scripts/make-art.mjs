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
// Android crops the outer third into its own shape.
await (
  await onSquare(1024, CLEAR, await mark(white, 430))
).toFile(out('icon-foreground.png'));
await (
  await onSquare(1024, CLEAR, await mark(white, 430))
).toFile(out('icon-mono.png'));
await (
  await onSquare(600, CLEAR, await mark(white, 380))
).toFile(out('splash.png'));

for (const part of ['ink', 'accent'])
  await sharp(brand(`tipme-wordmark-${part}.png`)).toFile(
    out(`brand/wordmark-${part}.png`),
  );
