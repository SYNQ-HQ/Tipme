import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { framedCoverOf } from '../../apps/api/dist/profiles/cover-renditions.js';
import { StudioController } from '../../apps/api/dist/studio/studio.controller.js';
import {
  WEB,
  browserHeaders,
  openEventStream,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// The cover chosen in Page Studio (spec 2026-12-07-studio-cover-upload §4.2): uploaded, removed
// or forgotten as a draft, served only to its owner, and live only when the page is published.
// The same body, query and limits as Settings' `PUT /v1/me/cover` (cover-api.test.mjs).
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});
const sharp = createRequire(
  new URL('../../apps/api/package.json', import.meta.url),
)('sharp');

let database;
let stack;
let revalidateServer;
const revalidations = [];
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  revalidateServer = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      revalidations.push(JSON.parse(raw).handle);
      response.writeHead(200).end('{}');
    });
  });
  await new Promise((resolve) =>
    revalidateServer.listen(0, '127.0.0.1', resolve),
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_AVATARS_PER_HOUR: '1000',
      RATE_LIMIT_STUDIO_DRAFTS_PER_MIN: '10000',
      LIVE_UPDATES_ENABLED: 'true',
      RATE_LIMIT_LIVE_CONNECT_PER_MIN: '100000',
      WEB_REVALIDATE_URL: `http://127.0.0.1:${revalidateServer.address().port}/api/revalidate`,
    },
  });
  await setSwitch(database.pool, 'page_studio', true);
});
after(async () => {
  await stack.stop();
  await database.close();
  revalidateServer.close();
});

let n = 0;
/** A live page for a new person, on `api` (this file's stack unless given). */
async function livePage(api = stack.api) {
  n += 1;
  const phone = `+2348031299${String(n).padStart(3, '0')}`;
  const handle = `scover${n}`;
  const { cookie } = await signIn(api, phone);
  await fetch(`${api}/v1/me/page`, {
    method: 'POST',
    headers: browserHeaders(cookie),
    body: JSON.stringify({ handle }),
  });
  await fetch(`${api}/v1/me/page/state`, {
    method: 'PUT',
    headers: browserHeaders(cookie),
    body: JSON.stringify({ state: 'live' }),
  });
  return { cookie, handle };
}

/** A 1600×1200 grainy JPEG: its 0.6-wide 4:5 region is 960×1200, so every tall width fits. */
const picture = (r = 90) =>
  sharp({
    create: {
      width: 1600,
      height: 1200,
      channels: 3,
      background: { r, g: 120, b: 180 },
      noise: { type: 'gaussian', mean: 128, sigma: 30 },
    },
  })
    .jpeg({ quality: 88 })
    .toBuffer();
const FRAMES_QUERY = 'frames=1&wide=0,0.3214,1,0.3571&tall=0.2,0,0.6,1';

const send = (cookie, method, path, { body, type, headers } = {}) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers: {
      ...(headers ?? browserHeaders(cookie)),
      ...(type ? { 'content-type': type } : {}),
    },
    ...(body === undefined ? {} : { body }),
  });
const studioUpload = (cookie, body, { query, type = 'image/jpeg' } = {}) =>
  send(cookie, 'PUT', `/v1/me/studio/cover${query ? `?${query}` : ''}`, {
    body,
    type,
  });
const settingsUpload = (cookie, body, api = stack.api) =>
  fetch(`${api}/v1/me/cover`, {
    method: 'PUT',
    headers: { ...browserHeaders(cookie), 'content-type': 'image/jpeg' },
    body,
  });
const markRemoval = (cookie) =>
  send(cookie, 'POST', '/v1/me/studio/cover/remove');
const forget = (cookie) => send(cookie, 'DELETE', '/v1/me/studio/cover');
const draftFile = (cookie, version, file) =>
  send(cookie, 'GET', `/v1/me/studio-cover/${version}/${file}`);
const json = async (response) => ({
  status: response.status,
  body: await response.json(),
});
const publicPage = async (handle) =>
  (await (await fetch(`${stack.api}/v1/profiles/${handle}`)).json()).data;
