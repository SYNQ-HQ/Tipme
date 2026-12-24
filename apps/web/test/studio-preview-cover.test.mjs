import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveCover, resolveStudio } from '@tipme/contracts';
import { previewCover } from '../src/app/dashboard/studio/preview-cover.ts';
import {
  coverFromPreview,
  openCoverPicker,
  takeCoverFile,
} from '../src/app/dashboard/studio/cover-open.ts';
import {
  PREVIEW_COVER_FILE,
  coverFileFrom,
  coverFileMessage,
  isPreviewMessage,
  showsCoverChange,
} from '../src/app/studio-preview/preview-message.ts';
import { isOwnCoverPath, ownCoverFile } from '../src/lib/own-cover.ts';
import { coverView } from '../src/lib/cover-view.ts';

// The editor preview's cover (spec 2026-12-07-studio-cover-upload §4.4, Preview; plan Task 4):
// where its picture comes from, and changing it from the preview itself. The preview document
// holds a real file input over the cover box (iPhone Safari opens a chooser only inside the
// person's own tap, never from a message), and posts the chosen file to the editor, which opens
// the Style tab's picker on it.

const API = 'https://api.example.test';
const LIVE_PATH = '/v1/covers/0d7f6d2c-6a51-4c0a-9d3e-6b9f3c2a1e00/3.webp';
const REPLACE = {
  action: 'replace',
  version: 7,
  phoneFramed: true,
  createdAt: '2026-12-07T10:00:00.123Z',
  widths: [640, 1080],
  tallWidths: [480],
};
const REMOVE = { action: 'remove', createdAt: '2026-12-07T10:00:00.123Z' };

const livePhoto = {
  kind: 'photo',
  path: LIVE_PATH,
  widths: [640, 1080, 1600],
  tall: [480, 720, 960],
};
const profile = ({ live = true, photo = true, ...extra } = {}) => ({
  handle: 'kemi',
  plan: 'pro',
  pageState: live ? 'live' : 'not_live',
  suspended: false,
  cover: photo
    ? livePhoto
    : { kind: 'design', design: 'large', colour: 'ocean' },
  coverChoice: {
    design: 'large',
    colour: 'ocean',
    animation: null,
    motion: null,
    hasPhoto: photo,
  },
  ...extra,
});

// ---------------------------------------------------------------------------------------------
// Where the preview's cover comes from

test('a draft photo: its private files, and only the renditions it has, live or not', () => {
  for (const live of [true, false])
    for (const photo of [true, false])
      assert.deepEqual(
        previewCover(REPLACE, profile({ live, photo })),
        {
          kind: 'photo',
          path: '/v1/me/studio-cover/7/band',
          widths: [640, 1080],
          tall: [480],
        },
        `live ${live}, photo ${photo}`,
      );
  // A draft whose cuts failed under load has the band alone.
  assert.deepEqual(
    previewCover({ ...REPLACE, widths: [], tallWidths: [] }, profile()),
    { kind: 'photo', path: '/v1/me/studio-cover/7/band' },
  );
});

test('a draft removal: no photo, the cover the page would show without one, live or not', () => {
  const without = resolveCover({
    handle: 'kemi',
    coverPath: null,
    coverDesign: 'large',
    coverColour: 'ocean',
    coverAnimation: null,
    coverMotion: null,
    plan: 'pro',
  });
  assert.equal(without.kind, 'design');
  for (const live of [true, false]) {
    const shown = previewCover(REMOVE, profile({ live }));
    assert.notEqual(shown?.kind, 'photo');
    assert.deepEqual(shown, without, `live ${live}`);
  }
  // Nothing chosen besides the photo: the automatic cover.
  const auto = previewCover(REMOVE, profile({ coverChoice: undefined }));
  assert.notEqual(auto?.kind, 'photo');
});

test('no draft, a live photo: the owner’s own versioned files, with its renditions, live or not', () => {
  // The same files whatever the page's state: a page that isn't live still shows its own phone
  // framing, and a new version is a new address.
  for (const p of [
    profile({ live: true }),
    profile({ live: false }),
    profile({ live: true, suspended: true }),
  ])
    assert.deepEqual(previewCover(null, p), {
      kind: 'photo',
      path: '/v1/me/cover/3/band',
      widths: [640, 1080, 1600],
      tall: [480, 720, 960],
    });
  // A cover uploaded before renditions existed: the band alone.
  assert.deepEqual(
    previewCover(null, profile({ cover: { kind: 'photo', path: LIVE_PATH } })),
    { kind: 'photo', path: '/v1/me/cover/3/band' },
  );
});

