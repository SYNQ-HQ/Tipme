import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  enterFullscreen,
  FULL_SCREEN_HINT,
  qrSentence,
  qrTape,
  showsProNote,
  styleLabel,
} from '../src/lib/poster-qr.ts';

// The poster My QR (plan 2026-12-13-dashboard-qr-fidelity): the words and small decisions of the
// reference's #/qr, as pure functions.

test('qrTape: the reference’s five facts, the handle and the last one in bold', () => {
  assert.deepEqual(qrTape('ada'), [
    { id: 'scan', text: 'Scan to tip', bold: false },
    { id: 'handle', text: '@ada', bold: true },
    { id: 'noapp', text: 'No app', bold: false },
    { id: 'noacct', text: 'No account', bold: false },
    { id: 'taps', text: 'Two taps', bold: true },
  ]);
});

test('qrSentence: where a scan lands, with the handle emphasised', () => {
  assert.deepEqual(qrSentence('ada'), {
    lead: 'Anyone who scans it lands on ',
    em: '@ada',
    tail: ', with no app.',
  });
});

test('styleLabel: a locked design says it is Pro', () => {
  assert.equal(styleLabel('Night', false), 'Night');
  assert.equal(styleLabel('Indigo', true), 'Indigo (Pro)');
});

test('showsProNote: only a Free page is told there are more styles on Pro', () => {
  assert.equal(showsProNote('free', true), true);
  assert.equal(showsProNote('pro', true), false);
  // Nothing to say while the list of designs has not loaded or has failed.
  assert.equal(showsProNote('free', false), false);
});

test('the full screen hint is the reference’s', () => {
  assert.equal(FULL_SCREEN_HINT, 'Tap anywhere to close');
});

test('enterFullscreen: true when the browser goes full screen', async () => {
  const el = { requestFullscreen: async () => undefined };
  assert.equal(await enterFullscreen(el), true);
});

test('enterFullscreen: false where there is no Fullscreen API (iPhone Safari)', async () => {
  assert.equal(await enterFullscreen({}), false);
});

test('enterFullscreen: false when the call throws or the promise rejects', async () => {
  assert.equal(
    await enterFullscreen({
      requestFullscreen: () => {
        throw new TypeError('no');
      },
    }),
    false,
  );
  assert.equal(
    await enterFullscreen({
      requestFullscreen: () => Promise.reject(new Error('denied')),
    }),
    false,
  );
});