const publicCoverBytes = async (handle) => {
  const { cover } = await publicPage(handle);
  if (cover?.kind !== 'photo') return null;
  const response = await fetch(`${stack.api}${cover.path}`);
  assert.equal(response.status, 200);
  return Buffer.from(await response.arrayBuffer());
};
/** The live cover's file of the same name as a draft file (`band`, `wide-640`, `tall-480`). */
const liveFile = async (handle, file) => {
  const { cover } = await publicPage(handle);
  const [shape, width] = file.split('-');
  const path =
    file === 'band'
      ? cover.path
      : cover.path.replace(
          /\.webp$/,
          shape === 'tall' ? `-tall-${width}.webp` : `-${width}.webp`,
        );
  const response = await fetch(`${stack.api}${path}`);
  assert.equal(response.status, 200, path);
  return Buffer.from(await response.arrayBuffer());
};
const myStudio = async (cookie) =>
  (await json(await send(cookie, 'GET', '/v1/me/studio'))).body.data;

test('an upload in Studio is a draft only its owner sees; the live cover stays', async () => {
  const { cookie, handle } = await livePage();
  assert.equal((await settingsUpload(cookie, await picture(10))).status, 200);
  const live = await publicCoverBytes(handle);

  const { status, body } = await json(
    await studioUpload(cookie, await picture(200)),
  );
  assert.deepEqual(body.data.draftCover.widths, [640, 1080, 1600]);
  assert.deepEqual(body.data.draftCover.tallWidths, [480]);

  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.meta, { framed: false });
  const { draftCover } = body.data;
  assert.equal(draftCover.action, 'replace');
  assert.equal(draftCover.phoneFramed, false);
  assert.equal(typeof draftCover.version, 'number');
  assert.equal(typeof draftCover.createdAt, 'string');
  assert.equal(body.data.coverFraming, 'automatic');
  assert.deepEqual((await myStudio(cookie)).draftCover, draftCover);
  // The live page has not changed.
  assert.deepEqual(await publicCoverBytes(handle), live);

  for (const file of ['band', 'wide-640', 'tall-480']) {
    const served = await draftFile(cookie, draftCover.version, file);
    assert.equal(served.status, 200, file);
    assert.equal(served.headers.get('content-type'), 'image/webp');
    assert.equal(served.headers.get('cache-control'), 'private, no-store');
    assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
    const bytes = Buffer.from(await served.arrayBuffer());
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.format, 'webp');
    if (file === 'band')
      assert.deepEqual([meta.width, meta.height], [2240, 600]);
    assert.notDeepEqual(bytes, await liveFile(handle, file), file);
  }
});

test('a framed upload says so and is phone framed', async () => {
  const { cookie } = await livePage();
  const { status, body } = await json(
    await studioUpload(cookie, await picture(), { query: FRAMES_QUERY }),
  );
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.meta, { framed: true });
  assert.equal(body.data.draftCover.phoneFramed, true);
  assert.equal(body.data.coverFraming, 'framed');
  const tall = await draftFile(
    cookie,
    body.data.draftCover.version,
    'tall-960',
  );
  assert.equal(tall.status, 200);
  const meta = await sharp(Buffer.from(await tall.arrayBuffer())).metadata();
  assert.deepEqual([meta.width, meta.height], [960, 1200]);
  // A malformed frames query is refused, as Settings refuses it.
  const bad = await studioUpload(cookie, await picture(), {
    query: 'frames=1&wide=0,0.3214,1,0.3571',
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, 'VALIDATION_FAILED');
});

test('the upload limits are Settings’: 6 MB and a GIF are refused', async () => {
  const { cookie } = await livePage();
  const huge = await json(
    await studioUpload(cookie, Buffer.alloc(6 * 1024 * 1024, 1)),
  );
  assert.equal(huge.status, 413);
  assert.equal(huge.body.error.code, 'PAYLOAD_TOO_LARGE');
  const gif = await sharp({
    create: { width: 100, height: 100, channels: 3, background: '#7A32F9' },
  })
    .gif()
    .toBuffer();
  const labelled = await json(
    await studioUpload(cookie, gif, { type: 'image/gif' }),
  );
  assert.equal(labelled.status, 415);
  assert.equal(labelled.body.error.code, 'INVALID_IMAGE');
  const disguised = await json(await studioUpload(cookie, gif));
  assert.equal(disguised.status, 400);
  assert.equal(disguised.body.error.code, 'INVALID_IMAGE');
  assert.equal((await myStudio(cookie)).draftCover, null);
});

