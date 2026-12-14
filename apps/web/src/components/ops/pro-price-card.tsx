'use client';
import { useId, useState, type FormEvent } from 'react';
import type { OpsProPrice, OpsProPriceRow } from '@tipme/contracts';
import { Button, Card, Slip, TextareaField } from '@tipme/ui';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { Money } from '@/components/money';
import { when } from '@/lib/ops-client';
import { refusalWords } from '@/lib/ops-answers';
import { opsAct } from '@/lib/ops-staff-api';

// One Pro price's staff card, shared by Prices (personal and Business Pro) and Giving Pro's price
// page (TipMe Giving, Task 13).

/** The board's step: ₦500, within the server's limits (₦100 to ₦1,000,000). */
const STEP_MINOR = BigInt(50_000);
const KOBO = BigInt(100);

export const naira = (amountMinor: bigint) =>
  `₦${(amountMinor / KOBO).toLocaleString('en-NG')}`;

export const staffWord = (id: string | null) =>
  id ? `staff …${id.slice(-6)}` : '';

export function who(row: OpsProPriceRow): string {
  if (!row.setBy) return 'Launch price (owner’s decision)';
  const asked = `Asked by ${staffWord(row.setBy)}`;
  return row.approvedBy
    ? `${asked}, approved by ${staffWord(row.approvedBy)}`
    : `${asked}, alone (no second person)`;
}

/** What one card is called, where it reads and writes, and where users see the price. */
export interface PriceCardWords {
  title: string;
  path: string;
  testId: string;
  shownOn: string;
}

export const PLAN_WORD: Record<OpsProPriceRow['plan'], string> = {
  personal: 'Personal Pro',
  business: 'Business Pro',
  giving: 'Giving Pro',
};

/**
 * One price's change, shared by the card here and the poster Prices (plan
 * 2026-12-14-ops-poster-money): the price shown (₦500 steps within the server's limits), the checks,
 * the request and its outcome. `send` runs the checks again, so nothing reaches the server unchecked.
 */
export function usePriceChange({
  words,
  state,
  onChanged,
}: {
  words: PriceCardWords;
  state: OpsProPrice;
  onChanged: () => Promise<void>;
}) {
  const live = state.current ? BigInt(state.current.amountMinor) : null;
  const [price, setPrice] = useState<bigint | null>(live);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const min = BigInt(state.limits.minMinor);
  const max = BigInt(state.limits.maxMinor);
  const shown = price ?? live ?? min;
  const clamp = (value: bigint) =>
    value < min ? min : value > max ? max : value;
  const less = () => setPrice(clamp(shown - STEP_MINOR));
  const more = () => setPrice(clamp(shown + STEP_MINOR));

  /** What stops this change before it is asked for, or null. */
  const check = (reason: string): string | null => {
    if (shown === live)
      return 'Choose a price different from the one in use now.';
    if (reason.length < 10)
      return 'Please write a reason of at least 10 characters.';
    return null;
  };

  /** Asks for the change; `onSent` runs once the server has it (the card clears its form). */
  const send = async (
    reason: string,
    onSent?: () => void,
  ): Promise<ActionOutcomeState | null> => {
    const problem = check(reason);
    if (problem) {
      setError(problem);
      return null;
    }
    setBusy(true);
    setError('');
    const answer = await opsAct<OpsProPrice>(words.path, {
      method: 'POST',
      body: { amountMinor: String(shown), reason },
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      setError(
        answer.code === 'VALIDATION_FAILED'
          ? 'Check the price: whole naira, ₦100 to ₦1,000,000.'
          : refusalWords(answer),
      );
      return null;
    }
    onSent?.();
    const next = outcomeOf(
      answer,
      `The ${words.title} price is now ${naira(shown)} a month for new months.`,
      `The price in ${words.shownOn} stays the same until then.`,
    );
    setOutcome(next);
    await onChanged();
    return next;
  };

  return {
    live,
    shown,
    atMin: shown <= min,
    atMax: shown >= max,
    less,
    more,
    error,
    setError,
    busy,
    outcome,
    check,
    send,
  };
}

/**
 * One price's card: what it is now, and a change with a reason. A change needs a second person; a
 * lone admin's change runs with an alert. Each card asks on its own, so a change waiting for one
 * never touches the other.
 */
export function PriceCard({
  words,
  state,
  onChanged,
}: {
  words: PriceCardWords;
  state: OpsProPrice;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const { live, shown, atMin, atMax, less, more, error, busy, outcome, send } =
    usePriceChange({ words, state, onChanged });

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const reason = String(new FormData(form).get('reason') ?? '').trim();
    await send(reason, () => form.reset());
  };

  return (
    <section aria-label={`${words.title} price`}>
      <Card className="settings-section">
        <h2>{words.title}</h2>
        <p data-testid={`${words.testId}-live`}>
          <strong>
            {live === null ? (
              'Not set'
            ) : (
              <>
                <Money minor={live} /> a month
              </>
            )}
          </strong>
        </p>
        {state.current && (
          <p className="tm-hint">
            In {words.shownOn} since {when(state.current.effectiveFrom)}
          </p>
        )}
        {outcome && <ActionOutcome outcome={outcome} />}
        {state.waitingRequestId && !outcome && (
          <Slip dense tone="waiting" title="Waiting for a second person">
            A change is waiting in Approvals. The price hasn’t changed yet.
          </Slip>
        )}
        <form
          className="ops-reason"
          onSubmit={(e) => void submit(e)}
          noValidate
        >
          <div
            role="group"
            aria-labelledby={`${id}-label`}
            className="ops-stepper"
          >
            <p id={`${id}-label`}>Price per month</p>
            <Button
              type="button"
              variant="secondary"
              aria-label="₦500 less"
              disabled={atMin}
              onClick={less}
            >
              −
            </Button>
            <output aria-live="polite" data-testid={`${words.testId}-new`}>
              <Money minor={shown} />
            </output>
            <Button
              type="button"
              variant="secondary"
              aria-label="₦500 more"
              disabled={atMax}
              onClick={more}
            >
              +
            </Button>
          </div>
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
    </section>
  );
}
