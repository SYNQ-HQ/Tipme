import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, test } from 'node:test';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { checkDesign, resolveStudio } from '@tipme/contracts';
import {
  COVER_WORDS,
  FRAMING_NUDGE,
  coverHasPhoto,
  coverPublishItem,
  coverStatusLine,
  keepLiveShown,
  liveChangedAfter,
  styleSummary,
} from '../src/app/dashboard/studio/style-tab-model.ts';
import {
  STUDIO_COVER_WAITING,
  STUDIO_COVER_REMOVAL_WAITING,
  barHolds,
  hasChangesToDiscard,
  studioCoverNote,
  studioCoverWaiting,
} from '../src/app/dashboard/studio/studio-editor-model.ts';
import {
  coverFacts,
  coverWrites,
  keepLiveCover,
  oneAtATime,
  removeDraftCover,
  uploadStudioCover,
} from '../src/app/dashboard/studio/studio-cover.ts';
import { COVER_LIMITS } from '../src/lib/cover-upload.ts';
import { photoErrors, pickerFailure } from '../src/lib/photo-errors.ts';

// The cover photo in Page Studio (spec 2026-12-07-studio-cover-upload §4.3–4.4, plan Task 3): the
// Style tab's picker, its words, and what the editor takes from each cover answer.

const REPLACE = {
  action: 'replace',
  version: 3,
  phoneFramed: true,
  createdAt: '2026-12-07T10:00:00.123Z',
  widths: [640, 1080, 1600],
  tallWidths: [480, 720, 960],
};
const REMOVE = {
  action: 'remove',
  createdAt: '2026-12-07T10:00:00.123Z',
};

const doc = (extra = {}) =>
  resolveStudio(
    {
      v: 2,
      style: 'stage',
      accent: null,
      mode: 'light',
      cover: 'yours',
      blocks: [],
      ...extra,
    },
    '2026-12-07',
  );
const ctx = (extra = {}) => ({
  images: {},
  videos: {},
  profile: { name: 'Kemi Adeyinka', bio: true, links: 3 },
  plan: 'pro',
  coverKind: 'design',
  hasAvatar: true,
  ...extra,
});
const studio = (extra = {}) => ({
  draft: doc(),
  published: null,
  rev: 4,
  publishedAt: null,
  check: checkDesign(doc(), ctx()),
  context: ctx(),
  images: [],
  access: 'edit',
  plan: 'pro',
  photoAccent: null,
  coverFraming: null,
  draftCover: null,
  liveCoverChangedAt: null,
  ...extra,
});

// ---------------------------------------------------------------------------------------------
// The words

test('the status line for each state: none without a draft, then the draft photo or the removal', () => {
  assert.equal(coverStatusLine(null, true, false), null);
  assert.equal(coverStatusLine(null, false, false), null);
  assert.equal(
    coverStatusLine(REPLACE, true, false),
    'New cover · goes live when you publish.',
  );
  assert.equal(
    coverStatusLine(REPLACE, false, false),
    'New cover · goes live when you publish.',
  );
  assert.equal(
    coverStatusLine(REMOVE, true, false),
    'Your cover photo will be removed when you publish.',
  );
});

test('the live cover changed after the draft was chosen: the line says so after the status', () => {
  const changed =
    'Your live cover changed after you chose this one. Publishing uses the one here.';
  assert.equal(COVER_WORDS.liveChanged, changed);
  assert.equal(
    coverStatusLine(REPLACE, true, true),
    `New cover · goes live when you publish. ${changed}`,
  );
  // A removal chosen, then the live photo removed elsewhere (staff): nothing left to remove.
  assert.equal(coverStatusLine(REMOVE, false, true), changed);
  assert.equal(
    coverStatusLine(REMOVE, true, true),
    `Your cover photo will be removed when you publish. ${changed}`,
  );
});

test('liveChangedAfter compares the live time with the draft’s, both ISO from the server', () => {
  assert.equal(liveChangedAfter(null, '2026-12-07T11:00:00.000Z'), false);
  assert.equal(liveChangedAfter(REPLACE, null), false);
  assert.equal(liveChangedAfter(REPLACE, '2026-12-07T10:00:00.122Z'), false);
  assert.equal(liveChangedAfter(REPLACE, REPLACE.createdAt), false);
  assert.equal(liveChangedAfter(REPLACE, '2026-12-07T10:00:00.124Z'), true);
  assert.equal(liveChangedAfter(REMOVE, '2026-12-07T10:00:01.000Z'), true);
});

test('the picker has a photo for a draft photo, or the live photo without a draft', () => {
  assert.equal(coverHasPhoto(null, true), true);
  assert.equal(coverHasPhoto(null, false), false);
  assert.equal(coverHasPhoto(REPLACE, false), true);
  assert.equal(coverHasPhoto(REPLACE, true), true);
  assert.equal(coverHasPhoto(REMOVE, true), false);
});