test('no draft, no photo: the page’s own cover, live or not', () => {
  for (const live of [true, false])
    assert.deepEqual(previewCover(null, profile({ live, photo: false })), {
      kind: 'design',
      design: 'large',
      colour: 'ocean',
    });
  assert.equal(
    previewCover(null, profile({ cover: undefined, photo: false })),
    undefined,
  );
});

test('the owner’s own cover paths: a live or draft band, and its files by name', () => {
  assert.ok(isOwnCoverPath('/v1/me/cover/3/band'));
  assert.ok(isOwnCoverPath('/v1/me/studio-cover/7/band'));
  for (const not of [
    '/v1/me/studio-cover/7/wide-640',
    '/v1/me/studio-cover/x/band',
    '/v1/me/studio-cover/7/band?x=1',
    '/v1/me/covers',
    '/v1/me/cover',
    '/v1/me/cover/3/wide-640',
    '/v1/me/cover/x/band',
    '/v1/me/avatar',
    LIVE_PATH,
    'https://evil.example/v1/me/cover',
  ])
    assert.ok(!isOwnCoverPath(not), not);
  assert.equal(
    ownCoverFile('/v1/me/studio-cover/7/band', 'wide', 1080),
    '/v1/me/studio-cover/7/wide-1080',
  );
  assert.equal(
    ownCoverFile('/v1/me/studio-cover/7/band', 'tall', 480),
    '/v1/me/studio-cover/7/tall-480',
  );
  assert.equal(
    ownCoverFile('/v1/me/cover/3/band', 'wide', 1080),
    '/v1/me/cover/3/wide-1080',
  );
  assert.equal(
    ownCoverFile('/v1/me/cover/3/band', 'tall', 720),
    '/v1/me/cover/3/tall-720',
  );
  assert.equal(ownCoverFile('/v1/me/cover', 'wide', 1080), null);
  assert.equal(ownCoverFile(LIVE_PATH, 'wide', 1080), null);
});

test('Classic’s cover art draws the owner’s own cover files from the API, unoptimised', () => {
  for (const path of ['/v1/me/cover/3/band', '/v1/me/studio-cover/7/band'])
    assert.deepEqual(coverView({ kind: 'photo', path }, API), {
      kind: 'image',
      src: `${API}${path}`,
      unoptimized: true,
    });
  // Anything else under /v1/me is not a cover: the automatic look.
  assert.equal(
    coverView({ kind: 'photo', path: '/v1/me/avatar' }, API).kind,
    'hearts',
  );
});

// ---------------------------------------------------------------------------------------------
// The preview's file input and its message

test('the cover-file message carries a File, and nothing else passes for one', () => {
  const file = new File([new Uint8Array([1, 2, 3])], 'me.jpg', {
    type: 'image/jpeg',
  });
  const message = coverFileMessage(file);
  assert.deepEqual(message, { type: PREVIEW_COVER_FILE, file });
  assert.equal(PREVIEW_COVER_FILE, 'tipme:studio-preview:cover-file');
  assert.ok(isPreviewMessage(message));
  for (const bad of [
    { type: PREVIEW_COVER_FILE },
    { type: PREVIEW_COVER_FILE, file: null },
    { type: PREVIEW_COVER_FILE, file: 'me.jpg' },
    { type: PREVIEW_COVER_FILE, file: { name: 'me.jpg', type: 'image/jpeg' } },
    { type: PREVIEW_COVER_FILE, file: new Blob([new Uint8Array([1])]) },
  ])
    assert.ok(!isPreviewMessage(bad), JSON.stringify(bad));
});

