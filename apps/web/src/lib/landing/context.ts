// The visitor's time of day, local currency and special date, resolved the same way in the head
// script (head-script.ts) and here. `?hour=`, `?cur=` and `?date=` override for previews.

export type Period = 'morning' | 'afternoon' | 'evening' | 'night';
export type Cur = 'NGN' | 'USD' | 'EUR' | 'GBP';
export type Special = 'festive' | 'valentine' | 'independence' | null;

export interface TmContext {
  period: Period;
  local: Cur;
  sym: string;
  special: Special;
}

const SYMBOLS: Record<Cur, string> = {
  NGN: '₦',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export function resolveContext(i: {
  now: Date;
  search: string;
  timeZone: string;
  language: string;
}): TmContext {
  const q = new URLSearchParams(i.search);
  let hr = i.now.getHours();
  if (q.has('hour')) hr = Number(q.get('hour')) || 0;
  const period: Period =
    hr >= 5 && hr < 12
      ? 'morning'
      : hr >= 12 && hr < 17
        ? 'afternoon'
        : hr >= 17 && hr < 21
          ? 'evening'
          : 'night';

  const tz = i.timeZone;
  const lang = i.language.toLowerCase();
  let local = 'NGN';
  if (/^Africa\/Lagos/.test(tz)) local = 'NGN';
  else if (tz === 'Europe/London' || lang === 'en-gb') local = 'GBP';
  else if (/^America\//.test(tz) || lang === 'en-us') local = 'USD';
  else if (/^Europe\//.test(tz)) local = 'EUR';
  if (q.has('cur')) local = (q.get('cur') ?? '').toUpperCase();
  if (!/^(NGN|USD|EUR|GBP)$/.test(local)) local = 'NGN';

  let mo = i.now.getMonth() + 1;
  let dy = i.now.getDate();
  if (q.has('date')) {
    const dd = (q.get('date') ?? '').split('-');
    mo = Number(dd[0]);
    dy = Number(dd[1]);
  }
  let special: Special = null;
  if ((mo === 12 && dy >= 1) || (mo === 1 && dy <= 6)) special = 'festive';
  else if (mo === 2 && dy === 14) special = 'valentine';
  else if (mo === 10 && dy === 1) special = 'independence';
  if (q.get('date') === 'none') special = null;

  return { period, local: local as Cur, sym: SYMBOLS[local as Cur], special };
}
