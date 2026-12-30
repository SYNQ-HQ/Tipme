// The app's icons and logo, made from the website's own art, so there is one source for both.
// Run by hand when that art changes: `node scripts/make-art.mjs`. The results are committed.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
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

// The bottom bar's icons: the same lines as everywhere else, as pictures the phone tints itself.
const icons = readFileSync(path.join(here, 'src/ui/icon.tsx'), 'utf8');
for (const name of ['home', 'tips', 'qr', 'withdraw', 'more']) {
  const d = new RegExp(`\\b${name}:\\s*'([^']+)'`).exec(icons)?.[1];
  if (!d) throw new Error(`no icon ${name}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="96" height="96"><path d="${d}" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  for (const [scale, suffix] of [
    [1, ''],
    [2, '@2x'],
    [3, '@3x'],
  ])
    await sharp(Buffer.from(svg), { density: 288 })
      .resize(25 * scale, 25 * scale)
      .png()
      .toFile(out(`tabs/${name}${suffix}.png`));
}
