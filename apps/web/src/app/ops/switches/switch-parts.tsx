'use client';
import {
  useCallback,
  useEffect,
  useId,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type {
  OpsDisplaySetting,
  OpsFeatureSwitch,
  OpsFeatureSwitchChange,
  OpsFeatureSwitches,
  SignInCheckState,
} from '@tipme/contracts';
import { Button, InputField, Slip, TextareaField } from '@tipme/ui';
import {
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  approveOwn,
  OWN_APPROVAL_NOTE,
  type Said,
} from '@/components/ops/approval-actions';
import { ReasonAction } from '@/components/ops/reason-action';
import { when } from '@/lib/ops-client';
import { outcomeIsUnknown, refusalWords } from '@/lib/ops-answers';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';
import type { SessionResult } from '@/lib/session-client';

// Feature switches' logic, lifted unchanged out of page.tsx so today's page and the poster
// Switches (plan 2026-12-14-ops-poster-platform) share one path: the read, a switch's change (its
// request, refusal words and outcome) and the display settings' cards.

export const PATH = '/v1/ops/switches';

export const staffWord = (id: string | null) =>
  id ? `staff …${id.slice(-6)}` : '';

/** Who set a value, in a line: a start-up seed names no one. */
export function who(change: OpsFeatureSwitchChange): string {
  if (change.source === 'env') return 'Carried over from the old setting';
  if (change.source === 'default') return 'Started from the default';
  const asked = staffWord(change.changedBy);
  return change.approvedBy
    ? `${asked}, approved by ${staffWord(change.approvedBy)}`
    : asked;
}

const BOT_CHECK_WORDS: Record<SignInCheckState, string> = {
  working:
    'Cloudflare accepts our secret key. This can’t tell whether the site key is the right one.',
  not_set_up:
    'On, but protecting nothing: a key is missing on the API. Codes go out as if it were off.',
  keys_refused:
    'On, but protecting nothing: Cloudflare refuses our keys. Codes go out as if it were off.',
  unreachable:
    'On, but protecting nothing: Cloudflare can’t be reached. Codes go out as if it were off.',
};

/** Beside the bot check's switch while it is on: whether it protects anything (22 Dec 2026). */
export function BotCheckState({
  item,
  check,
  as: Line = 'p',
}: {
  item: OpsFeatureSwitch;
  check: OpsFeatureSwitches['signInCheck'];
  as?: 'p' | 'small';
}) {
  if (item.key !== 'sign_in_bot_check' || !item.on || !check) return null;
  return (
    <Line data-testid="bot-check-state" data-state={check.state}>
      {BOT_CHECK_WORDS[check.state]} Seen {when(check.seenAt)}.
    </Line>
  );
}

/** The switches and display settings, read on load and again after each change. */
export function useSwitches() {
  const [state, setState] = useState<OpsFeatureSwitches | null>(null);
  const [failed, setFailed] = useState(false);

  const apply = useCallback((result: SessionResult<OpsFeatureSwitches>) => {
    if (!result.ok) return setFailed(true);
    setFailed(false);
    setState(result.data);
  }, []);
  const read = useCallback(
    () => opsFetch<OpsFeatureSwitches>(PATH).then(apply),
    [apply],
  );

  useEffect(() => {
    void opsFetch<OpsFeatureSwitches>(PATH).then(apply);
  }, [apply]);

  return { state, failed, read };
}

/**
 * Turns one switch the other way, with a reason: today's request, its refusal words, and what it
 * came to (done, or waiting for a second person). Returns the problem, or null when it was sent.
 */
export function useSwitchChange(
  item: OpsFeatureSwitch,
  onChanged: () => Promise<void>,
  /** Told what it came to, before the page reads again (the poster's slam). */
  onOutcome?: (outcome: ActionOutcomeState) => void,
) {
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const [approving, setApproving] = useState(false);
  const [refused, setRefused] = useState<Said | null>(null);
  const to = !item.on;
  const words = to ? 'on' : 'off';

  const change = async (reason: string): Promise<string | null> => {
    const answer = await opsAct<OpsFeatureSwitches>(`${PATH}/${item.key}`, {
      method: 'POST',
      body: { on: to, reason },
    });
    if (answer.kind === 'refused') {
      // A lost answer may still have worked: read what is true rather than assume.
      if (outcomeIsUnknown(answer)) await onChanged();
      return refusalWords(answer);
    }
    const next = outcomeOf(
      answer,
      `${item.label} is now ${words}.`,
      `${item.label} stays ${item.on ? 'on' : 'off'} until then.`,
    );
    setOutcome(next);
    onOutcome?.(next);
    await onChanged();
    return null;
  };

  /** Staging only: approves the change waiting on this switch, for the person who asked for it. */
  const approve = async () => {
    if (!item.waitingRequestId) return;
    setApproving(true);
    const said = await approveOwn(item.waitingRequestId);
    const done = said.tone === 'success';
    setRefused(done ? null : said);
    // Refused: what was sent before isn't the news any more, and the page reads what is true.
    const next: ActionOutcomeState | null = done
      ? {
          kind: 'done',
          title: said.title,
          text: `${item.label} is now ${words}.`,
          actedAlone: false,
        }
      : null;
    setOutcome(next);
    if (next) onOutcome?.(next);
    await onChanged();
    setApproving(false);
  };

  return { outcome, change, approve, approving, refused };
}

/** Under a switch whose waiting change its reader may approve: says it is staging, then the button. */
export function OwnApproval({
  item,
  refused,
  children,
}: {
  item: OpsFeatureSwitch;
  refused: Said | null;
  /** The button, in the page's own look. */
  children: ReactNode;
}) {
  return (
    <div className="ops-own-approval" data-testid={`own-approval-${item.key}`}>
      {refused && (
        <Slip dense tone="error" title={refused.title}>
          {refused.text}
        </Slip>
      )}
      <p className="tm-hint">{OWN_APPROVAL_NOTE}</p>
      {children}
    </div>
  );
}

export const DISPLAY_PATH = '/v1/ops/switches/display';

const number = (value: string | number) =>
  Number(value).toLocaleString('en-NG');

function displayValueWords(item: OpsDisplaySetting): string {
  if (item.kind === 'count')
    return item.set && item.value
      ? number(item.value)
      : `${number(item.count?.default ?? 0)} (the default)`;
  if (!item.set)
    return `Not set here yet: the web app still uses its ${item.envName} setting.`;
  if (item.kind === 'on_off') return item.value === 'on' ? 'On' : 'Off';
  return item.value ? when(item.value) : 'None: TipMe is open';
}

function historyValueWords(
  item: OpsDisplaySetting,
  value: string | null,
): string {
  if (value === null) return 'None';
  if (item.kind === 'instant') return when(value);
  if (item.kind === 'count') return number(value);
  return value === 'on' ? 'On' : 'Off';
}

/**
 * A display setting (owner, 14 Nov 2026, #216): the pilot notice or the launch time; and, with the
 * same rules, the announcements daily limit (15 Nov 2026). Not money: a reason and a fresh code.
 * The web app picks a display setting up within a minute; the worker reads the limit on each batch.
 */
export function DisplayCard({
  item,
  onChanged,
}: {
  item: OpsDisplaySetting;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  const send = async (value: string | null, reason: string) => {
    setBusy(true);
    setError('');
    const answer = await opsAct<OpsFeatureSwitches>(
      `${DISPLAY_PATH}/${item.key}`,
      { method: 'POST', body: { value, reason } },
    );
    setBusy(false);
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await onChanged();
      if (
        answer.code !== 'VALIDATION_FAILED' &&
        answer.code !== 'INVALID_INPUT'
      )
        return refusalWords(answer);
      return item.kind === 'count' && item.count
        ? `Check the number: a whole number from ${number(item.count.min)} to ${number(item.count.max)}, different from the one in use.`
        : 'Check the value: an exact time with its offset, such as 2026-12-01T00:00:00+01:00, or nothing. It must differ from the one in use.';
    }
    setDone(
      item.kind === 'count'
        ? `${item.label} saved. It applies from the next batch.`
        : `${item.label} saved. The web app shows it within a minute.`,
    );
    await onChanged();
    return null;
  };

  const submitValue = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = String(form.get('value') ?? '').trim();
    const reason = String(form.get('reason') ?? '').trim();
    if (reason.length < 10)
      return setError('Please write a reason of at least 10 characters.');
    const problem = await send(value === '' ? null : value, reason);
    if (problem) setError(problem);
  };

  return (
    <section
      className="ops-switch-row"
      aria-labelledby={`${id}-name`}
      data-testid={`display-${item.key}`}
    >
      <div className="ops-switch-row__words">
        <h2 id={`${id}-name`} className="ops-switch-row__name">
          {item.label}
        </h2>
        <p>{item.description}</p>
        <p data-testid="display-value">
          <strong>{displayValueWords(item)}</strong>
        </p>
        {item.set && item.changedAt && (
          <p className="tm-hint">
            {when(item.changedAt)} · {staffWord(item.changedBy)}
            <br />
            {item.reason}
          </p>
        )}
      </div>
      <div
        className={
          item.kind === 'on_off'
            ? 'ops-switch-row__act'
            : 'ops-switch-row__act ops-switch-row__act--wide'
        }
      >
        {done && (
          <Slip dense tone="neutral" title="Saved">
            {done}
          </Slip>
        )}
        {item.kind === 'on_off' ? (
          <ReasonAction
            key={String(item.value)}
            open={`Turn the ${item.label.toLowerCase()} ${item.value === 'on' ? 'off' : 'on'}…`}
            field={`Why turn the ${item.label.toLowerCase()} ${item.value === 'on' ? 'off' : 'on'}?`}
            submit={item.value === 'on' ? 'Turn off' : 'Turn on'}
            onSubmit={(reason) =>
              send(item.value === 'on' ? 'off' : 'on', reason)
            }
          />
        ) : (
          <form
            className="ops-reason"
            onSubmit={(e) => void submitValue(e)}
            noValidate
          >
            {item.kind === 'count' && item.count ? (
              <InputField
                id={`${id}-value`}
                name="value"
                label={item.label}
                hint={`A whole number from ${number(item.count.min)} to ${number(item.count.max)}.`}
                type="number"
                inputMode="numeric"
                min={item.count.min}
                max={item.count.max}
                step={1}
                defaultValue={item.value ?? String(item.count.default)}
                autoComplete="off"
              />
            ) : (
              <InputField
                id={`${id}-value`}
                name="value"
                label="Launch time"
                hint="An exact time with its offset, such as 2026-12-01T00:00:00+01:00 for midnight in Lagos. Leave empty for none: TipMe is open."
                defaultValue={item.value ?? ''}
                autoComplete="off"
                spellCheck={false}
              />
            )}
            <TextareaField
              id={`${id}-reason`}
              name="reason"
              label="Reason for this change"
              hint="Recorded in the audit log with your name and the time."
              maxLength={500}
            />
            {error && (
              <Slip dense tone="error" title="Not saved">
                {error}
              </Slip>
            )}
            <Button
              variant="continue"
              type="submit"
              disabled={busy}
              aria-busy={busy}
            >
              {item.kind === 'count'
                ? `Save ${item.label.toLowerCase()}`
                : 'Save launch time'}
            </Button>
          </form>
        )}
      </div>
      {item.history.length > 0 && (
        <details className="ops-switch-row__history">
          <summary>History</summary>
          <ol className="ops-list">
            {item.history.map((change) => (
              <li key={change.id}>
                <strong>{historyValueWords(item, change.value)}</strong> ·{' '}
                {when(change.createdAt)} · {staffWord(change.changedBy)}
                <br />
                <span className="tm-hint">{change.reason}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