test('"Keep my live cover" shows with a draft only while there is a live photo to keep', () => {
  assert.equal(keepLiveShown(null, true), false);
  assert.equal(keepLiveShown(null, false), false);
  assert.equal(keepLiveShown(REPLACE, true), true);
  assert.equal(keepLiveShown(REPLACE, false), false);
  assert.equal(keepLiveShown(REMOVE, true), true);
  // Nothing live left to keep (a staff removal after the draft): Discard clears the draft.
  assert.equal(keepLiveShown(REMOVE, false), false);
  assert.equal(COVER_WORDS.keepLive, 'Keep my live cover');
  assert.equal(COVER_WORDS.remove, 'Remove photo');
});

test('the publish summary names the cover change', () => {
  assert.equal(coverPublishItem(null), null);
  assert.equal(coverPublishItem(REPLACE), 'New cover photo');
  assert.equal(coverPublishItem(REMOVE), 'Cover photo removed');
  const page = doc({ style: 'clear', cover: 'yours' });
  const base = styleSummary(page, 0);
  assert.match(base, /^Clear · .+ · Light · Your cover · 0 blocks$/);
  assert.equal(styleSummary(page, 0, null), base);
  assert.equal(styleSummary(page, 0, REPLACE), `${base} · New cover photo`);
  assert.equal(styleSummary(page, 0, REMOVE), `${base} · Cover photo removed`);
});

test('a draft cover alone is a change to discard (and to publish)', () => {
  const classic = resolveStudio(
    {
      v: 2,
      style: 'classic',
      accent: null,
      mode: 'light',
      cover: 'yours',
      blocks: [],
    },
    '2026-12-07',
  );
  assert.equal(hasChangesToDiscard(classic, false), false);
  assert.equal(hasChangesToDiscard(classic, false, null), false);
  assert.equal(hasChangesToDiscard(classic, false, REPLACE), true);
  assert.equal(hasChangesToDiscard(classic, 'same', REMOVE), true);
  assert.equal(hasChangesToDiscard(classic, 'same', null), false);
});

test('Settings shows the note for what Page Studio holds: a new cover, a removal, or nothing', () => {
  assert.equal(
    STUDIO_COVER_WAITING,
    'You have a new cover waiting in Page Studio. It goes live when you publish there.',
  );
  assert.equal(
    STUDIO_COVER_REMOVAL_WAITING,
    'Your cover photo will be removed when you publish in Page Studio.',
  );
  assert.equal(studioCoverWaiting(null), null);
  assert.equal(studioCoverWaiting({ status: 404 }), null);
  assert.equal(studioCoverWaiting({ status: 200, access: 'edit' }), null);
  assert.equal(
    studioCoverWaiting({ status: 200, access: 'edit', coverNote: null }),
    null,
  );
  assert.equal(
    studioCoverWaiting({ status: 200, access: 'edit', coverNote: 'new' }),
    STUDIO_COVER_WAITING,
  );
  assert.equal(
    studioCoverWaiting({ status: 200, access: 'edit', coverNote: 'removal' }),
    STUDIO_COVER_REMOVAL_WAITING,
  );
});

test('the limits line is Settings’ own, word for word', () => {
  assert.equal(
    COVER_LIMITS,
    'JPEG, PNG or WebP, up to 5 MB. Wide photos work best. TipMe removes hidden details such as where it was taken.',
  );
  const settings = readFileSync(
    new URL('../src/components/account/cover-settings.tsx', import.meta.url),
    'utf8',
  );
  assert.match(settings, /limits=\{COVER_LIMITS\}/);
});

// ---------------------------------------------------------------------------------------------
// The answers

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Answers each call in turn; records the method, the path and query, and the content type. */
function answers(...replies) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const at = new URL(url);
    calls.push({
      method: init.method,
      path: at.pathname,
      query: at.search,
      type: init.headers['content-type'],
      bytes: init.body instanceof Blob ? init.body.size : null,
    });
    const [status, body] = replies[Math.min(calls.length, replies.length) - 1];
    return new Response(JSON.stringify(body), { status });
  };
  return calls;
}
const picture = () => new Blob([new Uint8Array(2000)], { type: 'image/jpeg' });
const framing = () => ({
  original: new Blob([new Uint8Array(3000)], { type: 'image/jpeg' }),
  frames: {
    wide: { x: 0, y: 0.3214, w: 1, h: 0.3571 },
    tall: { x: 0.2, y: 0, w: 0.6, h: 1 },
  },
});
const FRAMES = '?frames=1&wide=0,0.3214,1,0.3571&tall=0.2,0,0.6,1';

