import type { GivingAuditRow } from '@tipme/contracts';
import { dayKey, longDateOf, timeOf } from '@/lib/lagos-time';

/** The changes under Today, this month's name, and Earlier, newest first as the API sends them. */
export function logStretches(
  rows: readonly GivingAuditRow[],
  /** The Lagos day it is. */
  today: string,
): { title: string; rows: { row: GivingAuditRow; small: string }[] }[] {
  const month = longDateOf(`${today}T12:00:00.000Z`).split(' ')[1]!;
  const found = new Map<string, { row: GivingAuditRow; small: string }[]>();
  for (const row of rows) {
    const day = dayKey(row.at);
    const title =
      day === today
        ? 'Today'
        : day.slice(0, 7) === today.slice(0, 7)
          ? month
          : 'Earlier';
    const full = longDateOf(row.at);
    const when =
      day === today
        ? timeOf(row.at)
        : // Its year only once it is another one.
          day.slice(0, 4) === today.slice(0, 4)
          ? full.slice(0, -5)
          : full;
    const who = row.you ? 'You' : (row.actor ?? 'TipMe');
    found.set(title, [
      ...(found.get(title) ?? []),
      { row, small: `${who}, ${when}` },
    ]);
  }
  return [...found].map(([title, its]) => ({ title, rows: its }));
}
