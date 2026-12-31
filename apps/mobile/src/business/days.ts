import { dayKey } from '@/lib/lagos-time';
import { plainDay } from '@/lib/referral-dates';

const DAY = 86_400_000;

/** The Lagos day of a note, as people say it: Today, Yesterday, 28 Dec, and the year once it is another one. */
export function noteDay(date: string, now = Date.now()): string {
  const today = dayKey(new Date(now).toISOString());
  const ago = Math.round((Date.parse(today) - Date.parse(date)) / DAY);
  // A phone's clock a little behind the server's still says Today.
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  const said = plainDay(date);
  return date.slice(0, 4) === today.slice(0, 4)
    ? said.replace(/ \d{4}$/, '')
    : said;
}

/** 4 January: a day so near that its year goes without saying. */
export const soonDay = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Lagos',
  });