test('a framed cover goes to Studio’s own route with both frames, once', async () => {
  const after = studio({
    draftCover: REPLACE,
    coverFraming: 'framed',
    context: ctx({ coverKind: 'photo' }),
  });
  const calls = answers([200, { data: after, meta: { framed: true } }]);
  const sent = await uploadStudioCover(picture(), framing());
  assert.equal(sent.ok, true);
  assert.deepEqual(
    calls.map((c) => [c.method, c.path, c.query, c.type, c.bytes]),
    [['PUT', '/v1/me/studio/cover', FRAMES, 'image/jpeg', 3000]],
  );
  assert.deepEqual(sent.studio, after);
});

test('the overlap guard, as Settings: an answer that isn’t framed sends the band again', async () => {
  const calls = answers(
    [200, { data: studio({ draftCover: REPLACE }), meta: { framed: false } }],
    [200, { data: studio({ draftCover: REPLACE }), meta: { framed: false } }],
  );
  const sent = await uploadStudioCover(picture(), framing());
  assert.equal(sent.ok, true);
  assert.deepEqual(
    calls.map((c) => [c.method, c.path, c.query, c.bytes]),
    [
      ['PUT', '/v1/me/studio/cover', FRAMES, 3000],
      ['PUT', '/v1/me/studio/cover', '', 2000],
    ],
  );
  // No `meta` at all counts as not framed too.
  const again = answers([200, { data: studio() }], [200, { data: studio() }]);
  await uploadStudioCover(picture(), framing());
  assert.equal(again.length, 2);
});

test('without frames, the band alone is sent', async () => {
  const calls = answers([
    200,
    { data: studio({ draftCover: REPLACE }), meta: { framed: false } },
  ]);
  assert.equal((await uploadStudioCover(picture())).ok, true);
  assert.deepEqual(
    calls.map((c) => [c.method, c.path, c.query]),
    [['PUT', '/v1/me/studio/cover', '']],
  );
});

test('a refused upload says why in Settings’ words; anything else offers "Try again"', async () => {
  answers([413, { error: { code: 'PAYLOAD_TOO_LARGE' } }]);
  assert.deepEqual(await uploadStudioCover(picture()), {
    ok: false,
    outcome: { ok: false, message: photoErrors.PAYLOAD_TOO_LARGE },
  });
  answers([400, { error: { code: 'INVALID_IMAGE' } }]);
  assert.deepEqual((await uploadStudioCover(picture())).outcome, {
    ok: false,
    message: photoErrors.INVALID_IMAGE,
  });
  answers([500, { error: { code: 'INTERNAL_ERROR' } }]);
  assert.deepEqual((await uploadStudioCover(picture())).outcome, {
    ok: false,
    message: 'We couldn’t save that. Please try again.',
    retry: true,
  });
});

test('a picture still over 5 MB after shrinking is refused before anything is sent', async () => {
  const calls = answers([200, { data: studio() }]);
  const big = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], {
    type: 'image/jpeg',
  });
  assert.deepEqual(await uploadStudioCover(big), {
    ok: false,
    outcome: { ok: false, message: photoErrors.PAYLOAD_TOO_LARGE },
  });
  assert.equal(calls.length, 0);
});

test('Remove photo and Keep my live cover call their routes and answer the studio', async () => {
  const removed = studio({ draftCover: REMOVE });
  let calls = answers([200, { data: removed }]);
  assert.deepEqual(await removeDraftCover(), removed);
  assert.deepEqual(
    calls.map((c) => [c.method, c.path]),
    [['POST', '/v1/me/studio/cover/remove']],
  );
  calls = answers([200, { data: studio() }]);
  assert.deepEqual(await keepLiveCover(), studio());
  assert.deepEqual(
    calls.map((c) => [c.method, c.path]),
    [['DELETE', '/v1/me/studio/cover']],
  );
  answers([500, { error: { code: 'INTERNAL_ERROR' } }]);
  assert.equal(await removeDraftCover(), null);
  assert.equal(await keepLiveCover(), null);
});