test('the editor takes a file only from its own frame, on its own origin', () => {
  const file = new File([new Uint8Array([1])], 'me.png', {
    type: 'image/png',
  });
  const frame = { name: 'the frame' };
  const origin = 'https://tipme.example';
  const event = (over = {}) => ({
    source: frame,
    origin,
    data: coverFileMessage(file),
    ...over,
  });
  assert.equal(coverFileFrom(event(), frame, origin), file);
  assert.equal(
    coverFileFrom(event({ origin: 'https://evil.example' }), frame, origin),
    null,
  );
  assert.equal(
    coverFileFrom(event({ source: { name: 'another' } }), frame, origin),
    null,
  );
  assert.equal(coverFileFrom(event(), null, origin), null);
  assert.equal(
    coverFileFrom(
      event({ data: { type: PREVIEW_COVER_FILE, file: { name: 'x' } } }),
      frame,
      origin,
    ),
    null,
  );
  assert.equal(
    coverFileFrom(
      event({ data: { type: 'tipme:studio-preview:ready' } }),
      frame,
      origin,
    ),
    null,
  );
});

test('the input shows only when the editor asks for it (an editable draft), never otherwise', () => {
  const payload = (extra = {}) => ({
    document: {},
    profile: { handle: 'kemi', displayName: 'Kemi' },
    images: {},
    photoAccent: null,
    paymentMode: 'test',
    ...extra,
  });
  assert.equal(showsCoverChange(payload({ changeCover: true })), true);
  assert.equal(showsCoverChange(payload()), false);
  assert.equal(showsCoverChange(payload({ changeCover: 'yes' })), false);
  assert.equal(showsCoverChange(null), false);
});

