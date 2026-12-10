'use client';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { ReferralSettings } from '@tipme/contracts';
import {
  Button,
  Card,
  InputField,
  Skeleton,
  Slip,
  TextareaField,
} from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';
import { nairaInput, referralRefusal } from '@/lib/referral-ops-words';
import { BASE, text } from './ops-referrals-helpers';

export function Rule({ manage }: { manage: boolean }) {
  const id = useId();
  const [rule, setRule] = useState<ReferralSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const show = useCallback(
    (result: Awaited<ReturnType<typeof opsFetch<ReferralSettings>>>) => {
      setFailed(!result.ok);
      if (result.ok) setRule(result.data);
    },
    [],
  );
  const load = useCallback(
    async () => show(await opsFetch<ReferralSettings>(`${BASE}/settings`)),
    [show],
  );
  useEffect(() => {
    void opsFetch<ReferralSettings>(`${BASE}/settings`).then(show);
  }, [show]);
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const minTips = Number(text(data, 'minTips'));
    const windowDays = Number(text(data, 'windowDays'));
    const minTotalMinor = nairaInput(text(data, 'total'));
    const reason = text(data, 'reason');
    if (
      !Number.isInteger(minTips) ||
      !Number.isInteger(windowDays) ||
      minTotalMinor === null ||
      reason.length < 10
    )
      return setError(
        referralRefusal({ status: 400, code: 'VALIDATION_FAILED' }, 'settings'),
      );
    setBusy(true);
    setError('');
    const answer = await opsAct<ReferralSettings>(`${BASE}/settings`, {
      method: 'POST',
      body: { minTips, minTotalMinor, windowDays, reason },
    });
    setBusy(false);
    if (answer.kind === 'refused')
      return setError(referralRefusal(answer, 'settings'));
    setOutcome(
      outcomeOf(
        answer,
        'The new rule applies to referrals that haven’t qualified yet.',
      ),
    );
    setEditing(false);
    await load();
  };
  return (
    <Card className="settings-section">
      <h2>When a referral qualifies</h2>
      {failed && (
        <LoadFailed dense title="Couldn’t load the rule" onRetry={load}>
          Your role may not include it, or the connection failed.
        </LoadFailed>
      )}
      {!rule && !failed && <Skeleton label="Loading the rule" />}
      {rule && (
        <p>
          At least {rule.minTips} {rule.minTips === 1 ? 'tip' : 'tips'}{' '}
          totalling at least <Money minor={rule.minTotalMinor} /> within{' '}
          {rule.windowDays} days of sign-up, none of them refunded or disputed.
        </p>
      )}
      {outcome && <ActionOutcome outcome={outcome} />}
      {manage && rule && !editing && (
        <div className="ops-actions">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Change the rule…
          </Button>
        </div>
      )}
      {manage && rule && editing && (
        <form
          className="ops-reason"
          aria-label="Change the rule"
          onSubmit={(event) => void send(event)}
          noValidate
        >
          <InputField
            id={`${id}-tips`}
            name="minTips"
            label="Tips needed"
            hint="1 to 50."
            inputMode="numeric"
            defaultValue={String(rule.minTips)}
          />
          <InputField
            id={`${id}-total`}
            name="total"
            label="Their total, in naira"
            hint="Whole naira, up to ₦1,000,000."
            inputMode="numeric"
            defaultValue={String(rule.minTotalMinor / 100)}
          />
          <InputField
            id={`${id}-days`}
            name="windowDays"
            label="Days after sign-up"
            hint="1 to 365."
            inputMode="numeric"
            defaultValue={String(rule.windowDays)}
          />
          <TextareaField
            id={`${id}-reason`}
            name="reason"
            label="Why change it?"
            hint="Recorded in the audit log with your name and the time."
            maxLength={500}
          />
          {error && (
            <Slip dense tone="error" title="Not done">
              {error}
            </Slip>
          )}
          <div className="ops-actions">
            <Button
              type="submit"
              variant="continue"
              disabled={busy}
              aria-busy={busy}
            >
              Save the rule
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                setEditing(false);
                setError('');
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