test('coverKind follows the upload answer: the Check notice goes as soon as it returns', async () => {
  const before = studio();
  const page = doc({ style: 'stage' });
  assert.ok(
    checkDesign(page, coverFacts(before).context).notices.some(
      (n) => n.rule === 'cover-photo',
    ),
    'Stage without a photo has the notice',
  );
  const after = studio({
    draftCover: REPLACE,
    coverFraming: 'framed',
    liveCoverChangedAt: '2026-12-01T00:00:00.000Z',
    context: ctx({ coverKind: 'photo' }),
    check: checkDesign(page, ctx({ coverKind: 'photo' })),
  });
  answers([200, { data: after, meta: { framed: true } }]);
  const sent = await uploadStudioCover(picture(), framing());
  const facts = coverFacts(sent.studio);
  assert.equal(facts.context.coverKind, 'photo');
  assert.equal(facts.coverFraming, 'framed');
  assert.deepEqual(facts.draftCover, REPLACE);
  assert.equal(facts.liveCoverChangedAt, '2026-12-01T00:00:00.000Z');
  assert.deepEqual(facts.server, {
    doc: JSON.stringify(page),
    check: after.check,
  });
  assert.equal(
    checkDesign(page, facts.context).notices.some(
      (n) => n.rule === 'cover-photo',
    ),
    false,
  );
  // Never the revision or the published version: a cover write moves neither, and taking a newer
  // revision from it would hide another tab's save.
  assert.equal('rev' in facts, false);
  assert.equal('published' in facts, false);
});

// ---------------------------------------------------------------------------------------------
// The Style tab, as the server renders it

const studioDir = new URL('../src/app/dashboard/studio/', import.meta.url);
const src = new URL('../src/', import.meta.url);
const cache = new URL('../node_modules/.cache/', import.meta.url);
mkdirSync(cache, { recursive: true });
const dir = mkdtempSync(fileURLToPath(new URL('studio-cover-test-', cache)));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const out = pathToFileURL(`${dir}/`);

const stubs = {
  'stub-link.mjs': `import { createElement } from 'react';
export default ({ href, ...p }) => createElement('a', { href, ...p });`,
  'stub-ui.mjs': `import { createElement, forwardRef } from 'react';
export const Button = forwardRef(({ variant, ...p }, ref) => createElement('button', { type: 'button', ...p, ref, 'data-variant': variant }));
export const Lamp = () => null;`,
  'stub-parts.mjs': `export const AccentSwatches = () => null;
export const StyleCards = () => null;
export const StarterCard = () => null;
export const useDoublePressGuard = () => ({ onClickCapture() {}, arm() {} });`,
};
for (const [name, body] of Object.entries(stubs))
  writeFileSync(new URL(name, out), body);

const point = {
  'next/link': './stub-link.mjs',
  '@tipme/ui': './stub-ui.mjs',
  './accent-swatches': './stub-parts.mjs',
  './style-cards': './stub-parts.mjs',
  './starter-card': './stub-parts.mjs',
  './segmented': './segmented.mjs',
  './cover-picker': './cover-picker.mjs',
  './style-tab-model': new URL('style-tab-model.ts', studioDir).href,
  './studio-cover': new URL('studio-cover.ts', studioDir).href,
  '@/components/image-picker/image-picker': './image-picker.mjs',
  '@/lib/image-crop': new URL('lib/image-crop.ts', src).href,
  '@/lib/photo-errors': new URL('lib/photo-errors.ts', src).href,
  '@/lib/cover-upload': new URL('lib/cover-upload.ts', src).href,
  '@/lib/use-private-photo': new URL('lib/use-private-photo.ts', src).href,
};
function build(name, from) {
  let js = ts.transpileModule(readFileSync(new URL(from, src), 'utf8'), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  for (const [spec, to] of Object.entries(point))
    js = js
      .replaceAll(`'${spec}'`, `'${to}'`)
      .replaceAll(`"${spec}"`, `"${to}"`);
  writeFileSync(new URL(name, out), js);
}
build('segmented.mjs', 'app/dashboard/studio/segmented.tsx');
build('image-picker.mjs', 'components/image-picker/image-picker.tsx');
build('cover-picker.mjs', 'app/dashboard/studio/cover-picker.tsx');
build('style-tab.mjs', 'app/dashboard/studio/style-tab.tsx');
const { StyleTab } = await import(new URL('style-tab.mjs', out).href);

const cover = (extra = {}) => ({
  draftCover: null,
  liveHasPhoto: true,
  liveKey: 'covers/abc/1',
  liveCoverChangedAt: null,
  async upload() {
    return { ok: true };
  },
  async remove() {
    return true;
  },
  async keepLive() {
    return true;
  },
  ...extra,
});
function render({
  page = doc(),
  framing = null,
  coverProps = cover(),
  check,
  extra = {},
} = {}) {
  return renderToStaticMarkup(
    createElement(StyleTab, {
      draft: page,
      plan: 'pro',
      name: 'Kemi Adeyinka',
      hasAvatar: true,
      photoAccent: null,
      check: check ?? checkDesign(page, ctx()),
      onChange() {},
      onBlocks() {},
      readOnly: false,
      cardsId: 'cards',
      coverChoice: page.cover,
      onCoverChoice() {},
      coverFraming: framing,
      cover: coverProps,
      ...extra,
    }),
  );
}
/** The Cover section's markup, from its heading to the Block order button. */
function coverSection(html) {
  const start = html.indexOf('>Cover</h2>');
  assert.ok(start > 0, 'the Cover section');
  return html.slice(start, html.indexOf('class="pst-order"', start));
}
const buttons = (html) =>
  [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) =>
    m[1].replace(/<[^>]+>/g, ''),
  );
