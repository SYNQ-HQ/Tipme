import { readFileSync } from 'node:fs';
import path from 'node:path';

const at = (file: string) =>
  readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const web = at('../web/src/app/dashboard/qr/use-qr.ts');
const phone = at('src/swaps/app/dashboard/qr/use-qr.ts');
const all = (text: string, find: RegExp) =>
  [...new Set([...text.matchAll(find)].map((found) => found[1] ?? ''))].sort();

/** Said by the website only where the phone does it another way: its download of a Pro design. */
const NOT_HERE = [
  'This page is on the Free plan now, so this design is only a preview.',
];

test('My QR on a phone asks and saves exactly what the website does', () => {
  const requests = /'(\/v1\/[^']+)'/g;
  expect(all(phone, requests)).toEqual(all(web, requests));
  const saved = /body: \{ (\w+):|\{ (qr\w+): \w+ \}/g;
  expect(all(phone, saved)).toEqual(all(web, saved));
  expect(all(phone, /=== '([A-Z_]{4,})'/g)).toEqual(
    all(web, /=== '([A-Z_]{4,})'/g),
  );
});

test('and says it in the same words', () => {
  const sentences = /['`]([^'`\n]* [^'`\n]*)['`]/g;
  const words = (text: string) =>
    all(text.slice(text.indexOf('export function useQr')), sentences).filter(
      (one) => /^[A-Z$].*[a-z]/.test(one) && !NOT_HERE.includes(one),
    );
  expect(words(phone).length).toBeGreaterThan(8);
  expect(words(web)).toEqual(expect.arrayContaining(words(phone)));
  expect(words(phone)).toEqual(
    expect.arrayContaining(
      words(web).filter((one) => /[.]$| saved$| on the card$/.test(one)),
    ),
  );
});
