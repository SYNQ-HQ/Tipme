import type { DeviceSignals } from '@tipme/contracts';

/**
 * What the device script reads (spec 2026-12-08-referral-links-design §5): only what a browser
 * gives without a permission prompt. Never the address. It never throws: a missing or blocked
 * part just leaves its field out, and the server decides whether what is left is enough.
 *
 * The values go in request bodies, never in an address, and are not logged anywhere.
 */

/** The browser's globals, as far as this script reads them (a test hands in its own). */
export type SignalEnv = Record<string, unknown>;

const AUDIO_WAIT_MS = 2000;
const MAX_TEXT = 512;

/** Reads a value that may be missing or whose getter may throw (a hardened browser). */
function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  (typeof value === 'object' || typeof value === 'function') && value !== null
    ? (value as Record<string, unknown>)
    : undefined;

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== ''
    ? value.slice(0, MAX_TEXT)
    : undefined;

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** A short non-cryptographic hash for a browser with no `crypto.subtle` (plain http, old WebViews). */
function fallbackHash(value: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  return (
    (b >>> 0).toString(16).padStart(8, '0') +
    (a >>> 0).toString(16).padStart(8, '0')
  );
}

async function hashOf(env: SignalEnv, value: string): Promise<string> {
  const subtle = attempt(() => asRecord(asRecord(env['crypto'])?.['subtle']));
  const digest = subtle?.['digest'];
  if (typeof digest === 'function') {
    try {
      const bytes = (await digest.call(
        subtle,
        'SHA-256',
        new TextEncoder().encode(value),
      )) as ArrayBuffer;
      return Array.from(new Uint8Array(bytes), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
    } catch {
      // Falls through to the plain hash.
    }
  }
  return fallbackHash(value);
}

function newCanvas(env: SignalEnv): Record<string, unknown> | undefined {
  const document = asRecord(env['document']);
  const create = document?.['createElement'];
  if (typeof create !== 'function') return undefined;
  return asRecord(create.call(document, 'canvas'));
}

/** What a canvas draws is slightly different on each graphics stack. */
function canvasText(env: SignalEnv): string | undefined {
  const canvas = newCanvas(env);
  const getContext = canvas?.['getContext'];
  if (!canvas || typeof getContext !== 'function') return undefined;
  canvas['width'] = 240;
  canvas['height'] = 60;
  const context = asRecord(getContext.call(canvas, '2d'));
  if (!context) return undefined;
  const call = (name: string, ...args: unknown[]) => {
    const method = context[name];
    if (typeof method === 'function') method.apply(context, args);
  };
  context['textBaseline'] = 'top';
  context['font'] = "16px 'Arial'";
  context['fillStyle'] = '#f60';
  call('fillRect', 100, 1, 62, 20);
  context['fillStyle'] = '#7a32f9';
  call('fillText', 'TipMe, 0123 ₦ \u{1F49C} Cwm fjordbank', 2, 15);
  context['fillStyle'] = 'rgba(102, 204, 0, 0.7)';
  call('fillText', 'TipMe, 0123 ₦ \u{1F49C} Cwm fjordbank', 4, 17);
  call('beginPath');
  call('arc', 50, 30, 20, 0, Math.PI * 2, true);
  call('fill');
  const toDataURL = canvas['toDataURL'];
  return typeof toDataURL === 'function'
    ? text(toDataURL.call(canvas))
    : undefined;
}

/** The graphics card and driver the page is drawn with. */
function webglText(env: SignalEnv): string | undefined {
  const canvas = newCanvas(env);
  const getContext = canvas?.['getContext'];
  if (!canvas || typeof getContext !== 'function') return undefined;
  const gl = asRecord(
    getContext.call(canvas, 'webgl') ??
      getContext.call(canvas, 'experimental-webgl'),
  );
  const parameter = gl?.['getParameter'];
  if (!gl || typeof parameter !== 'function') return undefined;
  const read = (what: unknown) =>
    attempt(() => String(parameter.call(gl, what)));
  const extension = attempt(() => {
    const get = gl['getExtension'];
    return typeof get === 'function'
      ? asRecord(get.call(gl, 'WEBGL_debug_renderer_info'))
      : undefined;
  });
  const parts = [
    extension ? read(extension['UNMASKED_VENDOR_WEBGL']) : undefined,
    extension ? read(extension['UNMASKED_RENDERER_WEBGL']) : undefined,
    ...[
      'VENDOR',
      'RENDERER',
      'VERSION',
      'SHADING_LANGUAGE_VERSION',
      'MAX_TEXTURE_SIZE',
      'MAX_VERTEX_ATTRIBS',
    ].map((name) => read(gl[name])),
  ];
  const found = parts.filter(
    (part) => part !== undefined && part !== 'undefined',
  );
  return found.length > 0 ? found.join('|') : undefined;
}

/** A fixed tone through a compressor, rendered offline (no sound, no prompt): sums differ by audio stack. */
async function audioText(env: SignalEnv): Promise<string | undefined> {
  const Context =
    env['OfflineAudioContext'] ?? env['webkitOfflineAudioContext'];
  if (typeof Context !== 'function') return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const context = new (
      Context as new (
        channels: number,
        length: number,
        rate: number,
      ) => Record<string, unknown>
    )(1, 5000, 44100);
    const call = (target: unknown, name: string, ...args: unknown[]) => {
      const owner = asRecord(target);
      const method = owner?.[name];
      return typeof method === 'function'
        ? method.apply(owner, args)
        : undefined;
    };
    const oscillator = asRecord(call(context, 'createOscillator'));
    const compressor = asRecord(call(context, 'createDynamicsCompressor'));
    if (!oscillator || !compressor) return undefined;
    oscillator['type'] = 'triangle';
    const setParam = (
      owner: Record<string, unknown>,
      name: string,
      value: number,
    ) => {
      const param = asRecord(owner[name]);
      if (param) param['value'] = value;
    };
    setParam(oscillator, 'frequency', 10000);
    setParam(compressor, 'threshold', -50);
    setParam(compressor, 'knee', 40);
    setParam(compressor, 'ratio', 12);
    setParam(compressor, 'attack', 0);
    setParam(compressor, 'release', 0.25);
    call(oscillator, 'connect', compressor);
    call(compressor, 'connect', context['destination']);
    call(oscillator, 'start', 0);
    const rendering = call(context, 'startRendering') as
      Promise<unknown> | undefined;
    if (!rendering) return undefined;
    const buffer = await Promise.race([
      rendering,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), AUDIO_WAIT_MS);
      }),
    ]);
    const samples = call(buffer, 'getChannelData', 0);
    if (!samples || typeof (samples as ArrayLike<number>).length !== 'number')
      return undefined;
    const data = samples as ArrayLike<number>;
    let sum = 0;
    for (let i = Math.max(0, data.length - 500); i < data.length; i += 1)
      sum += Math.abs(data[i] ?? 0);
    return sum.toFixed(8);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** A hash of one text signal, or nothing when that signal could not be read. */
