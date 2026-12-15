'use client';
import { useId, type FormEvent } from 'react';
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
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { DefaultRouteCard } from './default-route-card';
import { minorToNaira } from '@/lib/giving/ops-giving-checks';
import { when } from '@/lib/ops-client';
import { PosterGivingSettings } from './poster-giving-settings';
import { settingsWho, useGivingSettings } from './use-giving-settings';

/**
 * TipMe Giving's settings (Task 16, spec §6.7, §7.1): how long a lapsed Giving Pro organisation
 * keeps Pro, and the largest gift (none by default). `fees.manage`; a change needs a fresh code and
 * a reason, is audited, and is in force at once. Not a serious action: neither moves money.
 * TODO(O1): the documents an organisation sends join these once O1 decides how verification
 * happens (ruling G-R41).
 */
export default function GivingSettingsPage() {
  // The dashboard_poster switch on: the poster Giving settings (plan 2026-12-14-ops-poster-giving),
  // with the same reads, checks and requests.
  if (useOpsPosterOn()) return <PosterGivingSettings />;
  return <TodaysGivingSettings />;
}

function TodaysGivingSettings() {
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
  } = useGivingSettings();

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
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '');
    await save({
      graceDays: text('graceDays'),
      maxGift: text('maxGift'),
      reason: text('reason'),
    });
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
                · {when(row.effectiveFrom)} · {settingsWho(row.setBy)}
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
