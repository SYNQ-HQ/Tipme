import type { ActivityRow, WithdrawalRow } from '@tipme/contracts';
import type { ActBeat } from './poster-withdraw.ts';

// The two money moments the poster dashboard plays from real reads (tipme-dashboard MOTION §4;
// guards-off.html tipAct 1174–1179, holdAct 1190–1196): when a tip lands and when a held
// withdrawal is released. Each compares the list the API returned with the one before.

const keyOf = (row: Pick<ActivityRow, 'kind' | 'id'>) =>
  `${row.kind}-${row.id}`;

/** States by key, as landedTip compares them. */
export function activityStates(
  rows: readonly ActivityRow[],
): Map<string, string> {
  return new Map(rows.map((row) => [keyOf(row), row.state]));
}

/**
 * The newest tip that landed since `before`: paid now, and either not listed or not paid before.
 * Null on the first read (before === null), so opening Home never plays it.
 */
export function landedTip(
  before: ReadonlyMap<string, string> | null,
  rows: readonly ActivityRow[],
): ActivityRow | null {
  if (!before) return null;
  const landed = rows.filter(
    (row) =>
      row.kind === 'tip' &&
      row.state === 'paid' &&
      before.get(keyOf(row)) !== 'paid',
  );
  landed.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return landed[0] ?? null;
}

/** Withdrawal states by payout, as heldReleased compares them. */
export function withdrawalStates(
  rows: readonly Pick<WithdrawalRow, 'payoutId' | 'state'>[],
): Map<string, string> {
  return new Map(rows.map((row) => [row.payoutId, row.state]));
}

/**
 * A withdrawal that was being checked and has moved on (on its way, or sent): released. Not on the
 * first read, not one that failed or was reversed, and not `exclude` (the act already following it).
 */
export function heldReleased<
  T extends Pick<WithdrawalRow, 'payoutId' | 'state'>,
>(
  before: ReadonlyMap<string, string> | null,
  rows: readonly T[],
  exclude: string | null = null,
): T | null {
  if (!before) return null;
  return (
    rows.find(
      (row) =>
        row.payoutId !== exclude &&
        before.get(row.payoutId) === 'in_review' &&
        (row.state === 'processing' || row.state === 'sent'),
    ) ?? null
  );
}

/**
 * The held act's next beat: "On hold" (checking) → "Released" (way) → the real ending, one beat at
 * a time, so a withdrawal already sent still shows its release first. An ending stays.
 */
export function heldNext(shown: ActBeat, real: ActBeat): ActBeat {
  if (shown === 'checking')
    return real === 'checking' || real === 'leaving' ? shown : 'way';
  if (shown === 'way')
    return real === 'way' || real === 'checking' || real === 'leaving'
      ? shown
      : real;
  return shown;
}

/**
 * The tip act's words (reference tipAct): "A tip is landing" → "You got tipped.", the note quoted
 * with the name after it. With details hidden in pop-ups (Settings), no name and no note.
 */
export function tipActWords(
  landed: boolean,
  o: { supporter: string | null; note: string | null; hideDetails: boolean },
): { title: string; say: string; em: string; from: string; stamp: 'TIPPED' } {
  const named = !o.hideDetails && o.supporter ? o.supporter : null;
  const from = named ?? 'A supporter';
  const em = named ?? 'a supporter';
  const note = o.hideDetails ? null : o.note;
  return {
    title: landed ? 'You got tipped.' : 'A tip is landing',
    say: landed && note ? `“${note}” ${em}` : `From ${em}, right now.`,
    em,
    from,
    stamp: 'TIPPED',
  };
}
