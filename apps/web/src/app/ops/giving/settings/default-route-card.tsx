'use client';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { OpsGivingDefaultRoute } from '@tipme/contracts';
import {
  Button,
  Card,
  EmptyWell,
  Skeleton,
  Slip,
  TextareaField,
} from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  changeDefaultRoute,
  loadDefaultRoute,
} from '@/lib/giving/giving-route-api';
import { refusalWords } from '@/lib/ops-answers';
import { when } from '@/lib/ops-client';

type Route = 'direct' | 'collect';

const ROUTES: { value: Route; label: string; hint: string }[] = [
  {
    value: 'collect',
    label: 'You collect',
    hint: 'TipMe collects the gifts and pays them out to the organisation.',
  },
  {
    value: 'direct',
    label: 'Direct',
    hint: 'Gifts go into the organisation’s own account with the payment partner.',
  },
];
const wordsFor = (route: Route) =>
  ROUTES.find((r) => r.value === route)?.label ?? route;

/**
 * The route a new organisation starts on (P2-2). `giving.route`; a change needs a fresh code and a
 * reason, is audited and is in force at once. It moves no existing organisation. While You collect
 * is switched off, new organisations start on the direct route whatever is set here.
 */
export function DefaultRouteCard() {
  const id = useId();
  const [state, setState] = useState<OpsGivingDefaultRoute | null>(null);
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState<Route | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [round, setRound] = useState(0);
  const load = useCallback(async () => {
    const result = await loadDefaultRoute();
    setFailed(!result.ok);
    if (result.ok) setState(result.data);
  }, []);
  useEffect(() => {
    void loadDefaultRoute().then((result) => {
      setFailed(!result.ok);
      if (result.ok) setState(result.data);
    });
  }, []);

  if (failed)
    return (
      <Card className="settings-section">
        <h2>Default route for new organisations</h2>
        <LoadFailed
          dense
          title="Couldn’t load the default route"
          onRetry={load}
        >
          It needs the Giving permission, or the connection failed.
        </LoadFailed>
      </Card>
    );
  if (!state)
    return (
      <Card className="settings-section">
        <h2>Default route for new organisations</h2>
        <Skeleton label="Loading the default route" />
      </Card>
    );
  const selected = choice ?? state.route;

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    if (selected === state.route)
      return setError('Nothing to save: this is the default in force.');
    const reason = String(
      new FormData(event.currentTarget).get('reason') ?? '',
    ).trim();
    if (reason.length < 10)
      return setError('Please write a reason of at least 10 characters.');
    setBusy(true);
    setError('');
    const result = await changeDefaultRoute({ route: selected, reason });
    setBusy(false);
    if (!result.ok)
      return setError(
        result.code === 'VALIDATION_FAILED'
          ? 'Nothing changed. Check the reason.'
          : refusalWords(result),
      );
    setState(result.data);
    setChoice(null);
    setRound((n) => n + 1);
    setSaved(true);
  };

  return (
    <Card className="settings-section">
      <h2>Default route for new organisations</h2>
      <p className="tm-hint">
        In force: <strong>{wordsFor(state.route)}</strong>. Organisations that
        already exist keep their route.
      </p>
      {!state.collectOn && (
        <Slip dense tone="neutral" title="You collect is off">
          You collect is switched off, so new organisations start on the direct
          route.
        </Slip>
      )}
      {saved && (
        <Slip dense tone="done" title="Saved">
          New organisations now start on this route.
        </Slip>
      )}
      <form
        key={round}
        className="ops-reason"
        onSubmit={(e) => void send(e)}
        noValidate
      >
        <fieldset>
          <legend>Route a new organisation starts on</legend>
          {ROUTES.map((route) => (
            <label key={route.value} className="ops-radio">
              <input
                type="radio"
                name={`${id}-route`}
                value={route.value}
                checked={selected === route.value}
                onChange={() => setChoice(route.value)}
              />
              <span>
                <strong>{route.label}</strong>
                <span className="tm-hint">{route.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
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
          Save default route
        </Button>
      </form>
      <h3>History</h3>
      {state.history.length === 0 ? (
        <EmptyWell title="No changes yet" headingLevel={3}>
          <p>The default has been You collect since the start.</p>
        </EmptyWell>
      ) : (
        <ol className="ops-list">
          {state.history.map((row) => (
            <li key={row.at}>
              <strong>{wordsFor(row.route)}</strong> · {when(row.at)}
              <br />
              <span className="tm-hint">{row.reason}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