const statusLine = (html) =>
  /<p role="status" class="tm-hint image-picker__status">(.*?)<\/p>/.exec(
    html,
  )?.[1];

test('the Style tab no longer sends anyone to Settings for the cover', () => {
  for (const page of [
    doc(),
    doc({ cover: 'gradient' }),
    doc({ style: 'clear' }),
  ]) {
    const html = render({ page, framing: 'automatic' });
    assert.doesNotMatch(html, /dashboard\/settings/);
    assert.doesNotMatch(html, /Change your cover in Settings/);
  }
});

test('no draft, a live photo: "Change cover" and "Remove photo", no status line, no Keep', () => {
  const html = coverSection(render());
  assert.deepEqual(
    buttons(html).filter(
      (b) => b !== 'Your cover' && b !== 'Gradient' && b !== 'Plain',
    ),
    ['Change cover', 'Remove photo'],
  );
  assert.equal(statusLine(html), '');
  assert.match(html, new RegExp(COVER_LIMITS.replace(/[.]/g, '\\.')));
});

test('no draft, no photo: "Upload a cover" alone', () => {
  const html = coverSection(
    render({ coverProps: cover({ liveHasPhoto: false, liveKey: null }) }),
  );
  assert.deepEqual(
    buttons(html).filter(
      (b) => !['Your cover', 'Gradient', 'Plain'].includes(b),
    ),
    ['Upload a cover'],
  );
  assert.equal(statusLine(html), '');
});

test('a draft photo: its status line, "Remove photo" and "Keep my live cover"', () => {
  const html = coverSection(
    render({ coverProps: cover({ draftCover: REPLACE }) }),
  );
  assert.equal(statusLine(html), 'New cover · goes live when you publish.');
  assert.deepEqual(
    buttons(html).filter(
      (b) => !['Your cover', 'Gradient', 'Plain'].includes(b),
    ),
    ['Change cover', 'Remove photo', 'Keep my live cover'],
  );
});

test('a draft photo with no live photo: no "Keep my live cover"', () => {
  const html = coverSection(
    render({
      coverProps: cover({
        draftCover: REPLACE,
        liveHasPhoto: false,
        liveKey: null,
      }),
    }),
  );
  assert.deepEqual(
    buttons(html).filter(
      (b) => !['Your cover', 'Gradient', 'Plain'].includes(b),
    ),
    ['Change cover', 'Remove photo'],
  );
});

test('a draft removal: its status line, "Upload a cover" and "Keep my live cover"', () => {
  const html = coverSection(
    render({ coverProps: cover({ draftCover: REMOVE }) }),
  );
  assert.equal(
    statusLine(html),
    'Your cover photo will be removed when you publish.',
  );
  assert.deepEqual(
    buttons(html).filter(
      (b) => !['Your cover', 'Gradient', 'Plain'].includes(b),
    ),
    ['Upload a cover', 'Keep my live cover'],
  );
});

test('a draft removal whose live photo is gone: no "Keep my live cover" (nothing to keep)', () => {
  const html = coverSection(
    render({
      coverProps: cover({
        draftCover: REMOVE,
        liveHasPhoto: false,
        liveKey: null,
      }),
    }),
  );
  assert.doesNotMatch(html, /Keep my live cover/);
  assert.ok(buttons(html).includes('Upload a cover'));
});

test('the live cover changed after the draft: the line shows under the picker', () => {
  const html = coverSection(
    render({
      coverProps: cover({
        draftCover: REPLACE,
        liveCoverChangedAt: '2026-12-07T11:00:00.000Z',
      }),
    }),
  );
  assert.equal(
    statusLine(html),
    'New cover · goes live when you publish. Your live cover changed after you chose this one. Publishing uses the one here.',
  );
  const before = coverSection(
    render({
      coverProps: cover({
        draftCover: REPLACE,
        liveCoverChangedAt: '2026-12-07T09:00:00.000Z',
      }),
    }),
  );
  assert.equal(statusLine(before), 'New cover · goes live when you publish.');
});

test('the picker is the cover one, with both frames, only on Your cover', () => {
  const html = coverSection(render());
  assert.match(html, /class="image-picker image-picker--cover"/);
  for (const other of ['gradient', 'plain'])
    assert.doesNotMatch(
      coverSection(render({ page: doc({ style: 'clear', cover: other }) })),
      /image-picker/,
      other,
    );
});

