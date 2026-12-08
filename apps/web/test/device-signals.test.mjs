import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deviceSignalsSchema } from '@tipme/contracts';
import { collectDeviceSignals } from '../src/lib/device-signals.ts';

const SCHEMA_KEYS = [
  'userAgent',
  'platform',
  'screen',
  'pixelRatio',
  'colorDepth',
  'timezone',
  'languages',
  'hardwareConcurrency',
  'deviceMemory',
  'touchPoints',
  'canvasHash',
  'webglHash',
  'audioHash',
];

function fakeGl() {
  const values = {
    VENDOR: 'Vendor X',
    RENDERER: 'Renderer Y',
    VERSION: 'WebGL 1.0',
    SHADING_LANGUAGE_VERSION: 'GLSL 1.0',
    MAX_TEXTURE_SIZE: 16384,
    MAX_VERTEX_ATTRIBS: 16,
  };
  const gl = {
    getExtension: (name) =>
      name === 'WEBGL_debug_renderer_info'
        ? { UNMASKED_VENDOR_WEBGL: 'uv', UNMASKED_RENDERER_WEBGL: 'ur' }
        : null,
    getParameter: (what) =>
      what === 'uv'
        ? 'Unmasked Vendor'
        : what === 'ur'
          ? 'Unmasked Renderer'
          : values[what],
  };
  for (const key of Object.keys(values)) gl[key] = key;
  return gl;
}

function fakeEnv(overrides = {}) {
  const canvas = {
    width: 0,
    height: 0,
    getContext: (kind) =>
      kind === '2d'
        ? new Proxy({}, { get: () => () => undefined, set: () => true })
        : fakeGl(),
    toDataURL: () => 'data:image/png;base64,AAAA',
  };
  class OfflineAudioContext {
    destination = {};
    createOscillator() {
      return { type: '', frequency: { value: 0 }, connect() {}, start() {} };
    }
    createDynamicsCompressor() {
      const param = { value: 0 };
      return {
        threshold: param,
        knee: param,
        ratio: param,
        attack: param,
        release: param,
        connect() {},
      };
    }
    async startRendering() {
      return {
        getChannelData: () =>
          Float32Array.from({ length: 5000 }, (_, i) => i / 5000),
      };
    }
  }
  return {
    navigator: {
      userAgent: 'Mozilla/5.0 Test',
      platform: 'TestOS',
      languages: ['en-NG', 'en'],
      hardwareConcurrency: 8,
      deviceMemory: 4,
      maxTouchPoints: 5,
    },
    screen: { width: 390, height: 844, colorDepth: 24 },
    devicePixelRatio: 3,
    Intl: {
      DateTimeFormat: () => ({
        resolvedOptions: () => ({ timeZone: 'Africa/Lagos' }),
      }),
    },
    document: { createElement: () => canvas },
    OfflineAudioContext,
    crypto: globalThis.crypto,
    ...overrides,
  };
}

test('signals hold only keys the API schema allows, and the schema accepts them', async () => {
  const signals = await collectDeviceSignals(fakeEnv());
  for (const key of Object.keys(signals))
    assert.ok(SCHEMA_KEYS.includes(key), key);
  assert.equal(deviceSignalsSchema.safeParse(signals).success, true);
  assert.equal(signals.userAgent, 'Mozilla/5.0 Test');
  assert.equal(signals.screen, '390x844');
  assert.equal(signals.timezone, 'Africa/Lagos');
  assert.equal(signals.pixelRatio, 3);
  assert.equal(signals.touchPoints, 5);
  assert.deepEqual(signals.languages, ['en-NG', 'en']);
  for (const key of ['canvasHash', 'webglHash', 'audioHash'])
    assert.match(signals[key], /^[0-9a-f]{16,64}$/, key);
});

test('a missing or broken WebGL only drops the WebGL hash', async () => {
  for (const break_ of [
    {
      getContext: (kind) =>
        kind === '2d'
          ? new Proxy({}, { get: () => () => undefined, set: () => true })
          : null,
    },
    {
      getContext: (kind) => {
        if (kind === '2d')
          return new Proxy({}, { get: () => () => undefined, set: () => true });
        throw new Error('WebGL disabled');
      },
    },
  ]) {
    const env = fakeEnv();
    const canvas = env.document.createElement();
    Object.assign(canvas, break_);
    const signals = await collectDeviceSignals(env);
    assert.equal('webglHash' in signals, false);
    assert.equal(typeof signals.canvasHash, 'string');
    assert.equal(typeof signals.audioHash, 'string');
    assert.equal(signals.userAgent, 'Mozilla/5.0 Test');
  }
});

test('without audio, canvas or crypto the rest still comes back', async () => {
  const noAudio = await collectDeviceSignals(
    fakeEnv({ OfflineAudioContext: undefined }),
  );
  assert.equal('audioHash' in noAudio, false);
  const noSubtle = await collectDeviceSignals(fakeEnv({ crypto: {} }));
  assert.match(noSubtle.canvasHash, /^[0-9a-f]+$/);
});

test('it never throws, however broken the browser is, and drops missing fields', async () => {
  assert.deepEqual(await collectDeviceSignals({}), {});
  const hostile = new Proxy(
    {},
    {
      get() {
        throw new Error('blocked');
      },
    },
  );
  assert.deepEqual(
    await collectDeviceSignals({
      navigator: hostile,
      screen: hostile,
      document: hostile,
      Intl: hostile,
      OfflineAudioContext: function () {
        throw new Error('no');
      },
      crypto: hostile,
      get devicePixelRatio() {
        throw new Error('no');
      },
    }),
    {},
  );
  const partial = await collectDeviceSignals(
    fakeEnv({
      navigator: {
        userAgent: '   ',
        languages: 'en',
        hardwareConcurrency: NaN,
      },
    }),
  );
  for (const key of ['userAgent', 'languages', 'hardwareConcurrency'])
    assert.equal(key in partial, false, key);
});

test('a hung audio render does not hold the page up', async () => {
  class Hung {
    destination = {};
    createOscillator() {
      return { frequency: {}, connect() {}, start() {} };
    }
    createDynamicsCompressor() {
      const param = {};
      return {
        threshold: param,
        knee: param,
        ratio: param,
        attack: param,
        release: param,
        connect() {},
      };
    }
    startRendering() {
      return new Promise(() => {});
    }
  }
  const started = Date.now();
  const signals = await collectDeviceSignals(
    fakeEnv({ OfflineAudioContext: Hung }),
  );
  assert.ok(Date.now() - started < 4000);
  assert.equal('audioHash' in signals, false);
});

test('the same browser gives the same signals twice', async () => {
  assert.deepEqual(
    await collectDeviceSignals(fakeEnv()),
    await collectDeviceSignals(fakeEnv()),
  );
});
