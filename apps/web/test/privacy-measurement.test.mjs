import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Measurement (ADR-0010 amendment): the owner approved this wording on 22 Dec 2026, to be published
// with the server part. Changing it needs their yes.
const read = (path) =>
  readFileSync(new URL(`../src/app/${path}`, import.meta.url), 'utf8');
const page = read('legal/privacy/page.tsx');

const plain = (source) =>
  source
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/’/g, "'")
    .trim();

function section(id) {
  const start = page.indexOf(`<section aria-labelledby="${id}">`);
  return start === -1
    ? ''
    : plain(page.slice(start, page.indexOf('</section>', start)));
}

test('the privacy page says what is kept when you tip, in the approved words', () => {
  assert.equal(
    section('when-you-tip'),
    'When you tip ' +
      "We keep whether a tip was paid by card or bank transfer, when our payment partner tells us. This is part of the payment record. We don't receive your full card number. " +
      "For 90 days we also keep three things beside the tip: whether the amount was already selected, tapped or typed; how you reached the page, such as a QR code or Instagram; and whether you used a phone or a computer. We use them to improve TipMe. The person you tip doesn't see them. We don't keep your IP address, browser details or a visit number with them. After 90 days only daily totals remain. " +
      "If your browser sends Global Privacy Control or Do Not Track, we don't keep these three things.",
  );
});

test('the privacy page says what is recorded when you share your page, in the approved words', () => {
  assert.equal(
    section('when-you-share'),
    'When you share your page ' +
      "When you share or copy your link, or download or print your QR code, we record that it happened and for which page. We don't record where you shared it or who you shared it with. These records are kept for 90 days, then only totals remain. Global Privacy Control or Do Not Track stops this too. " +
      'This section and the one above are provisional until D-07 and a legal check.',
  );
});

test('the summary of visit counts no longer calls them anonymous', () => {
  assert.ok(
    page.includes(
      "'Visit counts: what is counted, what is never stored, and how Global Privacy Control or Do Not Track stops it',",
    ),
  );
  assert.doesNotMatch(page, /Anonymous visit counts/);
});

test('both Visibility screens say staff pages are left out', () => {
  for (const file of [
    'ops/visibility/page.tsx',
    'ops/visibility/poster-visibility.tsx',
  ]) {
    const source = read(file).replace(/\s+/g, ' ');
    assert.ok(
      source.includes(
        'No names, numbers or ids that link visits together. Staff pages are left out.',
      ),
      file,
    );
    assert.doesNotMatch(source, /Anonymous: no/, file);
  }
});