test('the framing nudge is a button that opens the picker, not a link to Settings', () => {
  const html = coverSection(render({ framing: 'automatic' }));
  assert.match(
    html,
    new RegExp(`<button[^>]*data-nudge="phone"[^>]*>${FRAMING_NUDGE}</button>`),
  );
  assert.doesNotMatch(html, /<a /);
  assert.doesNotMatch(
    coverSection(render({ framing: 'framed' })),
    new RegExp(FRAMING_NUDGE),
  );
});

test('the Check notice in the Cover section points under Cover', () => {
  const html = coverSection(
    render({ coverProps: cover({ liveHasPhoto: false, liveKey: null }) }),
  );
  assert.match(
    html,
    /Stage looks best with a cover photo\. Add one under Cover\./,
  );
});

// The Check tab: "Show me" on the cover-photo notice opens the picker, not the preview's spot.
writeFileSync(
  new URL('stub-forms.mjs', out),
  `import { createElement } from 'react';
export const Thumb = () => createElement('img', { alt: '' });`,
);
point['./block-forms'] = './stub-forms.mjs';
point['./check-spots'] = new URL('check-spots.ts', studioDir).href;
point['./studio-editor-model'] = new URL(
  'studio-editor-model.ts',
  studioDir,
).href;
build('check-panel.mjs', 'app/dashboard/studio/check-panel.tsx');
const { CheckPanel } = await import(new URL('check-panel.mjs', out).href);

test('"Show me" on the cover-photo notice is named for the cover picker it opens', () => {
  const page = doc({ style: 'stage' });
  const check = checkDesign(page, ctx());
  const props = {
    id: 'chk',
    check,
    draft: page,
    images: [],
    onFix() {},
    onInput() {},
    onShow() {},
    readOnly: false,
  };
  const notice = (html) => {
    const at = html.indexOf(
      'Stage looks best with a cover photo. Add one under Cover.',
    );
    assert.ok(at > 0, 'the notice');
    return html.slice(at, html.indexOf('</li>', at));
  };
  assert.match(
    notice(
      renderToStaticMarkup(
        createElement(CheckPanel, { ...props, onCoverPicker() {} }),
      ),
    ),
    /<button[^>]*aria-label="Show me where to add a cover photo"[^>]*>Show me<\/button>/,
  );
  // Without the editor's picker (no handler), it is the preview's spot as before.
  assert.match(
    notice(renderToStaticMarkup(createElement(CheckPanel, props))),
    /aria-label="Show me spot \d+ on the preview"/,
  );
});

// Final review M-e (ruling 7 Dec): read-only, the picker can't be reached (`openCoverPicker` does
// nothing), so the cover-photo notice offers no "Show me" at all.
test('read-only, the cover-photo notice has no "Show me"', () => {
  const page = doc({ style: 'stage' });
  const html = renderToStaticMarkup(
    createElement(CheckPanel, {
      id: 'chk',
      check: checkDesign(page, ctx()),
      draft: page,
      images: [],
      onFix() {},
      onInput() {},
      onShow() {},
      onCoverPicker() {},
      readOnly: true,
    }),
  );
  const at = html.indexOf(
    'Stage looks best with a cover photo. Add one under Cover.',
  );
  assert.ok(at > 0, 'the notice still shows');
  assert.doesNotMatch(html.slice(at, html.indexOf('</li>', at)), /Show me/);
});

// ---------------------------------------------------------------------------------------------
// Task 3 review fixes (folded into Task 4)

test('the cover picker’s writes run one at a time: a second waits for nothing, it is refused', async () => {
  const busy = [];
  const run = oneAtATime((b) => busy.push(b));
  let finish;
  const first = run(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    'refused',
  );
  assert.deepEqual(busy, [true]);
  let secondRan = false;
  const second = await run(async () => {
    secondRan = true;
    return 'kept';
  }, 'refused');
  assert.equal(second, 'refused');
  assert.equal(secondRan, false);
  finish('saved');
  assert.equal(await first, 'saved');
  assert.deepEqual(busy, [true, false]);
  // Free again once the first answered; a write that throws frees it too.
  assert.equal(await run(async () => 'kept', 'refused'), 'kept');
  await assert.rejects(
    run(async () => {
      throw new Error('network');
    }, 'refused'),
  );
  assert.equal(await run(async () => 'again', 'refused'), 'again');
});

// A draft photo is a new cover; a pending removal has its own note (owner, 7 Dec 2026: "fix the
// rest"); an older API that sends no draftCover has none.
test('Settings reads what Page Studio holds from its draft cover: new, removal, or none', () => {
  assert.equal(studioCoverNote({ draftCover: REPLACE }), 'new');
  assert.equal(studioCoverNote({ draftCover: REMOVE }), 'removal');
  assert.equal(studioCoverNote({ draftCover: null }), null);
  assert.equal(studioCoverNote({}), null);
});