// The input's markup: the component is TSX with a stylesheet import, so it is transpiled into a
// cache folder with the sheet pointed at an empty module.
const src = new URL('../src/app/studio-preview/', import.meta.url);
const out = new URL(
  '../node_modules/.cache/studio-preview-cover-test/',
  import.meta.url,
);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('empty.mjs', out), 'export {};');
{
  let js = ts.transpileModule(
    readFileSync(new URL('cover-change.tsx', src), 'utf8'),
    {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  js = js
    .replaceAll(`'./cover-change.css'`, `'./empty.mjs'`)
    .replaceAll(
      `'./preview-message'`,
      `'${new URL('preview-message.ts', src).href}'`,
    );
  writeFileSync(new URL('cover-change.mjs', out), js);
}
const { CoverChangeInput, COVER_CHANGE_NAME } = await import(
  new URL('cover-change.mjs', out).href
);

test('the cover box holds a real file input named "Change cover photo", in the tab order', () => {
  assert.equal(COVER_CHANGE_NAME, 'Change cover photo');
  const html = renderToStaticMarkup(
    createElement(CoverChangeInput, {
      box: { top: 10, left: 0, width: 390, height: 200 },
      k: 2,
      onFile() {},
    }),
  );
  const input = /<input[^>]*>/.exec(html)?.[0] ?? '';
  assert.match(input, /type="file"/);
  assert.match(input, /accept="image\/jpeg,image\/png,image\/webp"/);
  assert.match(input, /aria-label="Change cover photo"/);
  assert.doesNotMatch(input, /tabindex="-1"|disabled|aria-hidden/i);
  // It covers the cover box, and its focus ring keeps its size on screen.
  assert.match(html, /top:10px;left:0;width:390px;height:200px/);
  assert.match(html, /--cover-k:2/);
  // The words shown on hover and focus are a picture of the input's name: hidden from readers.
  assert.match(
    html,
    /<span[^>]*aria-hidden="true"[^>]*>Change cover photo<\/span>/,
  );
});

// ---------------------------------------------------------------------------------------------
// The editor's side: the Style tab's picker, reached at once

const classic = resolveStudio(
  {
    v: 2,
    style: 'stage',
    accent: null,
    mode: 'light',
    cover: 'gradient',
    blocks: [],
  },
  '2026-12-07',
);

/** A stand-in editor: records each step, and mounts the picker once the updates are flushed. */
function editor({ readOnly = false, draft = classic } = {}) {
  const log = [];
  let mounted = false;
  const handle = {
    choose: (shape) => log.push(['choose', shape]),
    open: (file) => log.push(['open', file]),
  };
  const reach = {
    readOnly,
    draft,
    flush(update) {
      log.push(['flush:start']);
      update();
      mounted = true;
      log.push(['flush:end']);
    },
    showStyle: () => log.push(['tab', 'style']),
    chooseYours: (next) => log.push(['yours', next.cover]),
    picker: () => (mounted ? handle : null),
  };
  return { log, reach };
}

test('"Show me" opens the file chooser in the same task as the press, after the updates flush', () => {
  const { log, reach } = editor();
  openCoverPicker(reach);
  // Synchronously: the chooser is asked for before the handler returns.
  assert.deepEqual(log, [
    ['flush:start'],
    ['tab', 'style'],
    ['yours', 'yours'],
    ['flush:end'],
    ['choose', 'wide'],
  ]);
  const phone = editor();
  openCoverPicker(phone.reach, 'phone');
  assert.deepEqual(phone.log.at(-1), ['choose', 'phone']);
});

test('already on Your cover: the tab still shows, the draft is left as it is', () => {
  const { log, reach } = editor({ draft: { ...classic, cover: 'yours' } });
  openCoverPicker(reach);
  assert.deepEqual(log, [
    ['flush:start'],
    ['tab', 'style'],
    ['flush:end'],
    ['choose', 'wide'],
  ]);
});

test('a file from the preview: Style tab, Your cover, then the picker opens on that file', () => {
  const file = new File([new Uint8Array([1])], 'me.webp', {
    type: 'image/webp',
  });
  const { log, reach } = editor();
  takeCoverFile(reach, file);
  assert.deepEqual(log, [
    ['flush:start'],
    ['tab', 'style'],
    ['yours', 'yours'],
    ['flush:end'],
    ['open', file],
  ]);
});

test('a file is ignored read-only, and anything that is not a File is ignored', () => {
  const file = new File([new Uint8Array([1])], 'me.webp', {
    type: 'image/webp',
  });
  const read = editor({ readOnly: true });
  takeCoverFile(read.reach, file);
  openCoverPicker(read.reach);
  assert.deepEqual(read.log, []);
  for (const bad of [null, 'me.webp', { name: 'me.webp' }, new Blob([])]) {
    const { log, reach } = editor();
    takeCoverFile(reach, bad);
    assert.deepEqual(log, [], String(bad));
  }
});

test('the preview offers its input only while the picker could take a file', () => {
  const free = { readOnly: false, dialogOpen: false, pickerBusy: false };
  assert.equal(coverFromPreview(free), true);
  // Read-only, behind a dialog, or while the picker is positioning or saving a photo: a file
  // chosen there would be dropped, so the input isn't offered at all.
  assert.equal(coverFromPreview({ ...free, readOnly: true }), false);
  assert.equal(coverFromPreview({ ...free, dialogOpen: true }), false);
  assert.equal(coverFromPreview({ ...free, pickerBusy: true }), false);
});

test('the words over the cover: shown on focus, on hover only with a fine pointer, on one line', () => {
  const css = readFileSync(
    new URL('../src/app/studio-preview/cover-change.css', import.meta.url),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');
  const hoverMedia =
    /@media \(hover: hover\) and \(pointer: fine\) \{([\s\S]*?)\n\}/.exec(css);
  assert.ok(hoverMedia, 'a hover-capable media block');
  assert.match(
    hoverMedia[1],
    /\.cover-change__input:hover \+ \.cover-change__words/,
  );
  // Outside that block, no hover reveal (a tap would leave it showing).
  assert.doesNotMatch(css.replace(hoverMedia[0], ''), /:hover/);
  assert.match(
    css,
    /\.cover-change__input:focus-visible \+ \.cover-change__words \{\s*opacity: 1;/,
  );
  assert.match(
    /\.cover-change__words \{([^}]*)\}/.exec(css)?.[1] ?? '',
    /white-space: nowrap;/,
  );
});

test('a TipMe cover waiting for Publish is drawn instead of what is live, as the plan shows it', () => {
  const choice = {
    design: null,
    colour: null,
    animation: 'pulse',
    motion: 'loop',
  };
  const waiting = { action: 'design', choice, createdAt: 'x' };
  for (const plan of ['pro', 'free'])
    assert.deepEqual(
      previewCover(waiting, profile({ live: true, plan })),
      resolveCover({
        handle: 'kemi',
        coverPath: null,
        coverDesign: null,
        coverColour: null,
        coverAnimation: 'pulse',
        coverMotion: 'loop',
        plan,
      }),
    );
});