test('removing records a removal while a live photo exists, and forgets the draft without one', async () => {
  const { cookie, handle } = await livePage();
  // No live photo: there is nothing to remove, so the draft photo is simply forgotten.
  const uploaded = (await json(await studioUpload(cookie, await picture())))
    .body.data.draftCover;
  const none = await json(await markRemoval(cookie));
  assert.equal(none.status, 200, JSON.stringify(none.body));
  assert.equal(none.body.data.draftCover, null);
  assert.equal((await draftFile(cookie, uploaded.version, 'band')).status, 404);

  assert.equal((await settingsUpload(cookie, await picture(10))).status, 200);
  const live = await publicCoverBytes(handle);
  const marked = await json(await markRemoval(cookie));
  assert.equal(marked.status, 200);
  assert.equal(marked.body.data.draftCover.action, 'remove');
  assert.equal(typeof marked.body.data.draftCover.createdAt, 'string');
  assert.notEqual(marked.body.data.context.coverKind, 'photo');
  assert.deepEqual(await publicCoverBytes(handle), live);
});

test('forgetting the draft keeps the live cover and stops serving the draft', async () => {
  const { cookie, handle } = await livePage();
  assert.equal((await settingsUpload(cookie, await picture(10))).status, 200);
  const live = await publicCoverBytes(handle);
  const { version } = (await json(await studioUpload(cookie, await picture())))
    .body.data.draftCover;

  const forgotten = await json(await forget(cookie));

  assert.equal(forgotten.status, 200, JSON.stringify(forgotten.body));
  assert.equal(forgotten.body.data.draftCover, null);
  assert.equal(forgotten.body.data.context.coverKind, 'photo');
  assert.equal((await draftFile(cookie, version, 'band')).status, 404);
  assert.deepEqual(await publicCoverBytes(handle), live);
  // Nothing to forget is not an error.
  assert.equal((await forget(cookie)).status, 200);
});

test('the draft file route serves only the owner’s current version and its file names', async () => {
  const owner = await livePage();
  const other = await livePage();
  const first = (await json(await studioUpload(owner.cookie, await picture())))
    .body.data.draftCover.version;
  const second = (
    await json(await studioUpload(owner.cookie, await picture(150)))
  ).body.data.draftCover.version;
  assert.ok(second > first);
  assert.equal((await draftFile(owner.cookie, second, 'band')).status, 200);
  // An old version, another person, an unknown file or a bad version: not found.
  assert.equal((await draftFile(owner.cookie, first, 'band')).status, 404);
  assert.equal((await draftFile(other.cookie, second, 'band')).status, 404);
  for (const [version, file] of [
    [second, 'master'],
    [second, 'wide-480'],
    [second, 'band.webp'],
    ['x', 'band'],
    ['1e3', 'band'],
    ['99999999999', 'band'],
    [-1, 'band'],
  ]) {
    const response = await draftFile(owner.cookie, version, file);
    assert.equal(response.status, 404, `${version}/${file}`);
    assert.equal((await response.json()).error.code, 'NOT_FOUND');
  }
});

test('the routes need a session, and the writes the CSRF check', async () => {
  const { cookie } = await livePage();
  const { version } = (await json(await studioUpload(cookie, await picture())))
    .body.data.draftCover;
  const body = await picture();
  const anonymous = { origin: WEB, 'content-type': 'application/json' };
  assert.equal(
    (
      await send(null, 'PUT', '/v1/me/studio/cover', {
        body,
        headers: anonymous,
        type: 'image/jpeg',
      })
    ).status,
    401,
  );
  for (const [method, path] of [
    ['POST', '/v1/me/studio/cover/remove'],
    ['DELETE', '/v1/me/studio/cover'],
    ['GET', `/v1/me/studio-cover/${version}/band`],
  ])
    assert.equal(
      (await send(null, method, path, { headers: anonymous })).status,
      401,
      `${method} ${path}`,
    );
  // Signed in, but without the CSRF header.
  const noCsrf = { cookie, origin: WEB };
  assert.equal(
    (
      await send(null, 'PUT', '/v1/me/studio/cover', {
        body,
        headers: noCsrf,
        type: 'image/jpeg',
      })
    ).status,
    403,
  );
  for (const [method, path] of [
    ['POST', '/v1/me/studio/cover/remove'],
    ['DELETE', '/v1/me/studio/cover'],
  ])
    assert.equal(
      (await send(null, method, path, { headers: noCsrf })).status,
      403,
      `${method} ${path}`,
    );
  // Nothing changed.
  assert.equal((await myStudio(cookie)).draftCover.version, version);
});

