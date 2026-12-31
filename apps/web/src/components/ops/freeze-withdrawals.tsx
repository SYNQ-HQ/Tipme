'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type {
  OpsWithdrawalFreeze,
  OpsWithdrawalFreezeState,
} from '@tipme/contracts';
import { Card, Slip, StandingWarning } from '@tipme/ui';
import { ReasonAction } from '@/components/ops/reason-action';
import { outcomeIsUnknown, refusalWords } from '@/lib/ops-answers';
import { opsFetch } from '@/lib/ops-staff-api';
import { freezeView, type FreezeRead } from '@/lib/withdrawal-freeze-view';

/** A reported takeover: stops withdrawals until the issue it opens is resolved. */
export function FreezeWithdrawals({
  path,
  userId,
  mayEndSessions,
}: {
  /** The page's freeze route, or the account's for someone with no page. */
  path: string;
  userId: string | null;
  mayEndSessions: boolean;
}) {
  const [read, setRead] = useState<FreezeRead>(null);
  const view = freezeView(read);
  const issueId = view.issueId;
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    void opsFetch<OpsWithdrawalFreezeState>(path).then((result) => {
      setRead(result.ok ? { ok: true, data: result.data } : { ok: false });
    });
  }, [path]);
  const freeze = async (reason: string) => {
    const result = await opsFetch<OpsWithdrawalFreeze>(path, {
      method: 'POST',
      body: { reason },
    });
    if (!result.ok) {
      // It may have worked with the answer lost: read it, rather than trust the card.
      if (outcomeIsUnknown(result)) {
        const again = await opsFetch<OpsWithdrawalFreezeState>(path);
        setRead(again.ok ? { ok: true, data: again.data } : { ok: false });
        return refusalWords(result);
      }
      return 'That didn’t go through. Please try again.';
    }
    // Either answer names an open issue: the one this report added to, or the one it opened.
    setRead({
      ok: true,
      data: { issueId: result.data.issueId, issueOpen: true },
    });
    return null;
  };
  const endSessions = async (reason: string) => {
    const result = await opsFetch(`/v1/ops/accounts/${userId}/end-sessions`, {
      method: 'POST',
      body: { reason },
    });
    if (!result.ok)
      return result.code === 'FORBIDDEN'
        ? 'Staff accounts can’t be signed out this way.'
        : 'That didn’t go through. Please try again.';
    setEnded(true);
    return null;
  };
  return (
    <Card className="settings-section">
      <h2>Reported account takeover</h2>
      <p className="tm-hint">
        A freeze stops new withdrawals, any not yet started, and bank changes,
        until the issue is resolved. A withdrawal already with the provider
        can’t be recalled. The recipient sees only that withdrawals are paused
        while support checks. Then: end the sessions, check the current bank,
        and mark any withdrawal the thief asked for as failed.
      </p>
      {issueId && !view.issueOpen ? (
        <Slip dense tone="neutral" title="Withdrawals are still frozen">
          The takeover report is closed, but another open issue is holding these
          withdrawals. If it has been reported again, record it below: that
          opens a new issue and alerts staff, and the freeze moves to it. See{' '}
          <Link href={`/ops/issues/${issueId}`}>the closed report</Link>.
        </Slip>
      ) : null}
      {issueId && view.issueOpen ? (
        <Slip dense tone="done" title="Withdrawals are frozen">
          Resolve <Link href={`/ops/issues/${issueId}`}>the issue</Link> once
          the real owner has the account back. Another report can still be
          recorded below.
        </Slip>
      ) : null}
      {view.warning && (
        <StandingWarning dense title="Freeze state unknown">
          {view.warning}
        </StandingWarning>
      )}
      <ReasonAction
        open={view.open}
        field="Who reported it, and what did they say?"
        submit={view.submit}
        onSubmit={freeze}
      />
      {ended && (
        <Slip dense tone="done" title="Signed out everywhere">
          Every session on this account has ended.
        </Slip>
      )}
      {userId && mayEndSessions && !ended && (
        <ReasonAction
          open="End all sessions…"
          field="Why sign this account out everywhere?"
          submit="End all sessions"
          onSubmit={endSessions}
        />
      )}
    </Card>
  );
}
