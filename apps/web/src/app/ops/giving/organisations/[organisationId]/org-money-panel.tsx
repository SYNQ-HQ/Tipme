'use client';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { OpsOrganisationMoney, OrganisationFee } from '@tipme/contracts';
import {
  Button,
  Card,
  InputField,
  Skeleton,
  Slip,
  TextareaField,
} from '@tipme/ui';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { ReasonAction } from '@/components/ops/reason-action';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { percentToBps } from '@/lib/fee-percent';
import {
  bpsAsPercent,
  feeInForceWords,
  waitWords,
} from '@/lib/giving/settlement-ops';
import { refusalWords } from '@/lib/ops-answers';
import { can, useOpsAccess } from '@/lib/ops-client';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

const KIND_WORDS = {
  receive_only: 'Receive-only account',
  merchant: 'Merchant account',
} as const;
const NAME_CHECK_WORDS: Record<string, string> = {
  matched: 'Name matched',
  review: 'Name in review',
  approved: 'Name approved by staff',
};

/**
 * One organisation's money for staff (Giving slice 3a, Task 4, spec §6): the fee in force and its
 * own fee (set and clear ask for `giving_fee.set`, with a second person), each partner account
 * apart with a live balance, the bank, what TipMe holds and owes it, and the release wait now.
 * Staff only, so it may name the partner.
 */
export function OrgMoneyPanel({ organisationId }: { organisationId: string }) {
  const id = useId();
  const access = useOpsAccess();
  const path = `/v1/ops/giving/organisations/${organisationId}`;
  const [money, setMoney] = useState<OpsOrganisationMoney | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const load = useCallback(async () => {
    const result = await opsFetch<OpsOrganisationMoney>(`${path}/money`);
    setFailed(!result.ok);
    if (result.ok) setMoney(result.data);
  }, [path]);
  useEffect(() => {
    void opsFetch<OpsOrganisationMoney>(`${path}/money`).then((result) => {
      setFailed(!result.ok);
      if (result.ok) setMoney(result.data);
    });
  }, [path]);

  const heading = <h2>Money</h2>;
  if (failed)
    return (
      <Card className="settings-section ops-section">
        {heading}
        <LoadFailed dense title="Couldn’t load the money" onRetry={load}>
          Your role may not include it, or the connection failed.
        </LoadFailed>
      </Card>
    );
  if (!money)
    return (
      <Card className="settings-section ops-section">
        {heading}
        <Skeleton label="Loading the money" />
      </Card>
    );

  /** Sets (`customBps` a number) or clears (null) its own fee; returns a problem to show, or null. */
  const askFee = async (
    customBps: number | null,
    reason: string,
    done: string,
  ): Promise<string | null> => {
    const answer = await opsAct<OrganisationFee>(`${path}/fee`, {
      method: 'POST',
      body: {
        customBps: customBps === null ? null : String(customBps),
        reason,
      },
    });
    if (answer.kind === 'refused')
      return answer.code === 'VALIDATION_FAILED' ||
        answer.code === 'INVALID_INPUT'
        ? 'Check the fee: 1.5% to 10%, and different from the one it has now.'
        : refusalWords(answer);
    setOutcome(outcomeOf(answer, done, 'Its fee stays the same until then.'));
    await load();
    return null;
  };

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const bps = percentToBps(String(data.get('fee') ?? ''));
    const reason = String(data.get('reason') ?? '').trim();
    if (bps === null || bps < 150 || bps > 1000)
      return setError('Write the fee as a percentage from 1.5 to 10.');
    if (reason.length < 10)
      return setError('Please write a reason of at least 10 characters.');
    setBusy(true);
    setError('');
    const problem = await askFee(
      bps,
      reason,
      `Its own fee is now ${bpsAsPercent(bps)}, for new gifts.`,
    );
    setBusy(false);
    if (problem) return setError(problem);
    form.reset();
  };

  return (
    <Card className="settings-section ops-section" data-testid="org-money">
      <section aria-labelledby={`${id}-money`}>
        <h2 id={`${id}-money`}>Money</h2>
        <h3>Fee</h3>
        <dl className="ops-facts">
          <div>
            <dt>Pays on a new gift</dt>
            <dd>{bpsAsPercent(money.fee.inForceBps)}</dd>
          </div>
          <div>
            <dt>Its own fee</dt>
            <dd>{feeInForceWords(money.fee)}</dd>
          </div>
          <div>
            <dt>Plan rates</dt>
            <dd>
              Free {bpsAsPercent(money.fee.freeBps)} · Pro{' '}
              {bpsAsPercent(money.fee.proBps)}
            </dd>
          </div>
        </dl>
        {outcome && <ActionOutcome outcome={outcome} />}
        {can(access, 'giving.fees') && (
          <>
            <form
              className="ops-reason"
              onSubmit={(e) => void send(e)}
              noValidate
            >
              <InputField
                id={`${id}-fee`}
                name="fee"
                label="Set its own fee (%)"
                hint="1.5 to 10. It overrides the plan rate on Free and Pro alike, for new gifts only."
                inputMode="decimal"
              />
              <TextareaField
                id={`${id}-reason`}
                name="reason"
                label="Reason for this change"
                hint="Recorded in the audit log with your name and the time."
                maxLength={500}
              />
              {error && (
                <Slip dense tone="error" title="Not done">
                  {error}
                </Slip>
              )}
              <Button
                variant="continue"
                type="submit"
                disabled={busy}
                aria-busy={busy}
              >
                Ask to set its fee
              </Button>
            </form>
            {money.fee.customBps !== null && (
              <ReasonAction
                open="Clear its own fee…"
                field="Why clear its own fee?"
                submit="Ask to clear its fee"
                onSubmit={(reason) =>
                  askFee(null, reason, 'It pays the plan rate again.')
                }
              />
            )}
          </>
        )}

        <h3>Partner accounts</h3>
        {money.accounts.length === 0 ? (
          <p className="tm-hint">No partner account yet.</p>
        ) : (
          <ul className="ops-list" data-testid="org-money-accounts">
            {money.accounts.map((account) => (
              <li key={account.kind}>
                <strong>{KIND_WORDS[account.kind]}</strong> · {account.status}
                {account.referenceEnd ? ` · …${account.referenceEnd}` : ''}
                <br />
                <span className="tm-hint">
                  Balance at the partner:{' '}
                  {account.balanceMinor === null ? (
                    'couldn’t be read'
                  ) : (
                    <Money minor={account.balanceMinor} />
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}

        <h3>Bank</h3>
        {money.bank ? (
          <p>
            {money.bank.bankName} · ends {money.bank.last4} ·{' '}
            {money.bank.nameCheck
              ? (NAME_CHECK_WORDS[money.bank.nameCheck] ?? money.bank.nameCheck)
              : 'Name not checked'}
          </p>
        ) : (
          <p className="tm-hint">No bank saved yet.</p>
        )}

        <h3>Held and owed</h3>
        <dl className="ops-facts">
          <div>
            <dt>Held for it</dt>
            <dd>
              <Money minor={money.heldMinor} />
            </dd>
          </div>
          <div>
            <dt>Owed to it</dt>
            <dd>
              <Money minor={money.owedMinor} />
            </dd>
          </div>
          <div>
            <dt>Release wait now</dt>
            <dd>{waitWords(money.waitHoursNow)}</dd>
          </div>
        </dl>
      </section>
    </Card>
  );
}