test('with Page Studio off, every route is not found', async (t) => {
  const { cookie } = await livePage();
  const { version } = (await json(await studioUpload(cookie, await picture())))
    .body.data.draftCover;
  await setSwitch(database.pool, 'page_studio', false);
  t.after(() => setSwitch(database.pool, 'page_studio', true));
  const responses = [
    await studioUpload(cookie, await picture()),
    await markRemoval(cookie),
    await forget(cookie),
    await draftFile(cookie, version, 'band'),
  ];
  for (const response of responses) {
    assert.equal(response.status, 404, response.url);
    assert.equal((await response.json()).error.code, 'NOT_FOUND');
  }
});

const PROFILE_CHANGED = /^data: \{"type":"profile\.changed"\}$/;
test('draft writes neither refresh the public page nor announce a change; publish does both and makes it live', async (t) => {
  const { cookie, handle } = await livePage();
  assert.equal((await settingsUpload(cookie, await picture(10))).status, 200);
  const live = await publicCoverBytes(handle);
  const events = await openEventStream(`${stack.api}/v1/me/events`, {
    cookie,
    origin: WEB,
  });
  t.after(() => events.close());
  await events.waitFor(/^data: \{"type":"ready"\}$/);
  // Let the Settings upload's own revalidation arrive first.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const seen = revalidations.filter((h) => h === handle).length;

  await forget(cookie);
  await markRemoval(cookie);
  const uploaded = (await json(await studioUpload(cookie, await picture(220))))
    .body.data;
  const band = Buffer.from(
    await (
      await draftFile(cookie, uploaded.draftCover.version, 'band')
    ).arrayBuffer(),
  );
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(revalidations.filter((h) => h === handle).length, seen);
  assert.equal(
    events.frames.filter((f) => PROFILE_CHANGED.test(f)).length,
    0,
    JSON.stringify(events.frames),
  );
  // Before publish the public cover is the old one.
  assert.deepEqual(await publicCoverBytes(handle), live);

  const published = await json(
    await send(cookie, 'POST', '/v1/me/studio/publish', {
      body: JSON.stringify({ rev: uploaded.rev }),
    }),
  );

  assert.equal(published.status, 200, JSON.stringify(published.body));
  assert.equal(published.body.data.draftCover, null);
  assert.deepEqual(await publicCoverBytes(handle), band);
  await events.waitFor(PROFILE_CHANGED);
  const deadline = Date.now() + 5000;
  while (
    revalidations.filter((h) => h === handle).length === seen &&
    Date.now() < deadline
  )
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(revalidations.filter((h) => h === handle).length, seen + 1);
  // The draft's address is gone with the draft.
  assert.equal(
    (await draftFile(cookie, uploaded.draftCover.version, 'band')).status,
    404,
  );
});

test('a Settings upload after the draft was chosen moves the live cover’s time past it', async () => {
  const { cookie } = await livePage();
  const chosen = (await json(await studioUpload(cookie, await picture()))).body
    .data;
  assert.equal(chosen.liveCoverChangedAt, null);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await settingsUpload(cookie, await picture(10))).status, 200);
  const after = await myStudio(cookie);
  assert.ok(after.liveCoverChangedAt > chosen.draftCover.createdAt);
  assert.deepEqual(after.draftCover, chosen.draftCover);
});

// Its own stack, at the production allowance (20 an hour per address), so the uploads above
// don't count: Settings' and Studio's cover uploads share the `avatars` allowance.
test('the 21st cover upload in an hour, across Settings and Studio, is refused', async (t) => {
  const limited = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
  t.after(() => limited.stop());
  const { cookie } = await livePage(limited.api);
  const small = await sharp({
    create: { width: 100, height: 100, channels: 3, background: '#7A32F9' },
  })
    .jpeg()
    .toBuffer();
  const studio = () =>
    fetch(`${limited.api}/v1/me/studio/cover`, {
      method: 'PUT',
      headers: { ...browserHeaders(cookie), 'content-type': 'image/jpeg' },
      body: small,
    });
  const statuses = [];
  for (let i = 0; i < 10; i++) {
    statuses.push((await settingsUpload(cookie, small, limited.api)).status);
    statuses.push((await studio()).status);
  }
  assert.deepEqual(statuses, Array(20).fill(200));
  const refused = await studio();
  assert.equal(refused.status, 429);
  assert.equal((await settingsUpload(cookie, small, limited.api)).status, 429);
});

