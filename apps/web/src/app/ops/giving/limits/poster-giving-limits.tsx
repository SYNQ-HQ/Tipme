'use client';
import { useId, useRef, useState } from 'react';
import type { GivingLimitSettings } from '@tipme/contracts';
import { Money } from '@/components/money';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  ConfirmSheet,
  GiantNaira,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import {
  GIVING_LIMIT_FIELDS,
  givingLimitsCheck,
  limitDefaults,
  type GivingLimitName,
} from '@/lib/giving/ops-giving-checks';
import { waitWords } from '@/lib/giving/settlement-ops';
import { when } from '@/lib/ops-client';
import { FactRow, GivingLoadFailed, GivingPills } from '../giving-poster-parts';
import { settingWho } from '../giving-who';
import { useGivingLimitChange, useGivingLimits } from './use-giving-limits';

// The admin Giving limits in the poster style (plan 2026-12-14-ops-poster-giving). Not drawn in
// the reference: built as Fees and Prices are (the giant amount, a card for what is in force, a
// card to change it, held → Are you sure?). Presentation only: the read, today's checks
// (givingLimitsCheck), the fresh code and the request are today's (use-giving-limits.ts).

const HI = 'Daily withdrawal limit';

export function PosterGivingLimits() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const { state, failed, load } = useGivingLimits();

  return (
    <div ref={root} className="dp ops-now ops-giving-poster">
      <PosterHead
        title="Giving limits"
        chip="Giving limits"
        hi={HI}
        big={
          <GiantNaira
            minor={state && !failed ? state.current.dailyLimitMinor : null}
            label={HI}
          />
        }
        say={{
          text: 'Per organisation. A change applies to gifts that settle after it.',
          highlight: 'gifts that settle after it',
        }}
        sticker={{ kind: 'coin', tilt: 12, symbol: '₦' }}
      />
      {stamp}
      <GivingPills />
      {failed && (
        <GivingLoadFailed
          title="Couldn’t load the limits"
          onRetry={() => void load()}
        >
          Your role may not include them, or the connection failed.
        </GivingLoadFailed>
      )}
      {!state && !failed && (
        <p className="ops-mute" role="status">
          Loading the limits
        </p>
      )}
      {/* After a good read, a failed one shows only the error, as today's page does. */}
      {state && !failed && (
        <LimitsBody state={state} load={load} onSlam={fire} />
      )}
    </div>
  );
}

type Values = Record<GivingLimitName | 'reason', string>;