// ---------------------------------------------------------------------------------------------
// Final review I2: one cover write gate per editor, not per picker

/** A send that waits until the test answers it. */
function held() {
  const calls = [];
  const send = (name) => () =>
    new Promise((resolve) => {
      calls.push({ name, resolve });
    });
  return {
    calls,
    send: {
      upload: send('upload'),
      remove: send('remove'),
      keepLive: send('keepLive'),
      read: send('read'),
    },
  };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the cover gate is the editor’s: a picker unmounted mid-write and mounted again can’t start a second write', async () => {
  const busy = [];
  const adopted = [];
  const wire = held();
  // One per editor (useStudioDraft); every picker the Style tab mounts gets the same writes.
  const writes = coverWrites({
    adopt: (facts) => adopted.push(facts.draftCover),
    setBusy: (b) => busy.push(b),
    send: wire.send,
  });
  const first = writes.upload(picture(), framing());
  assert.deepEqual(busy, [true]);
  assert.equal(writes.busy(), true);
  // The Style tab left and came back: a new picker, the same writes, still busy.
  assert.equal(await writes.remove(), null, 'refused: nothing happened');
  assert.equal(await writes.keepLive(), null, 'refused');
  assert.deepEqual(await writes.upload(picture()), pickerFailure('BUSY'));
  assert.deepEqual(
    wire.calls.map((c) => c.name),
    ['upload'],
    'only the first write was sent',
  );
  wire.calls[0].resolve({ ok: true, studio: studio({ draftCover: REPLACE }) });
  assert.deepEqual(await first, { ok: true });
  assert.deepEqual(busy, [true, false]);
  assert.equal(writes.busy(), false);
  assert.deepEqual(adopted, [REPLACE]);
  // Free again: the next write goes.
  const next = writes.keepLive();
  wire.calls[1].resolve(studio());
  assert.equal(await next, true);
  // A failed write frees the gate too.
  const failed = writes.remove();
  wire.calls[2].resolve(null);
  assert.equal(await failed, false);
  assert.equal(writes.busy(), false);
});

test('the remounted picker shows the editor’s cover write: its buttons are off while one is on its way', () => {
  const html = coverSection(
    render({
      coverProps: cover({ draftCover: REPLACE, busy: true }),
      framing: 'automatic',
    }),
  );
  for (const name of [
    'Change cover',
    'Remove photo',
    'Keep my live cover',
    FRAMING_NUDGE,
  ])
    assert.match(
      html,
      new RegExp(`<button[^>]*disabled=""[^>]*>${name}</button>`),
      name,
    );
  assert.doesNotMatch(
    coverSection(render({ coverProps: cover({ draftCover: REPLACE }) })),
    /<button[^>]*disabled=""[^>]*>Remove photo<\/button>/,
  );
});

test('Publish and Discard are off while a cover write is on its way, and back when it settles', () => {
  const idle = {
    issues: 0,
    readOnly: false,
    canDiscard: true,
    coverBusy: false,
  };
  assert.deepEqual(barHolds(idle), {
    publishOff: false,
    publishOpens: true,
    discardOff: false,
  });
  assert.deepEqual(barHolds({ ...idle, coverBusy: true }), {
    publishOff: true,
    publishOpens: false,
    discardOff: true,
  });
  // As before otherwise: issues leave Publish focusable and opening the list; read-only never opens.
  assert.deepEqual(barHolds({ ...idle, issues: 2 }), {
    publishOff: true,
    publishOpens: true,
    discardOff: false,
  });
  assert.deepEqual(barHolds({ ...idle, readOnly: true, canDiscard: false }), {
    publishOff: true,
    publishOpens: false,
    discardOff: true,
  });
});