// Fix round 1: a cut that fails under load stores what it has, the draft says which files exist,
// and the fallback is logged as Settings logs it, with the page id only.
async function userAndPage(handle) {
  const { rows } = await database.pool.query(
    'SELECT id, user_id FROM profiles WHERE handle_lower = $1',
    [handle],
  );
  return { profileId: rows[0].id, userId: rows[0].user_id };
}
function controllerWith(warnings, { renditionsOf, framingOf } = {}) {
  return new StudioController(
    { db: database.db },
    {},
    { revalidate: () => assert.fail('a draft write never revalidates') },
    null,
    null,
    async () => assert.fail('a draft write never announces a change'),
    renditionsOf,
    framingOf,
    { warn: (entry) => warnings.push(entry), info() {}, error() {} },
  );
}
const asRequest = (body, query = {}) =>
  Object.assign(Readable.from([body]), {
    headers: {
      'content-type': 'image/jpeg',
      'content-length': String(body.length),
    },
    query,
  });
const timedOut = async () => {
  throw Object.assign(new Error('Processing timeout'), { code: 'ETIMEDOUT' });
};
const FRAMES = {
  frames: '1',
  wide: '0,0.3214,1,0.3571',
  tall: '0.2,0,0.6,1',
};

test('a cut whose copies time out stores the band alone, says so, and warns', async () => {
  const { cookie, handle } = await livePage();
  const { profileId, userId } = await userAndPage(handle);
  const warnings = [];
  const { data, meta } = await controllerWith(warnings, {
    renditionsOf: timedOut,
  }).uploadCover({ userId }, asRequest(await picture()));
  assert.deepEqual(meta, { framed: false });
  assert.deepEqual(data.draftCover.widths, []);
  assert.deepEqual(data.draftCover.tallWidths, []);
  assert.deepEqual(warnings, [
    { event: 'cover.renditions_failed', profileId, source: 'studio' },
  ]);
  const { version } = data.draftCover;
  assert.equal((await draftFile(cookie, version, 'band')).status, 200);
  assert.equal((await draftFile(cookie, version, 'wide-640')).status, 404);
});

test('a framed cut whose wide copies time out keeps the tall crops and warns', async () => {
  const { handle } = await livePage();
  const { profileId, userId } = await userAndPage(handle);
  const warnings = [];
  const { data, meta } = await controllerWith(warnings, {
    renditionsOf: timedOut,
  }).uploadCover({ userId }, asRequest(await picture(), FRAMES));
  assert.deepEqual(meta, { framed: true });
  assert.deepEqual(data.draftCover.widths, []);
  assert.deepEqual(data.draftCover.tallWidths, [480, 720, 960]);
  assert.deepEqual(warnings, [
    { event: 'cover.renditions_failed', profileId, source: 'studio' },
  ]);
});

test('a framed cut that times out falls back to the automatic crop and warns', async () => {
  const { handle } = await livePage();
  const { profileId, userId } = await userAndPage(handle);
  const warnings = [];
  const { data, meta } = await controllerWith(warnings, {
    framingOf: (upload, frames) =>
      framedCoverOf(upload, frames, () => ({
        timeout: () => ({
          extract: () => ({
            resize: () => ({
              webp: () => ({ toBuffer: timedOut }),
            }),
          }),
        }),
      })),
  }).uploadCover({ userId }, asRequest(await picture(), FRAMES));
  assert.deepEqual(meta, { framed: false });
  assert.equal(data.draftCover.phoneFramed, false);
  assert.deepEqual(data.draftCover.widths, [640, 1080, 1600]);
  assert.deepEqual(data.draftCover.tallWidths, [480]);
  assert.deepEqual(warnings, [
    { event: 'cover.framing_failed', profileId, source: 'studio' },
  ]);
});
