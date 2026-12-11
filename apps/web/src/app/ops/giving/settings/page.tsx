'use client';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { OpsGivingSettings } from '@tipme/contracts';
import {
  Button,
  Card,
  EmptyWell,
  InputField,
  Skeleton,
  Slip,
  TextareaField,
} from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { DefaultRouteCard } from './default-route-card';
import { changeSettings, loadSettings } from '@/lib/giving/ops-api';
import { refusalWords } from '@/lib/ops-answers';
import { when } from '@/lib/ops-client';

const staffWord = (id: string | null) => (id ? `staff …${id.slice(-6)}` : '');
const minorToNaira = (minor: string) => String(BigInt(minor) / BigInt(100));

/**
 * TipMe Giving's settings (Task 16, spec §6.7, §7.1): how long a lapsed Giving Pro organisation
 * keeps Pro, and the largest gift (none by default). `fees.manage`; a change needs a fresh code and
 * a reason, is audited, and is in force at once. Not a serious action: neither moves money.
 * TODO(O1): the documents an organisation sends join these once O1 decides how verification
 * happens (ruling G-R41).
 */
export default function GivingSettingsPage() {
  const id = useId();
  const [state, setState] = useState<OpsGivingSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // A new form after each save, so its fields show the values now in force.
  const [round, setRound] = useState(0);
  const load = useCallback(async () => {
    const result = await loadSettings();
    setFailed(!result.ok);
    if (result.ok) setState(result.data);
  }, []);
  useEffect(() => {
    void loadSettings().then((result) => {
      setFailed(!result.ok);
      if (result.ok) setState(result.data);
    });
  }, []);

  if (failed)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Giving settings</h1>
        <LoadFailed dense title="Couldn’t load the settings" onRetry={load}>
          They need the fee permission, Giving may be off, or the connection
          failed.
        </LoadFailed>
      </section>
    );
  if (!state)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Giving settings</h1>
        <Skeleton label="Loading the settings" />
      </section>
    );
  const { current } = state;

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const grace = text('graceDays');
    if (
      !/^[0-9]{1,2}$/.test(grace) ||
      Number(grace) < state.graceDaysMin ||
      Number(grace) > state.graceDaysMax
    )
      return setError(
        `Grace: write a whole number of days from ${state.graceDaysMin} to ${state.graceDaysMax}.`,
      );
    const max = text('maxGift').replace(/[₦,\s]/g, '');
    let maxGiftMinor: string | null = null;
    if (max) {
      if (!/^[1-9][0-9]{0,9}$/.test(max))
        return setError(
          'Largest gift: write a whole amount in naira, or leave it empty for none.',
        );
      maxGiftMinor = `${max}00`;
      if (BigInt(maxGiftMinor) < BigInt(state.minGiftMinor))
        return setError(
          'Largest gift: it can’t be below the smallest gift anyone can give.',
        );
    }
    // Saving the values in force would only add a duplicate row to the history.
    if (
      Number(grace) === current.graceDays &&
      maxGiftMinor === current.maxGiftMinor
    )
      return setError('Nothing to save: these are the settings in force.');
    const reason = text('reason');
    if (reason.length < 10)
      return setError('Please write a reason of at least 10 characters.');
    setBusy(true);
    setError('');
    const result = await changeSettings({
      graceDays: Number(grace),
      maxGiftMinor,
      reason,
    });
    setBusy(false);
    if (!result.ok)
      return setError(
        result.code === 'VALIDATION_FAILED'
          ? 'Nothing changed. Check each value against its limits.'
          : refusalWords(result),
      );
    setState(result.data);
    setRound((n) => n + 1);
    setSaved(true);
  };

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Giving settings</h1>
      <Card className="settings-section">
        <h2>In force</h2>
        <p className="tm-hint">
          {current.effectiveFrom
            ? `Since ${when(current.effectiveFrom)}.`
            : 'TipMe’s starting settings (none set here yet).'}{' '}
          The smallest gift is <Money minor={state.minGiftMinor} />.
        </p>
        {saved && (
          <Slip dense tone="done" title="Saved">
            The new settings are in force now. Giving pages show the new largest
            gift within a few minutes.
          </Slip>
        )}
        <form
          key={round}
          className="ops-reason"
          onSubmit={(e) => void send(e)}
          noValidate
        >
          <InputField
            id={`${id}-grace`}
            name="graceDays"
            label="Giving Pro grace (days)"
            hint={`How long an organisation keeps Giving Pro after a month ends unpaid. ${state.graceDaysMin} to ${state.graceDaysMax}.`}
            inputMode="numeric"
            defaultValue={String(current.graceDays)}
          />
          <InputField
            id={`${id}-max`}
            name="maxGift"
            label="Largest gift (₦)"
            hint="The most one gift can be. Leave it empty for no limit."
            inputMode="numeric"
            defaultValue={
              current.maxGiftMinor ? minorToNaira(current.maxGiftMinor) : ''
            }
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
            Save settings
          </Button>
        </form>
      </Card>
      <Card className="settings-section">
        <h2>History</h2>
        {state.history.length === 0 ? (
          <EmptyWell title="No changes yet" headingLevel={3}>
            <p>Changes appear here once made.</p>
          </EmptyWell>
        ) : (
          <ol className="ops-list">
            {state.history.map((row) => (
              <li key={row.id}>
                <strong>
                  Grace {row.graceDays} {row.graceDays === 1 ? 'day' : 'days'} ·
                  largest gift{' '}
                  {row.maxGiftMinor ? (
                    <Money minor={row.maxGiftMinor} />
                  ) : (
                    'none'
                  )}
                </strong>{' '}
                · {when(row.effectiveFrom)} · {staffWord(row.setBy)}
                <br />
                <span className="tm-hint">{row.reason}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
      <DefaultRouteCard />
    </section>
  );
}
