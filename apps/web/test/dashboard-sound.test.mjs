import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createSoundPlayer,
  readSoundOn,
  SOUND_KEY,
  SOUND_RECIPES,
  writeSoundOn,
} from '../src/lib/dashboard-sound.ts';

// The poster dashboard's interface sounds (plan 2026-12-12-dashboard-home-fidelity, Task 3;
// tipme-dashboard MOTION §8): off by default, never before a gesture, every peak under 0.32 gain.

test('sound is off until turned on', () => {
  assert.equal(SOUND_KEY, 'tm-dp-sound');
  assert.equal(readSoundOn({ getItem: () => null }), false);
  assert.equal(readSoundOn({ getItem: () => '1' }), true);
  assert.equal(readSoundOn({ getItem: () => '0' }), false);
  assert.equal(
    readSoundOn({
      getItem: () => {
        throw new Error('blocked');
      },
    }),
    false,
  );
  assert.equal(readSoundOn(null), false);
  const saved = new Map();
  const storage = {
    getItem: (k) => saved.get(k) ?? null,
    setItem: (k, v) => saved.set(k, v),
    removeItem: (k) => saved.delete(k),
  };
  writeSoundOn(storage, true);
  assert.equal(readSoundOn(storage), true);
  writeSoundOn(storage, false);
  assert.equal(readSoundOn(storage), false);
});

test('every recipe stays under 0.32 gain', () => {
  const vols = Object.values(SOUND_RECIPES).flatMap((r) => [
    ...r.tones.map((t) => t.vol),
    ...(r.noise ? [r.noise.vol] : []),
  ]);
  assert.ok(vols.length >= 4);
  assert.ok(Math.max(...vols) <= 0.32);
});

/** A context that records what it was asked to make. */
function fakeContext(log) {
  const param = () => ({
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  const node = () => ({ connect() {} });
  return {
    currentTime: 0,
    sampleRate: 8000,
    state: 'running',
    destination: node(),
    resume: async () => undefined,
    createOscillator() {
      log.oscillators += 1;
      return {
        ...node(),
        type: 'sine',
        frequency: param(),
        start() {},
        stop() {},
      };
    },
    createGain: () => ({ ...node(), gain: param() }),
    createBuffer: (_c, n) => ({ getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => ({ ...node(), buffer: null, start() {} }),
    createBiquadFilter: () => ({
      ...node(),
      type: 'bandpass',
      frequency: param(),
    }),
  };
}

test('no audio context while off or before a gesture', () => {
  let made = 0;
  const log = { oscillators: 0 };
  const makeContext = () => {
    made += 1;
    return fakeContext(log);
  };
  const off = createSoundPlayer({
    isOn: () => false,
    makeContext,
    now: () => 0,
  });
  off.play('tap');
  off.unlock();
  off.play('tap');
  assert.equal(made, 0, 'off: no context');

  const on = createSoundPlayer({ isOn: () => true, makeContext, now: () => 0 });
  on.play('tap');
  assert.equal(made, 0, 'no gesture yet: no context');
  on.unlock();
  on.play('tap');
  assert.equal(made, 1);
  assert.equal(log.oscillators, 1);
});

test('coin is throttled to one per 70 ms', () => {
  const log = { oscillators: 0 };
  const times = [0, 30, 80];
  const player = createSoundPlayer({
    isOn: () => true,
    makeContext: () => fakeContext(log),
    now: () => times.shift() ?? 1000,
  });
  player.unlock();
  player.play('coin');
  player.play('coin');
  player.play('coin');
  const perCoin = SOUND_RECIPES.coin.tones.length;
  assert.equal(log.oscillators / perCoin, 2);
});

test('the admin’s slammed stamp has the reference’s thud (admin.html: 120 Hz falling to 42 Hz)', () => {
  assert.deepEqual(SOUND_RECIPES.thud, {
    tones: [{ f: 120, dur: 0.22, type: 'sine', vol: 0.3, to: 42 }],
  });
});
