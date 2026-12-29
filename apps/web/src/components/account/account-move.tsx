'use client';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import type { PendingEmailRecovery } from '@tipme/contracts';
import { Button, StandingWarning } from '@tipme/ui';
import { useLiveEvents } from '@/components/live/live-provider';
import { whenAt } from '@/lib/redesign-withdraw';
import { apiFetch } from '@/lib/session-client';

const ACCOUNT_CHANGED = ['account.changed'] as const;

interface AccountMove {
  /** The move waiting out its 24 hours, if there is one. */
  first: PendingEmailRecovery | undefined;
  /** Staff started it: they can stop it, and it says who to write to instead of offering to. */
  byStaff: boolean;
  /** "Stop it" didn't go through. */
  failed: boolean;
  cancel: () => Promise<void>;
}

const AccountMoveContext = createContext<AccountMove>({
  first: undefined,
  byStaff: false,
  failed: false,
  cancel: async () => {},
});

/** A recovery of this account is waiting out its 24 hours: the owner can stop one they started. */
export const useAccountMove = () => useContext(AccountMoveContext);

/**
 * One read for the whole dashboard, so the warning above every page and the one in the bell come and
 * go together (28 Dec 2026: it was in Settings only). Read again on each page, as the reminders are.
 */
export function AccountMoveProvider({
  signedIn,
  children,
}: {
  signedIn: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [pending, setPending] = useState<PendingEmailRecovery[]>([]);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  // Changed on another tab or device (live updates): read again. Not on a resync.
  useLiveEvents(ACCOUNT_CHANGED, async () => setRound((n) => n + 1), {
    resync: false,
  });
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void apiFetch<PendingEmailRecovery[]>('/v1/me/email-recoveries').then(
      (result) => {
        if (live && result.ok) setPending(result.data);
      },
    );
    return () => {
      live = false;
    };
  }, [signedIn, pathname, round]);
  const cancel = async () => {
    setFailed(false);
    const result = await apiFetch('/v1/me/recovery/cancel', {
      method: 'POST',
      body: {},
    });
    if (result.ok) setRound((n) => n + 1);
    else setFailed(true);
  };
  const first = pending[0];
  return (
    <AccountMoveContext
      value={{ first, byStaff: first?.startedBy === 'staff', failed, cancel }}
    >
      {children}
    </AccountMoveContext>
  );
}

const BY_STAFF =
  'Our team started this. If it wasn’t you who asked, email support@usetipme.xyz now.';

/** The warning, with the way to stop it, in the look of the dashboard around it. */
export function AccountMoveNotice({
  redesign = false,
  alert = true,
}: {
  redesign?: boolean;
  /** Read out as it appears: above the page, not again in the bell. */
  alert?: boolean;
}) {
  const { first, byStaff, failed, cancel } = useAccountMove();
  if (!first) return null;
  if (redesign)
    return (
      <div className="dr-notice" role={alert ? 'alert' : undefined}>
        <span>
          <b>Your account is being moved</b>
          It moves to {first.newEmailHint} on {whenAt(first.effectiveAt)}.{' '}
          {byStaff ? BY_STAFF : 'If this wasn’t you, stop it now.'}
          {failed && ' That didn’t go through. Try again now.'}
        </span>
        {!byStaff && (
          <button
            type="button"
            className="dr-btn dr-btn--black dr-btn--small"
            onClick={() => void cancel()}
          >
            Stop it
          </button>
        )}
      </div>
    );
  return (
    <StandingWarning title="Your account is being moved">
      Your account is being moved to {first.newEmailHint} on{' '}
      {whenAt(first.effectiveAt)}.{' '}
      {byStaff ? (
        BY_STAFF
      ) : (
        <>
          If this wasn’t you, cancel it now.{' '}
          <Button variant="secondary" onClick={() => void cancel()}>
            Cancel the move
          </Button>
        </>
      )}
      {failed && <p role="alert">That didn’t go through. Try again now.</p>}
    </StandingWarning>
  );
}
