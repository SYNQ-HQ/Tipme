// After `next build`: moves the Markdown copies from out/md to their places beside the pages, so
// /guides/checkouts has /guides/checkouts.md. It stops rather than write over a file.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'out');
const from = join(out, 'md');
const files = readdirSync(from, { recursive: true }).filter((f) =>
  /\.(md|txt)$/.test(f),
);
for (const file of files) {
  const to = join(out, file);
  if (existsSync(to)) throw new Error(`${file} is already in the build`);
  mkdirSync(dirname(to), { recursive: true });
  renameSync(join(from, file), to);
}
rmSync(from, { recursive: true });
console.log(`Placed ${files.length} Markdown files.`);
