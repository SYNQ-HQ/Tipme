// The 3D hero's lighting per time of day (DESIGN section 5) and the special-date overrides.
// Colours are hex strings; `ki` and `ri` are the key and rim light intensities, `amb` the ambient
// intensity and `exp` the tone-mapping exposure.
import type { Period, Special } from './context.ts';

export interface HeroLight {
  key: string;
  ki: number;
  amb: number;
  rim: string;
  ri: number;
  exp: number;
}

export const LIGHT: Record<Period, HeroLight> = {
  morning: {
    key: '#ffffff',
    ki: 2.3,
    amb: 0.42,
    rim: '#bfe6ff',
    ri: 0.8,
    exp: 1.05,
  },
  afternoon: {
    key: '#ffd7a1',
    ki: 2.7,
    amb: 0.36,
    rim: '#ffb36b',
    ri: 1.1,
    exp: 1.08,
  },
  evening: {
    key: '#ffd0ee',
    ki: 2.1,
    amb: 0.3,
    rim: '#ff5fd2',
    ri: 2.2,
    exp: 1.0,
  },
  night: {
    key: '#c9b8ff',
    ki: 1.7,
    amb: 0.22,
    rim: '#7a32f9',
    ri: 3.0,
    exp: 0.95,
  },
};

/** The light for a period, with the festive / valentine rim override applied. */
export function lightFor(period: Period, special: Special): HeroLight {
  const base = LIGHT[period] ?? LIGHT.afternoon;
  if (special === 'festive') return { ...base, rim: '#ffc46b', ri: 2.6 };
  if (special === 'valentine') return { ...base, rim: '#ff5fd2', ri: 2.8 };
  return base;
}
