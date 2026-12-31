'use client';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { OpsDollarTips, OpsDollarTipsRow } from '@tipme/contracts';
import {
  Button,
  Card,
  InputField,
  Skeleton,
  Slip,
  TextareaField,
} from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  dollarTipsForm,
  dollarTipsSummary,
  rateSentence,
} from '@/lib/dollar-tips-view';
import { centsToDollars } from '@/lib/dollars';
import { bpsToPercent } from '@/lib/fee-percent';
import { refusalWords } from '@/lib/ops-answers';
import { when } from '@/lib/ops-client';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

const PATH = '/v1/ops/dollar-tips';

const staffWord = (id: string | null) => (id ? `staff …${id.slice(-6)}` : '');
const who = (row: OpsDollarTipsRow) =>
  `Asked by ${staffWord(row.setBy)}, ${
    row.approvedBy
      ? `approved by ${staffWord(row.approvedBy)}`
      : 'alone (no second person)'
  }`;
const typedPercent = (bps: number) => bpsToPercent(bps).replace('%', '');

/**
 * Tips from abroad (ADR-0018): what a dollar card costs, the smallest tip and what is taken off the
 * rate, in the look of the card costs (../card-costs.tsx). A money change as they are: another
 * qualified person approves it (a lone admin saves it alone, with an alert), audited, for new tips
 * only. The rate is read by TipMe and only shown.
 */
export default function DollarTipsPage() {
  return (
    <section className="dashboard-section ops-page-body">
      <p>
        <Link href="/ops/plan-fees">Back to fees</Link>
      </p>
      <h1>Dollar tips</h1>
      <p className="tm-hint">
        For tips from a card in another country. The supporter pays in dollars
        and covers the card cost; the person tipped is paid in naira.
      </p>
      <DollarTips />
    </section>
  );
}

function DollarTips() {
  const id = useId();
  const [state, setState] = useState<OpsDollarTips | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const load = useCallback(async () => {
    const result = await opsFetch<OpsDollarTips>(PATH);
    if (!result.ok) return setFailed(true);
    setFailed(false);
    setState(result.data);
  }, []);
  useEffect(() => {
    void opsFetch<OpsDollarTips>(PATH).then((result) =>
      result.ok ? setState(result.data) : setFailed(true),
    );
  }, []);

  if (failed)
    return (
      <Card className="settings-section">
        <LoadFailed
          dense
          title="Couldn’t load the dollar tip settings"
          onRetry={load}
        >
          Your role may not include them, or the connection failed.
        </LoadFailed>
      </Card>
    );
  if (!state)
    return (
      <Card className="settings-section">
        <Skeleton label="Loading the dollar tip settings" />
      </Card>
    );

  const { current, latestRate } = state;
  const jumped = latestRate?.used === false;
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const typed = (name: string) => String(data.get(name) ?? '');
    const checked = dollarTipsForm(
      {
        rate: typed('rate'),
        fixed: typed('fixed'),
        min: typed('min'),
        cushion: typed('cushion'),
        reason: typed('reason'),
      },
      current,
      !jumped,
    );
    if (!checked.ok) return setError(checked.error);
    setBusy(true);
    setError('');
    const answer = await opsAct<OpsDollarTips>(PATH, {
      method: 'POST',
      body: checked.body,
    });
    setBusy(false);
    if (answer.kind === 'refused')
      return setError(
        answer.code === 'VALIDATION_FAILED'
          ? 'Check the figures: a card cost from 0% to 30%, 0% to 5% off the rate, and dollar amounts.'
          : refusalWords(answer),
      );
    setOutcome(
      outcomeOf(
        answer,
        `In use for new tips: ${dollarTipsSummary(checked.body)}.`,
        'The settings in use stay the same until then.',
      ),
    );
    form.reset();
    await load();
  };

  return (
    <>
      <Card className="settings-section">
        <h2>Settings</h2>
        <p data-testid="dollar-tips-live">
          <strong>
            {current ? dollarTipsSummary(current) : 'Not set yet'}
          </strong>
        </p>
        <p className="tm-hint">
          {current
            ? `In use since ${when(current.effectiveFrom)}`
            : 'Dollar tips stay closed until these are set.'}
        </p>
        <p data-testid="dollar-tips-switch">
          Dollar tips are {state.switchOn ? 'on' : 'off'}.{' '}
          <Link href="/ops/switches">Go to Switches</Link>
        </p>
        {outcome && <ActionOutcome outcome={outcome} />}
        {state.waitingRequestId && !outcome && (
          <Slip dense tone="waiting" title="Waiting for a second person">
            A change is waiting in Approvals. The settings haven’t changed yet.
          </Slip>
        )}
        <form
          // The fields show the settings in use, also after a change made alone.
          key={current?.id ?? 'none'}
          className="ops-reason"
          onSubmit={(e) => void send(e)}
          noValidate
        >
          <InputField
            id={`${id}-rate`}
            name="rate"
            label="Card cost (%)"
            hint="The share the partner takes from a dollar card, for example 7.5."
            defaultValue={current ? typedPercent(current.cardRateBps) : ''}
            inputMode="decimal"
          />
          <InputField
            id={`${id}-fixed`}
            name="fixed"
            label="Card cost, fixed part ($)"
            hint="Taken from each card payment on top, for example 0.43."
            defaultValue={current ? centsToDollars(current.cardFixedMinor) : ''}
            inputMode="decimal"
          />
          <InputField
            id={`${id}-min`}
            name="min"
            label="Smallest tip ($)"
            hint="Nobody can tip less than this in dollars."
            defaultValue={current ? centsToDollars(current.minMinor) : ''}
            inputMode="decimal"
          />
          <InputField
            id={`${id}-cushion`}
            name="cushion"
            label="Taken off the rate (%)"
            hint="Covers the rate moving before the dollars are exchanged. From 0 to 5."
            defaultValue={current ? typedPercent(current.cushionBps) : ''}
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
            Ask for approval
          </Button>
        </form>
      </Card>
      <Card className="settings-section">
        <h2>Latest rate</h2>
        {latestRate ? (
          <>
            <p data-testid="dollar-tips-rate">
              <strong>{rateSentence(latestRate.rateMinor)}</strong>
            </p>
            <p className="tm-hint">
              Read by itself on {when(latestRate.readAt)}, before anything is
              taken off.
            </p>
            {jumped && (
              <Slip dense tone="waiting" title="This rate isn’t used">
                It moved too far from the one before. If it is right, ask for
                approval of the settings above again to accept it.
              </Slip>
            )}
          </>
        ) : (
          <p className="tm-hint">No rate has been read yet.</p>
        )}
      </Card>
      <Card className="settings-section">
        <h2 id={`${id}-history`}>History</h2>
        {state.history.length === 0 ? (
          <p className="tm-hint">No changes yet.</p>
        ) : (
          <ol aria-labelledby={`${id}-history`} className="ops-list">
            {state.history.map((row) => (
              <li key={row.id}>
                <strong>{dollarTipsSummary(row)}</strong> ·{' '}
                {when(row.effectiveFrom)} · {who(row)}
                <br />
                <span className="tm-hint">{row.reason}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </>
  );
}
