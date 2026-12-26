import { isPinRefusal } from '../withdraw-state.ts';

/**
 * The App earnings withdrawal under way for each app, for both sheets. It outlives the sheet: closed
 * after no clear answer (`unsure`) and opened again, the same key goes, so nothing is sent twice.
 * `recorded`: the server has it under another amount and the person was told, so only a new amount
 * starts a new withdrawal.
 */
const tries = new Map<
  string,
  { key: string; unsure?: boolean; recorded?: boolean }
>();

export const APP_WITHDRAW_UNSURE =
  'We couldn’t confirm your withdrawal. Check your balance before you try again.';

/** The key this withdrawal goes with: the one under way, or a new one. */
export function appWithdrawKey(clientId: string): string {
  const attempt = tries.get(clientId) ?? { key: crypto.randomUUID() };
  tries.set(clientId, attempt);
  return attempt.key;
}

/** They chose an amount: after a conflict they were told about, that is a new withdrawal. */
export function appWithdrawAmountChosen(clientId: string): void {
  if (tries.get(clientId)?.recorded) tries.delete(clientId);
}

/** What the answer means for the next try; `unsure` says APP_WITHDRAW_UNSURE. */
export function appWithdrawAnswered(
  clientId: string,
  result: { ok: true } | { ok: false; status: number; code?: string },
): 'sent' | 'unsure' | 'refused' {
  const attempt = tries.get(clientId);
  if (result.ok) {
    tries.delete(clientId);
    return 'sent';
  }
  // Refused for the PIN: nothing was recorded, and the key stays for the next try.
  if (isPinRefusal(result.code)) return 'refused';
  // No clear answer: it may have gone, so the same key goes again and can't send twice.
  // Signed out or too many tries: refused before the server looked, so an unsure try still is.
  const unanswered = result.status === 0 || result.status >= 500;
  const unjudged = result.status === 401 || result.status === 429;
  if (attempt && (unanswered || (unjudged && attempt.unsure))) {
    tries.set(clientId, { ...attempt, unsure: true });
    return 'unsure';
  }
  if (attempt && result.code === 'IDEMPOTENCY_CONFLICT')
    tries.set(clientId, { ...attempt, recorded: true });
  else tries.delete(clientId);
  return 'refused';
}
