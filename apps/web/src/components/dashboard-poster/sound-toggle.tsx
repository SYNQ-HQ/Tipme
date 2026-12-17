'use client';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  createSoundPlayer,
  readSoundOn,
  writeSoundOn,
  type AudioContextLike,
  type SoundName,
} from '@/lib/dashboard-sound';
import { NavIcon } from './nav-icons';
import { hintDone } from './hints';

// The poster frame's speaker toggle and the one sound player behind it (tipme-dashboard MOTION §8).

const listeners = new Set<() => void>();
const storage = () => (typeof window === 'undefined' ? null : localStorage);
const isOn = () => readSoundOn(storage());

const player = createSoundPlayer({
  isOn,
  makeContext: () => {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    return new Ctor() as unknown as AudioContextLike;
  },
  now: () => performance.now(),
});

let gestureWatched = false;
/** The first press or key anywhere unlocks audio (browsers refuse it before a gesture). */
function watchForGesture() {
  if (gestureWatched || typeof window === 'undefined') return;
  gestureWatched = true;
  const unlock = () => {
    player.unlock();
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}

/** Plays one of the interface sounds, if the person turned sound on. */
export function playSound(name: SoundName) {
  player.play(name);
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useSoundOn(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, isOn, () => false);
  useEffect(watchForGesture, []);
  const set = useCallback((next: boolean) => {
    writeSoundOn(storage(), next);
    listeners.forEach((listener) => listener());
  }, []);
  return [on, set];
}

export function SoundToggle() {
  const [on, setOn] = useSoundOn();
  return (
    <button
      type="button"
      className="dps-icon"
      aria-label="Sound"
      aria-pressed={on}
      data-sound-toggle=""
      onClick={() => {
        hintDone('H11');
        setOn(!on);
        // As the reference: a coin when it comes on, so the person hears it work.
        if (!on) playSound('coin');
      }}
    >
      <NavIcon name={on ? 'sound' : 'soundOff'} />
    </button>
  );
}