function LimitsBody({
  state,
  load,
  onSlam,
}: {
  state: GivingLimitSettings;
  load: () => Promise<void>;
  onSlam: (text: string) => void;
}) {
  const id = useId();
  const change = useGivingLimitChange(load);
  const { current } = state;
  const [values, setValues] = useState<Values>({
    ...limitDefaults(current),
    reason: '',
  });
  // The limits asked for once today's checks pass: the sheet names them as the request will.
  const [asking, setAsking] = useState<Record<string, unknown> | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  // The limits read again (a change applied at once): the boxes show the limits now in force.
  const limitsKey = `${current.effectiveFrom}|${current.dailyLimitMinor}|${current.firstWithdrawalCapMinor}|${current.allowanceMinor}|${current.delayHours}`;
  const [shownFor, setShownFor] = useState(limitsKey);
  if (shownFor !== limitsKey) {
    setShownFor(limitsKey);
    setValues((was) => ({ ...limitDefaults(current), reason: was.reason }));
  }

  return (
    <>
      {outcome && (
        <div className="ops-dps-page ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      <div className="ops-grid">
        <div className="ops-c6">
          <OpsCard title="In force">
            <FactRow label="Daily limit">
              <Money minor={current.dailyLimitMinor} />
            </FactRow>
            <FactRow label="First withdrawal">
              <Money minor={current.firstWithdrawalCapMinor} />
            </FactRow>
            <FactRow label="No-wait allowance">
              <Money minor={current.allowanceMinor} />
            </FactRow>
            <FactRow label="Release wait">
              {waitWords(current.delayHours)}
            </FactRow>
            <p className="ops-hint">
              {current.effectiveFrom
                ? `In force since ${when(current.effectiveFrom)}.`
                : 'TipMe’s starting limits (none set here yet).'}{' '}
              The minimum withdrawal is{' '}
              <Money minor={state.minWithdrawalMinor} />.
            </p>
          </OpsCard>
        </div>
        <div className="ops-c6">
          <OpsCard title="Change the limits">
            <div className="ops-fields">
              {GIVING_LIMIT_FIELDS.map((field) => (
                <div key={field.name} className="ops-field">
                  <label htmlFor={`${id}-${field.name}`}>{field.label}</label>
                  <input
                    id={`${id}-${field.name}`}
                    className="ops-inp dp-num"
                    inputMode="numeric"
                    aria-describedby={`${id}-${field.name}-hint`}
                    value={values[field.name]}
                    onChange={(event) =>
                      setValues((was) => ({
                        ...was,
                        [field.name]: event.target.value,
                      }))
                    }
                  />
                  <p id={`${id}-${field.name}-hint`} className="ops-hint">
                    {field.hint}
                  </p>
                </div>
              ))}
              <div className="ops-field">
                <label htmlFor={`${id}-why`}>
                  Why? This goes in the audit log.
                </label>
                <textarea
                  id={`${id}-why`}
                  className="ops-inp ops-why"
                  maxLength={500}
                  value={values.reason}
                  onChange={(event) =>
                    setValues((was) => ({
                      ...was,
                      reason: event.target.value,
                    }))
                  }
                />
              </div>
              {state.waitingRequestId && !change.outcome && (
                <p className="ops-note">
                  <span className="ops-tag ops-warn">Waiting</span> A change is
                  waiting in Approvals. The limits haven’t changed yet.
                </p>
              )}
              {change.error && !asking && (
                <p role="alert" className="ops-error">
                  <strong>Not done.</strong> {change.error}
                </p>
              )}
              <HoldPill
                label="Hold to ask for this change"
                name="Hold to ask for this change: the Giving limits"
                onDone={() => {
                  const checked = givingLimitsCheck(values);
                  change.setError('error' in checked ? checked.error : '');
                  if ('body' in checked) setAsking(checked.body);
                }}
              />
            </div>
          </OpsCard>
        </div>
      </div>
      <ConfirmSheet
        open={asking !== null}
        testId="giving-limits-confirm"
        what={
          asking && (
            <>
              Ask for a daily limit of{' '}
              <Money minor={String(asking['dailyLimitMinor'])} />, a first
              withdrawal of{' '}
              <Money minor={String(asking['firstWithdrawalCapMinor'])} />, a
              no-wait allowance of{' '}
              <Money minor={String(asking['allowanceMinor'])} /> and a release
              wait of {waitWords(Number(asking['delayHours'])).toLowerCase()},
              for gifts that settle after it.
            </>
          )
        }
        yes="Yes, ask for it"
        busy={change.busy}
        error={asking ? change.error : ''}
        onClose={() => {
          setAsking(null);
          change.setError('');
        }}
        onYes={() =>
          void change.send(values).then((next) => {
            if (!next) return;
            setAsking(null);
            setValues((was) => ({ ...was, reason: '' }));
            setOutcome(next);
            if (next.kind === 'waiting') onSlam('SENT FOR APPROVAL');
          })
        }
      />
      <OpsCard title="History">
        {state.history.length === 0 ? (
          <p className="ops-mute">
            No changes yet. Changes appear here once made.
          </p>
        ) : (
          <OpsTable
            label="Giving limits history"
            head={['Daily', 'First', 'Allowance', 'Wait', 'From', 'Who', 'Why']}
            rows={state.history.map((row) => ({
              key: row.id,
              cells: [
                <Money key="d" minor={row.dailyLimitMinor} />,
                <Money key="f" minor={row.firstWithdrawalCapMinor} />,
                <Money key="a" minor={row.allowanceMinor} />,
                waitWords(row.delayHours),
                when(row.effectiveFrom),
                settingWho(row, 'Starting limits'),
                <span key="r" className="ops-wrap">
                  {row.reason}
                </span>,
              ],
            }))}
          />
        )}
      </OpsCard>
    </>
  );
}
