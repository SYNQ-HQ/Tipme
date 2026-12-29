import { useState } from 'react';
import { STANDARD_TIP_PRESETS_MINOR } from '@tipme/domain';
import { formatNaira } from '@/lib/demo-amount';

export type Place = 'counter' | 'stream' | 'post';

export const MEET_PLACES: { value: Place; label: string }[] = [
  { value: 'counter', label: 'On a counter' },
  { value: 'stream', label: 'On stream' },
  { value: 'post', label: 'In a post' },
];

/** Made-up supporters and notes, labelled as examples on the page. */
const pool: Record<Place, { who: string; note: string }[]> = {
  counter: [
    { who: 'Tolu', note: 'Cleanest fade in Lagos.' },
    { who: 'Bisi', note: 'Thank you for squeezing me in.' },
  ],
  stream: [
    { who: 'nightowl', note: 'That last round was unreal.' },
    { who: 'Kemi', note: 'Staying up was worth it.' },
  ],
  post: [
    { who: 'Seun', note: 'Your Friday edit made my week.' },
    { who: 'Amara', note: 'Keep making these.' },
  ],
};

// The smallest standard amount: the one the demo "tip" sends.
const [TIP] = STANDARD_TIP_PRESETS_MINOR;
export const TIP_TEXT = formatNaira(Number(TIP));

interface Slip {
  id: number;
  who: string;
  note: string;
}

/**
 * The For creators example: a place, and a made-up supporter whose note lands when Tip is pressed.
 * Drawn by today's page (WhereYouMeetPeople) and the redesigned one (components/site/site-meet).
 */
export function useMeetPeople() {
  const [place, setPlace] = useState<Place>('counter');
  const [slips, setSlips] = useState<Slip[]>([]);
  const [sent, setSent] = useState(0);

  const choose = (next: Place) => {
    setPlace(next);
    setSlips([]);
    setSent(0);
  };
  const tip = () => {
    const choices = pool[place];
    const pick = choices[sent % choices.length];
    if (!pick) return;
    setSlips((current) => [{ id: sent, ...pick }, ...current].slice(0, 2));
    setSent(sent + 1);
  };

  return { place, slips, choose, tip };
}
