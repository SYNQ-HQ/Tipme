import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The bot check on sign-in codes (#568): the owner approved this wording on 22 Dec 2026, to be
// published before `sign_in_bot_check` is turned on in production. Changing it needs their yes.
const page = readFileSync(
  new URL('../src/app/legal/privacy/page.tsx', import.meta.url),
  'utf8',
);
const start = page.indexOf('<section aria-labelledby="bot-check">');
const section =
  start === -1 ? '' : page.slice(start, page.indexOf('</section>', start));

test('the privacy page says what the bot check on sign-in codes sends, in the approved words', () => {
  const words = section
    .replace(/\{' '\}/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/’/g, "'")
    .replace(/ \./g, '.')
    .trim();
  assert.equal(
    words,
    'Checking for bots when you ask for a sign-in code ' +
      'When you ask for a sign-in or sign-up code, we use Cloudflare Turnstile to check that the request comes from a person and not a bot. ' +
      'Cloudflare receives technical details from your browser, such as your IP address, browser type and the website you are on, and tells us whether the check passed. ' +
      'Cloudflare uses these details to detect bots and, for its own purposes, to improve that detection. ' +
      "We don't send Cloudflare your email address. " +
      'This runs only on the pages where you ask for a code. ' +
      "See Cloudflare's Turnstile privacy notice.",
  );
});

test("it links to Cloudflare's own notice", () => {
  assert.match(
    section,
    /href="https:\/\/www\.cloudflare\.com\/turnstile-privacy-policy\/"/,
  );
});
