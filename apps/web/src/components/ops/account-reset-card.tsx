'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  OpsAccountResetCard,
  OpsAccountResetStarted,
} from '@tipme/contracts';
import { Card, Slip } from '@tipme/ui';
import { ReadFailureNotice } from '@/components/ops/read-failure-notice';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  CANCEL_FAILED_WORDS,
  RESET_CLEARS,
  RESET_KEEPS,
  cancelFailedTitle,
  cancelRequest,
  lastRefusalWords,
  pendingLine,
  resetPaymentLine,
  resetReadFailure,
  startRefusalWords,
} from '@/lib/account-reset-words';
import type { ReadFailure } from '@/lib/ops-answers';
import { opsFetch } from '@/lib/ops-staff-api';

/**
 * The Reset page card (account reset spec §5.8, §7.1), for holders of `accounts.reset`. Staff send
 * the person a link; nothing is cleared until they confirm it while signed in. Starting and
 * cancelling cost a fresh code (opsFetch asks for one); reading the card does not.
 */
export function AccountResetCard({ profileId }: { profileId: string }) {
  const path = `/v1/ops/pages/${profileId}/reset`;
  const [card, setCard] = useState<OpsAccountResetCard | null>(null);
  const [failure, setFailure] = useState<ReadFailure | null>(null);
  const [said, setSaid] = useState<{ title: string; text: string } | null>(
    null,
  );
  // The title of the one cancel-failure message (T14-a), or null when there is none.
  const [cancelFailed, setCancelFailed] = useState<string | null>(null);

  const read = useCallback(async () => {
    const result = await opsFetch<OpsAccountResetCard>(path);
    if (result.ok) {
      setCard(result.data);
      setFailure(null);
    } else setFailure(resetReadFailure(result));
  }, [path]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing is set before the await
    void read();
  }, [read]);

  const start = async (reason: string) => {
    setSaid(null);
    setCancelFailed(null);
    const result = await opsFetch<OpsAccountResetStarted>(path, {
      method: 'POST',
      body: { reason },
    });
    if (!result.ok) return startRefusalWords(result);
    setSaid({
      title: 'Reset link sent',
      text: `It went to ${result.data.maskedEmail}. Nothing changes until they confirm it.`,
    });
    await read();
    return null;
  };

  const cancel = async (
    open: NonNullable<OpsAccountResetCard['open']>,
    reason: string,
  ) => {
    setSaid(null);
    setCancelFailed(null);
    const request = cancelRequest(profileId, open, reason);
    const result = await opsFetch(request.path, {
      method: 'POST',
      body: request.body,
    });
    if (result.ok)
      setSaid({
        title: 'Reset cancelled',
        text: 'The link no longer works. Their page is as it was.',
      });
    // Whatever went wrong, one message (ruling T14-a), and the card reads where it stands now.
    else setCancelFailed(cancelFailedTitle(result));
    await read();
    return null;
  };

  if (failure)
    return (
      <Card className="settings-section" data-testid="account-reset-card">
        <h2>Reset page</h2>
        {/* A start or cancel that worked stays said, even if reading the card again failed. */}
        {said && (
          <Slip dense tone="done" title={said.title}>
            {said.text}
          </Slip>
        )}
        <ReadFailureNotice
          failure={failure}
          title="The reset card didn't load"
          onRetry={() => void read()}
        />
      </Card>
    );
  if (!card) return null;
  const open = card.open;
  const pending = pendingLine(card);
  return (
    <Card className="settings-section" data-testid="account-reset-card">
      <h2>Reset page</h2>
      <p className="tm-hint">
        The person gets a link by email. Nothing is cleared until they confirm
        it while signed in.
      </p>
      <div className="ops-reset-lists">
        <div>
          <h3>Clears</h3>
          <ul>
            {RESET_CLEARS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Keeps</h3>
          <ul>
            {RESET_KEEPS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
      <p data-testid="account-reset-payment">
        <strong>{resetPaymentLine(card.paymentSetup)}</strong>
      </p>
      {said && (
        <Slip dense tone="done" title={said.title}>
          {said.text}
        </Slip>
      )}
      {cancelFailed && (
        <Slip dense tone="neutral" title={cancelFailed}>
          {CANCEL_FAILED_WORDS}
        </Slip>
      )}
      {open ? (
        <>
          <p data-testid="account-reset-pending">{pending}</p>
          {open.lastRefusal && (
            <Slip dense tone="neutral" title="Their last try was refused">
              {lastRefusalWords(open.lastRefusal)}
            </Slip>
          )}
          <div className="ops-actions ops-reset-actions">
            <ReasonAction
              key={`cancel-${open.resetId}`}
              open="Cancel…"
              field="Why cancel this reset?"
              submit="Cancel reset"
              onSubmit={(reason) => cancel(open, reason)}
            />
            <ReasonAction
              key={`again-${open.resetId}`}
              open="Send a new link…"
              field="Why is this page being reset?"
              submit="Send a new link"
              onSubmit={start}
            />
          </div>
        </>
      ) : (
        <ReasonAction
          open="Send reset link…"
          field="Why is this page being reset?"
          submit="Send reset link"
          onSubmit={start}
        />
      )}
    </Card>
  );
}
