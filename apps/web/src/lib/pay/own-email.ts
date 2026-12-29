import type { MyAccount } from '@tipme/contracts';
import { apiFetch } from '../session-client.ts';
import { readSignedInHint } from '../signed-in-hint.ts';

// Someone signed in to TipMe finds their email already on our payment page (owner, 24 Dec 2026). That
// page runs the partner's script, so its policy keeps it from reading the account: the page before it
// reads the email and leaves it, alone, in this tab. The tip is never told whose it is.

const key = (tipId: string) => `tipme.email.${tipId}`;

/** Null when nobody is signed in on this browser, with no call made; and when it takes too long. */
export async function readOwnEmail(): Promise<string | null> {
  if (!readSignedInHint()) return null;
  const answer = await apiFetch<MyAccount>('/v1/me/account', {
    timeoutMs: 2000,
  });
  return answer.ok ? answer.data.email : null;
}

/** Leaves the email for the tip's payment page: theirs, in their own tab, gone when the tab closes. */
export async function handOverEmail(
  tipId: string,
  own: Promise<string | null>,
): Promise<void> {
  leaveEmail(tipId, await own);
}

/** The same with an email already known: the one a giver typed for their receipt. */
export function leaveEmail(id: string, email: string | null): void {
  try {
    if (email) sessionStorage.setItem(key(id), email);
  } catch {
    // Without session storage they type it, as anyone does.
  }
}

export function handedEmail(tipId: string): string | null {
  try {
    return sessionStorage.getItem(key(tipId));
  } catch {
    return null;
  }
}

/** The partner has the email: the tab's copy is no longer needed. */
export function dropHandedEmail(tipId: string): void {
  try {
    sessionStorage.removeItem(key(tipId));
  } catch {
    // Nothing was kept.
  }
}
