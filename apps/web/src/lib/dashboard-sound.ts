// The poster dashboard's interface sounds (plan 2026-12-12-dashboard-home-fidelity, Task 3), ported
// from the tipme-dashboard skill (MOTION §8): synthesised with Web Audio, no files. Off by default
// (Flag F8), remembered, never before a gesture, every peak under 0.32 gain. Relative imports only:
// node --test reads this file.

export const SOUND_KEY = 'tm-dp-sound';

export type SoundName = 'tap' | 'coin' | 'whoosh' | 'thud' | 'kaching';

type Tone = {
  /** Frequency in Hz; `spread` adds up to that many more at random (the coin's chime). */
  f: number;
  spread?: number;
  dur: number;
  type: OscillatorType;
  vol: number;
  /** Seconds after now. */
  at?: number;
  /** A frequency to glide to. */
  to?: number;
};
type Noise = { dur: number; vol: number; f0: number; f1: number };

export const SOUND_RECIPES: Record<
  SoundName,
  { tones: Tone[]; noise?: Noise }
> = {
  tap: { tones: [{ f: 740, dur: 0.05, type: 'triangle', vol: 0.04 }] },
  coin: {
    tones: [
      { f: 1500, spread: 500, dur: 0.09, type: 'sine', vol: 0.05 },
      { f: 2300, spread: 400, dur: 0.14, type: 'sine', vol: 0.035, at: 0.03 },
    ],
  },
  whoosh: { tones: [], noise: { dur: 0.32, vol: 0.1, f0: 300, f1: 2400 } },
  // A withdrawal that didn't go through.
  thud: { tones: [{ f: 120, to: 42, dur: 0.22, type: 'sine', vol: 0.3 }] },
  // Money landed: the thud, four rising triangles 70 ms apart, a ring and a short high noise.
  kaching: {
    tones: [
      { f: 120, to: 40, dur: 0.25, type: 'sine', vol: 0.32 },
      { f: 1047, dur: 0.16, type: 'triangle', vol: 0.07, at: 0.05 },
      { f: 1319, dur: 0.16, type: 'triangle', vol: 0.07, at: 0.12 },
      { f: 1568, dur: 0.16, type: 'triangle', vol: 0.07, at: 0.19 },
      { f: 2093, dur: 0.16, type: 'triangle', vol: 0.07, at: 0.26 },
      { f: 2637, dur: 0.5, type: 'sine', vol: 0.06, at: 0.36 },
    ],
    noise: { dur: 0.18, vol: 0.05, f0: 5000, f1: 9000 },
  },
};

const COIN_GAP_MS = 70;

export function readSoundOn(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return storage?.getItem(SOUND_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeSoundOn(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null,
  on: boolean,
): void {
  try {
    if (on) storage?.setItem(SOUND_KEY, '1');
    else storage?.removeItem(SOUND_KEY);
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
}

type Param = {
  setValueAtTime(value: number, at: number): unknown;
  exponentialRampToValueAtTime(value: number, at: number): unknown;
};
type Node = { connect(to: unknown): unknown };

/** The part of an AudioContext the sounds use. */
export type AudioContextLike = {
  currentTime: number;
  sampleRate: number;
  state: string;
  destination: unknown;
  resume(): Promise<void>;
  createOscillator(): Node & {
    type: OscillatorType;
    frequency: Param;
    start(at: number): void;
    stop(at: number): void;
  };
  createGain(): Node & { gain: Param };
  createBuffer(
    channels: number,
    length: number,
    rate: number,
  ): { getChannelData(channel: number): Float32Array };
  createBufferSource(): Node & {
    buffer: unknown;
    start(at: number): void;
  };
  createBiquadFilter(): Node & { type: BiquadFilterType; frequency: Param };
};

function tone(ac: AudioContextLike, t: Tone) {
  const at = ac.currentTime + (t.at ?? 0);
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = t.type;
  o.frequency.setValueAtTime(t.f + Math.random() * (t.spread ?? 0), at);
  if (t.to) o.frequency.exponentialRampToValueAtTime(t.to, at + t.dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(t.vol, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + t.dur);
  o.connect(g);
  g.connect(ac.destination);
  o.start(at);
  o.stop(at + t.dur + 0.02);
}

function noise(ac: AudioContextLike, n: Noise) {
  const length = Math.round(ac.sampleRate * n.dur);
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  const source = ac.createBufferSource();
  const filter = ac.createBiquadFilter();
  const g = ac.createGain();
  const at = ac.currentTime;
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(n.f0, at);
  filter.frequency.exponentialRampToValueAtTime(n.f1, at + n.dur);
  g.gain.setValueAtTime(n.vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + n.dur);
  source.connect(filter);
  filter.connect(g);
  g.connect(ac.destination);
  source.start(at);
}

/**
 * Plays the recipes. The context is made only once sound is on and a gesture has unlocked it
 * (`unlock()` from the first pointerdown or keydown), so nothing plays, or asks for audio, before.
 */
export function createSoundPlayer(o: {
  isOn: () => boolean;
  makeContext: () => AudioContextLike;
  now: () => number;
}): { play(name: SoundName): void; unlock(): void } {
  let unlocked = false;
  let ac: AudioContextLike | null = null;
  let lastCoin = -Infinity;
  return {
    unlock() {
      unlocked = true;
    },
    play(name) {
      if (!unlocked || !o.isOn()) return;
      if (name === 'coin') {
        const now = o.now();
        if (now - lastCoin < COIN_GAP_MS) return;
        lastCoin = now;
      }
      try {
        ac ??= o.makeContext();
        if (ac.state === 'suspended') void ac.resume();
        if (ac.state !== 'running' && name !== 'tap') return;
        const recipe = SOUND_RECIPES[name];
        for (const t of recipe.tones) tone(ac, t);
        if (recipe.noise) noise(ac, recipe.noise);
      } catch {
        // No audio here: everything else is unchanged.
      }
    },
  };
}
