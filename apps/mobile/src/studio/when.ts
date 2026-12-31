// A date and a time as they are typed on a phone. The website's form has the browser's own two fields for
// these; the app has no such field, so the numbers put their own marks between them.

const digits = (typed: string, most: number) =>
  typed.replace(/\D/g, '').slice(0, most);

/** "14022027" → "14/02/2027". */
export function dateTyped(typed: string): string {
  const d = digits(typed, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
}
/** "14/02/2027" → "2027-02-14"; null for anything that isn't a day there is. */
export function dateOf(shown: string): string | null {
  const [, d, m, y] = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(shown) ?? [];
  if (!d || !m || !y) return null;
  const at = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  const iso = `${y}-${m}-${d}`;
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === iso
    ? iso
    : null;
}
/** "2027-02-14" → "14/02/2027". */
export const dateShown = (iso: string): string =>
  iso.split('-').reverse().join('/');
/** "Sunday 14 February 2027", said back so a slip shows. */
export const dateInWords = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));

/** "1830" → "18:30". */
export function timeTyped(typed: string): string {
  const d = digits(typed, 4);
  return [d.slice(0, 2), d.slice(2)].filter(Boolean).join(':');
}
export const isTime = (shown: string): boolean =>
  /^([01]\d|2[0-3]):[0-5]\d$/.test(shown);
