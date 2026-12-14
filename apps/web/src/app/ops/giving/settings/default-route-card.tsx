'use client';
import { useId, useState, type FormEvent } from 'react';
import {
  Button,
  Card,
  EmptyWell,
  Skeleton,
  Slip,
  TextareaField,
} from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { when } from '@/lib/ops-client';
import {
  ROUTES,
  routeWords,
  useDefaultRoute,
  type Route,
} from './use-giving-settings';

/**
 * The route a new organisation starts on (P2-2). `giving.route`; a change needs a fresh code and a
 * reason, is audited and is in force at once. It moves no existing organisation. While You collect
 * is switched off, new organisations start on the direct route whatever is set here.
 */
export function DefaultRouteCard() {
  const id = useId();
  const {
    state,
    failed,
    load,
    error,
    busy,
    saved,
    round,
    send: save,
  } = useDefaultRoute();
  const [choice, setChoice] = useState<Route | null>(null);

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
    const reason = String(
      new FormData(event.currentTarget).get('reason') ?? '',
    );
    if (await save(selected, reason)) setChoice(null);
  };

  return (
    <Card className="settings-section">
      <h2>Default route for new organisations</h2>
      <p className="tm-hint">
        In force: <strong>{routeWords(state.route)}</strong>. Organisations that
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
              <strong>{routeWords(row.route)}</strong> · {when(row.at)}
              <br />
              <span className="tm-hint">{row.reason}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
