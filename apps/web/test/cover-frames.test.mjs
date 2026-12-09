import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  STUDIO_COVER_TYPES,
  STUDIO_STYLE_IDS,
  coverFramesQuery,
  resolveStudio,
} from '@tipme/contracts';
import { followView, frameRect, initialView } from '../src/lib/image-crop.ts';
import {
  FRAMING_NUDGE,
  coverNeedsFraming,
} from '../src/app/dashboard/studio/style-tab-model.ts';
import { offersPhoneFrame } from '../src/app/dashboard/studio/studio-editor-model.ts';
import { sendCover } from '../src/lib/cover-upload.ts';

// Phone cover framing (addendum 28 Nov 2026, A3, A6): what the picker sends for its two frames,
// and when the Style tab asks for a phone framing. Since Page Studio uploads its own cover (spec
// 2026-12-07-studio-cover-upload §4.4), the nudge opens the Style tab's picker on its "On phones"
// frame, and Settings and Studio send a framed cover through the one `sendCover`.

const WIDE = 2240 / 600;
const PHONE = 4 / 5;

test('a 3200×2400 picture at the first view sends wide=0,0.3214,1,0.3571 and tall=0.2,0,0.6,1', () => {
  const size = { width: 3200, height: 2400 };
  const wide = initialView();
  const query = coverFramesQuery({
    wide: frameRect(size, WIDE, wide),
    tall: frameRect(size, PHONE, followView(wide, size)),
  });
  assert.equal(query, 'frames=1&wide=0,0.3214,1,0.3571&tall=0.2,0,0.6,1');
});

test('the phone frame follows the wide frame until it is moved', () => {
  const size = { width: 3200, height: 2400 };
  const followed = followView({ x: 0.7, y: 0.5, zoom: 2 }, size);
  // At zoom 1 the 4:5 frame's centre can go as far as 0.7 across: 0.7 is kept.
  assert.equal(followed.x, 0.7);
  assert.equal(followed.zoom, 1);
  const query = coverFramesQuery({
    wide: frameRect(size, WIDE, { x: 0.7, y: 0.5, zoom: 2 }),
    tall: frameRect(size, PHONE, followed),
  });
  assert.match(query, /&tall=0\.4,0,0\.6,1$/);
});

const PHOTO_LED = ['stage', 'horizon', 'creator', 'professional'];

test('coverNeedsFraming is true only for Stage, Horizon, Creator and Professional, Your cover, and an automatic crop', () => {
  for (const style of STUDIO_STYLE_IDS)
    for (const cover of STUDIO_COVER_TYPES)
      for (const framing of ['framed', 'automatic', null]) {
        const doc = resolveStudio(
          { v: 2, style, accent: null, mode: 'light', cover, blocks: [] },
          '2026-11-30',
        );
        const want =
          PHOTO_LED.includes(style) &&
          cover === 'yours' &&
          framing === 'automatic';
        assert.equal(
          coverNeedsFraming(doc, framing),
          want,
          `${style} ${cover} ${framing}`,
        );
      }
  assert.equal(FRAMING_NUDGE, 'Add a phone framing for a sharper cover');
});

// Final review I1 (ruling 30 Nov 2026): the "On phones" frame, its hint and the whole-picture
// upload are Page Studio's. Settings offers them only when /v1/me/studio opens the editor (the
// `page_studio` switch on); off, unanswered or failed, the cover step is today's single wide frame.
test('Settings offers the phone frame only when Page Studio is open to the person', () => {
  assert.equal(offersPhoneFrame(null), false);
  assert.equal(offersPhoneFrame({ status: 404 }), false);
  assert.equal(offersPhoneFrame({ status: 500 }), false);
  assert.equal(offersPhoneFrame({ status: 200 }), false);
  assert.equal(offersPhoneFrame({ status: 200, access: 'edit' }), true);
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

// The upload both pickers share: the whole picture with the frames to the caller's route, then,
// when the answer isn't framed (an API from before framing), the band the person framed.
for (const path of ['/v1/me/cover', '/v1/me/studio/cover'])
  test(`a framed cover to ${path}: the whole picture with its frames, then the band if not framed`, async () => {
    for (const [meta, sends] of [
      [{ framed: true }, 1],
      [{ framed: false }, 2],
      [undefined, 2],
    ]) {
      const calls = [];
      globalThis.fetch = async (url, init) => {
        const at = new URL(url);
        calls.push([init.method, at.pathname + at.search, init.body.size]);
        return new Response(
          JSON.stringify({
            data: { n: calls.length },
            ...(meta ? { meta } : {}),
          }),
          { status: 200 },
        );
      };
      const band = new Blob([new Uint8Array(1000)], { type: 'image/jpeg' });
      const original = new Blob([new Uint8Array(4000)], { type: 'image/jpeg' });
      const sent = await sendCover(path, band, {
        original,
        frames: {
          wide: { x: 0, y: 0.3214, w: 1, h: 0.3571 },
          tall: { x: 0.2, y: 0, w: 0.6, h: 1 },
        },
      });
      assert.deepEqual(
        sent,
        { ok: true, data: { n: sends } },
        JSON.stringify(meta),
      );
      assert.deepEqual(
        calls,
        [
          [
            'PUT',
            `${path}?frames=1&wide=0,0.3214,1,0.3571&tall=0.2,0,0.6,1`,
            4000,
          ],
          ...(sends === 2 ? [['PUT', path, 1000]] : []),
        ],
        JSON.stringify(meta),
      );
    }
  });
