/**
 * The lower half of the poster Home (plan 2026-12-12-dashboard-home-fidelity, Tasks 10–12): the
 * pure parts of "Your numbers.", "Your tips." and the moments card, after the skill's reference
 * (reference/every-screen.html, SCREENS.home). Imported by `node --test`, so relative imports only.
 */

import { ACTIVITY_STATE_TEXT } from './activity-words.ts';

const ZONE = 'Africa/Lagos';

/**
 * Whether Home shows "Your numbers." and "Your tips.": always but on the first day. A page reset
 * with tips still has its numbers (must-fix 1); the reset steps show above them.
 */
export function showNumbers(setup: 'reset' | 'first-day' | 'none'): boolean {
  return setup !== 'first-day';
}

/** 2026-12-11: the Lagos calendar day of an instant. */
const lagosDay = (at: Date) =>
  at.toLocaleDateString('en-CA', { timeZone: ZONE });

/** Whole days between two YYYY-MM-DD dates (b − a). */
const daysBetween = (a: string, b: string) =>
  Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
  );

export interface DayBar {
  label: string;
  minor: string;
  /** The bar's height, 0.02 (a sliver) to 1. */
  scale: number;
  /** The highest bar, purple: only one, and only when it is above nothing. */
  best: boolean;
  /** A second fact beside the amount in the tip and the name ("12 tips"): Earnings' bars have one. */
  sub?: string;
  /** The bar's full name for a screen reader, when the short label is not enough. */
  name?: string;
  /** What the tip and the name say instead of the amount: Earnings' counts of tips by weekday. */
  text?: string;
}

/** What a bar is called: its full name, always with the words under it, for voice control. */
export const barName = ({ label, name }: DayBar) =>
  !name || name.includes(label) ? (name ?? label) : `${label}, ${name}`;

/**
 * The reference's bars(): one per day, labelled with the short weekday ("Mon"), "Today" for today
 * in Lagos; the height against the week's highest, at least a sliver; the first highest is the best.
 */
export function dayBars(
  days: readonly { date: string; netMinor: string }[],
  now: Date,
): DayBar[] {
  const values = days.map((day) => Math.max(0, Number(day.netMinor) || 0));
  const max = Math.max(1, ...values);
  const top = Math.max(0, ...values);
  const bestAt = top > 0 ? values.indexOf(top) : -1;
  const today = lagosDay(now);
  return days.map((day, i) => ({
    label:
      day.date === today
        ? 'Today'
        : new Date(`${day.date}T12:00:00Z`).toLocaleDateString('en-GB', {
            weekday: 'short',
            timeZone: ZONE,
          }),
    minor: day.netMinor,
    scale: Math.max(0.02, (values[i] ?? 0) / max),
    best: i === bestAt,
  }));
}

/** The words for an activity row's state: the Tips list's own (lib/activity-words.ts). */
export const STATE_TEXT = ACTIVITY_STATE_TEXT;

export type TagTone = 'ok' | 'warn' | 'bad' | 'k';

/**
 * A tip row's tag (reference statusTag()): done in green, waiting in amber with a blinking dot,
 * failed in red. A tip still being confirmed says "Checking", as the reference does.
 */
export function rowTag(row: { kind: 'tip' | 'withdrawal'; state: string }): {
  text: string;
  tone: TagTone;
} {
  const text = STATE_TEXT[row.state] ?? row.state;
  if (row.kind === 'tip' && row.state === 'confirming')
    return { text: 'Checking', tone: 'warn' };
  if (row.state === 'paid' || row.state === 'sent') return { text, tone: 'ok' };
  if (
    ['confirming', 'requested', 'processing', 'in_review'].includes(row.state)
  )
    return { text, tone: 'warn' };
  if (row.state === 'failed' || row.state === 'reversed')
    return { text, tone: 'bad' };
  return { text, tone: 'k' };
}

const time = (at: Date) =>
  at.toLocaleTimeString('en-GB', {
    // Two digits, as the rest of the app's Lagos times (lib/lagos-time.ts): "09:05".
    hour: '2-digit',
    minute: '2-digit',
    timeZone: ZONE,
  });

/**
 * When a row happened, as the reference's when() says it, in Lagos: "Just now", "12 min ago",
 * "Today, 14:05", "Yesterday, 09:30", "5 Dec, 18:20".
 */
export function rowWhen(iso: string, now: Date): string {
  const at = new Date(iso);
  const diff = daysBetween(lagosDay(at), lagosDay(now));
  if (diff <= 0) {
    const minutes = Math.round((now.getTime() - at.getTime()) / 60_000);
    if (minutes < 60) return minutes <= 1 ? 'Just now' : `${minutes} min ago`;
    return `Today, ${time(at)}`;
  }
  if (diff === 1) return `Yesterday, ${time(at)}`;
  const date = at.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: ZONE,
  });
  return `${date}, ${time(at)}`;
}

/** A shared moment shows on the public page for 14 days. */
export const MOMENT_ON_PAGE_MS = 14 * 86_400_000;

/**
 * The moments card's words (reference SCREENS.home): the newest moment's title, and whether it is
 * on the page now (shared in the last 14 days). The first-tip line only for a new account (the
 * reference's STATE.fresh); with tips, nothing while the read is loading or failed (`moments`
 * null), and a line that is true when it answers with no moment yet.
 */
export function momentCopy(
  moments:
    readonly { id: string; title: string; sharedAt: string | null }[] | null,
  now: number,
  fresh: boolean,
): { title: string | null; id: string | null; shared: boolean } {
  if (fresh)
    return {
      title: 'Your first tip will be a moment worth keeping.',
      id: null,
      shared: false,
    };
  if (moments === null) return { title: null, id: null, shared: false };
  const newest = moments[0];
  if (!newest)
    return {
      title: 'Your next milestone will be a moment worth keeping.',
      id: null,
      shared: false,
    };
  return {
    title: newest.title,
    id: newest.id,
    shared:
      newest.sharedAt !== null &&
      now - Date.parse(newest.sharedAt) < MOMENT_ON_PAGE_MS,
  };
}