test('only the newest cover answer is taken: an older one arriving late is ignored', async () => {
  const adopted = [];
  const wire = held();
  const writes = coverWrites({
    adopt: (facts) => adopted.push(facts.draftCover),
    setBusy() {},
    send: wire.send,
  });
  // A live update reads the Studio; before it answers, an upload starts and answers.
  const refresh = writes.refresh();
  const upload = writes.upload(picture(), framing());
  assert.deepEqual(
    wire.calls.map((c) => c.name),
    ['read', 'upload'],
  );
  wire.calls[1].resolve({ ok: true, studio: studio({ draftCover: REPLACE }) });
  await upload;
  // The read's answer (no draft yet) arrives last: older, so it doesn't undo the new draft cover.
  wire.calls[0].resolve(studio({ draftCover: null }));
  await refresh;
  await settle();
  assert.deepEqual(adopted, [REPLACE]);
  // A refresh while a write is on its way isn't sent: the write's own answer carries the facts.
  const again = writes.remove();
  await writes.refresh();
  assert.deepEqual(
    wire.calls.map((c) => c.name),
    ['read', 'upload', 'remove'],
  );
  wire.calls[2].resolve(studio({ draftCover: REMOVE }));
  assert.equal(await again, true);
  assert.deepEqual(adopted, [REPLACE, REMOVE]);
  // Idle, a refresh is taken.
  const later = writes.refresh();
  wire.calls[3].resolve(studio({ draftCover: null }));
  await later;
  assert.deepEqual(adopted, [REPLACE, REMOVE, null]);
});

// ---------------------------------------------------------------------------------------------
// Final review I1 (ruling 7 Dec): the owner's 5 Dec link at the top of the Style tab stays, but
// points inward: "Change your cover photo" opens the picker here, not Settings.

const TOP = 'Change your cover photo';
const withTop = (more = {}) => ({
  templates: createElement('section', { 'data-templates': '' }),
  onCoverPhoto() {},
  readOnly: false,
  ...more,
});

test('the Style tab opens with "Change your cover photo", a button above the templates and the styles, on Free and Pro', () => {
  for (const plan of ['free', 'pro']) {
    const html = render({ extra: withTop({ plan }) });
    const at = html.indexOf(`>${TOP}</button>`);
    assert.ok(at > 0, `${plan}: the button`);
    assert.match(
      html,
      new RegExp(`<button type="button"[^>]*>${TOP}</button>`),
      plan,
    );
    assert.ok(at < html.indexOf('data-templates'), `${plan}: above templates`);
    assert.ok(at < html.indexOf('>Style</h2>'), `${plan}: above Style`);
    assert.doesNotMatch(html, /dashboard\/settings/, plan);
    assert.doesNotMatch(html, /in Settings/, plan);
    assert.doesNotMatch(
      html.slice(0, at),
      /aria-disabled/,
      `${plan}: on while no cover write`,
    );
  }
});

test('"Change your cover photo" is hidden read-only, and off while a cover write is on its way', () => {
  assert.doesNotMatch(
    render({ extra: withTop({ readOnly: true }) }),
    new RegExp(TOP),
  );
  assert.match(
    render({
      coverProps: cover({ busy: true }),
      extra: withTop(),
    }),
    new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${TOP}</button>`),
  );
  // Without the editor's way to the picker, nothing (the tab alone can't open it).
  assert.doesNotMatch(
    render({ extra: withTop({ onCoverPhoto: undefined }) }),
    new RegExp(TOP),
  );
});

// ---------------------------------------------------------------------------------------------
// One of TipMe's own covers waits for Publish too (owner, 24 Dec 2026)

const DESIGN = {
  action: 'design',
  choice: { design: 'lagoon', colour: null, animation: null, motion: null },
  createdAt: '2026-12-24T10:00:00.000Z',
};

test('a TipMe cover waiting for Publish is a new cover, not a photo', () => {
  assert.equal(studioCoverNote({ draftCover: DESIGN }), 'new');
  assert.equal(coverPublishItem(DESIGN), 'New cover');
  assert.equal(coverStatusLine(DESIGN, true, false), COVER_WORDS.draftPhoto);
  // The live photo goes when it is published, so none is in play; it can still be kept.
  assert.equal(coverHasPhoto(DESIGN, true), false);
  assert.equal(keepLiveShown(DESIGN, true), true);
  assert.equal(hasChangesToDiscard({}, 'same', DESIGN), true);
});

test('choosing a TipMe cover takes its turn with the other cover writes', async () => {
  const adopted = [];
  let answer;
  const writes = coverWrites({
    adopt: (facts) => adopted.push(facts.draftCover),
    setBusy: () => {},
    send: {
      choose: () => new Promise((resolve) => (answer = resolve)),
    },
  });
  const first = writes.choose({ design: 'lagoon' });
  // Not sent, and said so: the caller asks again.
  assert.equal(await writes.choose({ design: 'danfo' }), null);
  answer({ ok: true, studio: { draft: {}, check: {}, draftCover: DESIGN } });
  assert.deepEqual(await first, { ok: true });
  assert.deepEqual(adopted, [DESIGN]);
  const refused = writes.choose({ design: null, animation: 'pulse' });
  answer({ ok: false, code: 'COVER_DESIGN_PRO_REQUIRED' });
  assert.deepEqual(await refused, {
    ok: false,
    code: 'COVER_DESIGN_PRO_REQUIRED',
  });
  assert.equal(adopted.length, 1);
});
