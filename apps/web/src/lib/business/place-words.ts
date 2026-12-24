import { lagosDay, newsDay } from '../redesign-extras.ts';

/** When this browser last paid the person a tip here: "You tipped them on 14 December". */
export function lastTippedLine(at: string | null, now: Date): string {
  const time = at ? new Date(at) : null;
  if (!time || Number.isNaN(time.getTime())) return 'You tipped them before';
  const day = newsDay(lagosDay(time), now);
  return day === 'Today'
    ? 'You tipped them today'
    : `You tipped them on ${day}`;
}
