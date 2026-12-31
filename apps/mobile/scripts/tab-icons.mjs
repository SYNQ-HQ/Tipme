// The bottom bar's icons on Android: its own drawings (src/ui/icon-drawn.ts), as pictures the phone tints itself.
// Run by hand when one of those changes: `node scripts/tab-icons.mjs`. The results are committed.
import { createRequire } from 'node:module';
import path from 'node:path';

const here = path.resolve(import.meta.dirname, '..');
const sharp = createRequire(path.resolve(here, '../api/package.json'))('sharp');
const { DRAWN } = await import('../src/ui/icon-drawn.ts');
const out = (name) => path.join(here, 'assets/tabs', name);

for (const name of ['home', 'tips', 'qr', 'page', 'person', 'shop'])
  for (const [file, drawn] of [
    [name, DRAWN[name]],
    [`${name}-line`, DRAWN[`${name}Line`]],
  ]) {
    const [how, d] = drawn;
    const ink =
      how === 'fill'
        ? 'fill="#fff" fill-rule="evenodd"'
        : 'fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path ${ink} d="${d}"/></svg>`;
    for (const times of [1, 2, 3, 4])
      await sharp(Buffer.from(svg), { density: 72 * times })
        .resize(24 * times, 24 * times)
        .png()
        .toFile(out(`${file}${times === 1 ? '' : `@${times}x`}.png`));
  }
