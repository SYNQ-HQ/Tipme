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

// The extras (plan 2026-12-13-dashboard-qr-fidelity, follow-up): which link, print sizes, file names.
import {
  PAGE_LINK,
  PRINT_SIZES,
  printHref,
  qrFileName,
  qrTarget,
  qrTargets,
} from '../src/lib/poster-qr.ts';

test('qrTargets: the page link first, then each running campaign, then the stopped ones marked (stopped)', () => {
  const list = qrTargets([
    { id: '1', name: 'Window', slug: 'window', stoppedAt: null },
    { id: '2', name: 'Old', slug: 'old', stoppedAt: '2026-12-01T00:00:00Z' },
    { id: '3', name: 'Instagram', slug: 'ig', stoppedAt: null },
  ]);
  assert.deepEqual(list, [
    { id: PAGE_LINK, name: 'Your page link' },
    { id: 'window', name: 'Window' },
    { id: 'ig', name: 'Instagram' },
    // A stopped campaign's link still opens the page, so its printed codes keep working.
    { id: 'old', name: 'Old (stopped)' },
  ]);
  assert.deepEqual(qrTargets(null), [
    { id: PAGE_LINK, name: 'Your page link' },
  ]);
});

test('qrTarget: the page link, or the campaign’s real public link, as the campaign page builds it', () => {
  assert.deepEqual(qrTarget('https://usetipme.xyz', 'ada', PAGE_LINK), {
    link: 'https://usetipme.xyz/@ada',
    url: 'https://usetipme.xyz/@ada?src=qr',
    label: 'usetipme.xyz/@ada',
  });
  assert.deepEqual(qrTarget('https://usetipme.xyz', 'ada', 'window'), {
    link: 'https://usetipme.xyz/@ada/window',
    url: 'https://usetipme.xyz/@ada/window?src=qr',
    label: 'usetipme.xyz/@ada/window',
  });
});

test('print sizes: A6 first and the default, then the reference’s Table tent and Sticker', () => {
  assert.deepEqual(
    PRINT_SIZES.map((size) => size.id),
    ['a6', 'tent', 'sticker'],
  );
  assert.deepEqual(
    PRINT_SIZES.map((size) => size.name),
    ['A6', 'Table tent', 'Sticker'],
  );
});

test('printHref: A6 and the page link are today’s address; anything else is carried in it', () => {
  assert.equal(printHref('a6', PAGE_LINK), '/dashboard/qr/print');
  assert.equal(printHref('tent', PAGE_LINK), '/dashboard/qr/print?size=tent');
  assert.equal(
    printHref('sticker', 'window'),
    '/dashboard/qr/print?size=sticker&c=window',
  );
  assert.equal(printHref('a6', 'window'), '/dashboard/qr/print?c=window');
});

test('qrFileName: the handle, the campaign if any, then -qr', () => {
  assert.equal(qrFileName('ada', PAGE_LINK, 'svg'), 'tipme-ada-qr.svg');
  assert.equal(qrFileName('ada', 'window', 'svg'), 'tipme-ada-window-qr.svg');
});

// Review fixes: "page" is a valid campaign ending, so the page link needs a value no ending can have.
import { artFailure } from '../src/lib/poster-qr.ts';

test('a campaign whose ending is "page" is not the page link', () => {
  const list = qrTargets([
    { id: '1', name: 'Page', slug: 'page', stoppedAt: null },
  ]);
  assert.equal(new Set(list.map((t) => t.id)).size, 2);
  assert.notEqual(PAGE_LINK, 'page');
  assert.equal(
    qrTarget('https://usetipme.xyz', 'ada', 'page').link,
    'https://usetipme.xyz/@ada/page',
  );
  assert.equal(printHref('a6', 'page'), '/dashboard/qr/print?c=page');
  assert.equal(qrFileName('ada', 'page', 'svg'), 'tipme-ada-page-qr.svg');
  // No campaign ending can equal the page link's value.
  assert.doesNotMatch(PAGE_LINK, /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/);
});

test('artFailure: a campaign that is not found says so (a stopped one is still drawn); anything else keeps the API words', () => {
  assert.equal(
    artFailure(404, 'window', 'Not found').error,
    'We couldn’t find this campaign, so its code can’t be drawn. Choose another link.',
  );
  assert.equal(artFailure(404, 'window', 'x').code, 'QR_CAMPAIGN_NOT_FOUND');
  assert.deepEqual(artFailure(404, undefined, 'Nope'), {
    error: 'Nope',
    code: 'NOT_FOUND',
  });
  assert.deepEqual(
    artFailure(409, 'window', 'Add a photo', 'QR_ART_PHOTO_REQUIRED'),
    {
      error: 'Add a photo',
      code: 'QR_ART_PHOTO_REQUIRED',
    },
  );
});