async function hashed(
  env: SignalEnv,
  read: () => string | undefined | Promise<string | undefined>,
): Promise<string | undefined> {
  try {
    const value = await read();
    return value === undefined ? undefined : await hashOf(env, value);
  } catch {
    return undefined;
  }
}

/**
 * Every signal the browser gives without a prompt. The server treats a set as usable only with a
 * user agent, screen and timezone plus at least one of the canvas, WebGL or audio hashes.
 */
export async function collectDeviceSignals(
  env: SignalEnv = globalThis as unknown as SignalEnv,
): Promise<DeviceSignals> {
  const navigator = attempt(() => asRecord(env['navigator']));
  const screen = attempt(() => asRecord(env['screen']));
  const [canvasHash, webglHash, audioHash] = await Promise.all([
    hashed(env, () => canvasText(env)),
    hashed(env, () => webglText(env)),
    hashed(env, () => audioText(env)),
  ]);
  const width = attempt(() => count(screen?.['width']));
  const height = attempt(() => count(screen?.['height']));
  const languages = attempt(() => {
    const list = navigator?.['languages'];
    return Array.isArray(list)
      ? list
          .map(text)
          .filter((item): item is string => item !== undefined)
          .slice(0, 20)
      : undefined;
  });
  const zone = attempt(() => {
    const Intl = asRecord(env['Intl']);
    const format = Intl?.['DateTimeFormat'];
    if (typeof format !== 'function') return undefined;
    const formatter = asRecord(format.call(Intl));
    const resolved = formatter?.['resolvedOptions'];
    return typeof resolved === 'function'
      ? text(asRecord(resolved.call(formatter))?.['timeZone'])
      : undefined;
  });
  const candidate: Record<string, unknown> = {
    userAgent: attempt(() => text(navigator?.['userAgent'])),
    platform: attempt(() => text(navigator?.['platform'])),
    screen:
      width !== undefined && height !== undefined
        ? `${width}x${height}`
        : undefined,
    pixelRatio: attempt(() => count(env['devicePixelRatio'])),
    colorDepth: attempt(() => count(screen?.['colorDepth'])),
    timezone: zone,
    languages: languages && languages.length > 0 ? languages : undefined,
    hardwareConcurrency: attempt(() =>
      count(navigator?.['hardwareConcurrency']),
    ),
    deviceMemory: attempt(() => count(navigator?.['deviceMemory'])),
    touchPoints: attempt(() => count(navigator?.['maxTouchPoints'])),
    canvasHash,
    webglHash,
    audioHash,
  };
  return Object.fromEntries(
    Object.entries(candidate).filter(([, value]) => value !== undefined),
  ) as DeviceSignals;
}
