'use client';
import { useId, useRef, useState } from 'react';
import type { OpsGivingSettings } from '@tipme/contracts';
import { Money } from '@/components/money';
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
  defaultRouteCheck,
  givingSettingsCheck,
  minorToNaira,
} from '@/lib/giving/ops-giving-checks';
import { when } from '@/lib/ops-client';
import { GivingLoadFailed, GivingPills } from '../giving-poster-parts';
import {
  ROUTES,
  routeWords,
  settingsWho,
  useDefaultRoute,
  useGivingSettings,
  type Route,
} from './use-giving-settings';

// The admin Giving settings in the poster style (plan 2026-12-14-ops-poster-giving). Not drawn in
// the reference: built from the Switches and Fees cards (a card per setting, held → Are you sure?).
// Presentation only: the reads, today's checks, the fresh code and the requests are today's
// (use-giving-settings.ts). Neither setting moves money: each is in force at once, as today.

const HI = 'The largest gift is';
/** Today's field label: a label, not an amount, so it isn't set in the money face. */
const LARGEST_LABEL = 'Largest gift (₦)';

export function PosterGivingSettings() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const settings = useGivingSettings();
  const { state, failed } = settings;
  const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

  return (
    <div ref={root} className="dp ops-now ops-giving-poster">
      <PosterHead
        title="Giving settings"
        chip="Giving settings"
        hi={HI}
        big={
          state && !failed && state.current.maxGiftMinor === null ? (
            <div className="ops-big dp-rl">None.</div>
          ) : (
            <GiantNaira
              minor={state && !failed ? state.current.maxGiftMinor : null}
              label={HI}
            />
          )
        }
        say={
          state && !failed
            ? {
                text: `Giving Pro grace is ${days(state.current.graceDays)}. A change is in force at once.`,
                highlight: days(state.current.graceDays),
              }
            : null
        }
        sticker={{ kind: 'coin', tilt: 12, symbol: '₦' }}
      />
      {stamp}
      <GivingPills />
      {failed && (
        <GivingLoadFailed
          title="Couldn’t load the settings"
          onRetry={() => void settings.load()}
        >
          They need the fee permission, Giving may be off, or the connection
          failed.
        </GivingLoadFailed>
      )}
      {!state && !failed && (
        <p className="ops-mute" role="status">
          Loading the settings
        </p>
      )}
      {state && !failed && (
        <SettingsBody
          key={settings.round}
          state={state}
          settings={settings}
          onSlam={fire}
        />
      )}
      <DefaultRoute onSlam={fire} />
    </div>
  );
}

function SettingsBody({
  state,
  settings,
  onSlam,
}: {
  state: OpsGivingSettings;
  settings: ReturnType<typeof useGivingSettings>;
  onSlam: (text: string) => void;
}) {
  const id = useId();
  const { current } = state;
  // A new body after each save (keyed on the round), so the boxes show the values now in force.
  const [graceDays, setGraceDays] = useState(String(current.graceDays));
  const [maxGift, setMaxGift] = useState(
    current.maxGiftMinor ? minorToNaira(current.maxGiftMinor) : '',
  );
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState<{
    graceDays: number;
    maxGiftMinor: string | null;
  } | null>(null);
  const values = { graceDays, maxGift, reason };

  return (
    <>
      <div className="ops-grid">
        <div className="ops-c6">
          <OpsCard title="Change the settings">
            <div className="ops-fields">
              <p className="ops-hint">
                {current.effectiveFrom
                  ? `In force since ${when(current.effectiveFrom)}.`
                  : 'TipMe’s starting settings (none set here yet).'}{' '}
                The smallest gift is <Money minor={state.minGiftMinor} />.
              </p>
              {settings.saved && (
                <p className="ops-note" role="status">
                  <span className="ops-tag ops-ok">Saved</span> The new settings
                  are in force now. Giving pages show the new largest gift
                  within a few minutes.
                </p>
              )}
              <div className="ops-field">
                <label htmlFor={`${id}-grace`}>Giving Pro grace (days)</label>
                <input
                  id={`${id}-grace`}
                  className="ops-inp dp-num"
                  inputMode="numeric"
                  aria-describedby={`${id}-grace-hint`}
                  value={graceDays}
                  onChange={(event) => setGraceDays(event.target.value)}
                />
                <p id={`${id}-grace-hint`} className="ops-hint">
                  How long an organisation keeps Giving Pro after a month ends
                  unpaid. {state.graceDaysMin} to {state.graceDaysMax}.
                </p>
              </div>
              <div className="ops-field">
                <label htmlFor={`${id}-max`}>{LARGEST_LABEL}</label>
                <input
                  id={`${id}-max`}
                  className="ops-inp dp-num"
                  inputMode="numeric"
                  aria-describedby={`${id}-max-hint`}
                  value={maxGift}
                  onChange={(event) => setMaxGift(event.target.value)}
                />
                <p id={`${id}-max-hint`} className="ops-hint">
                  The most one gift can be. Leave it empty for no limit.
                </p>
              </div>
              <div className="ops-field">
                <label htmlFor={`${id}-why`}>
                  Why? This goes in the audit log.
                </label>
                <textarea
                  id={`${id}-why`}
                  className="ops-inp ops-why"
                  maxLength={500}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </div>
              {settings.error && !asking && (
                <p role="alert" className="ops-error">
                  <strong>Not done.</strong> {settings.error}
                </p>
              )}
              <HoldPill
                label="Hold to save settings"
                name="Hold to save settings: Giving Pro grace and the largest gift"
                onDone={() => {
                  const checked = givingSettingsCheck(values, state);
                  settings.setError('error' in checked ? checked.error : '');
                  if ('body' in checked)
                    setAsking({
                      graceDays: checked.body.graceDays,
                      maxGiftMinor: checked.body.maxGiftMinor,
                    });
                }}
              />
            </div>
          </OpsCard>
        </div>
        <div className="ops-c6">
          <OpsCard title="History">
            {state.history.length === 0 ? (
              <p className="ops-mute">
                No changes yet. Changes appear here once made.
              </p>
            ) : (
              <OpsTable
                label="Giving settings history"
                head={['Grace', 'Largest gift', 'From', 'Who', 'Why']}
                rows={state.history.map((row) => ({
                  key: row.id,
                  cells: [
                    `${row.graceDays} ${row.graceDays === 1 ? 'day' : 'days'}`,
                    row.maxGiftMinor ? (
                      <Money key="m" minor={row.maxGiftMinor} />
                    ) : (
                      'none'
                    ),
                    when(row.effectiveFrom),
                    settingsWho(row.setBy) || '—',
                    <span key="r" className="ops-wrap">
                      {row.reason}
                    </span>,
                  ],
                }))}
              />
            )}
          </OpsCard>
        </div>
      </div>
      <ConfirmSheet
        open={asking !== null}
        testId="giving-settings-confirm"
        what={
          asking && (
            <>
              Save a Giving Pro grace of {asking.graceDays}{' '}
              {asking.graceDays === 1 ? 'day' : 'days'} and{' '}
              {asking.maxGiftMinor ? (
                <>
                  a largest gift of <Money minor={asking.maxGiftMinor} />
                </>
              ) : (
                'no largest gift'
              )}
              . It is in force at once.
            </>
          )
        }
        yes="Yes, save it"
        busy={settings.busy}
        error={asking ? settings.error : ''}
        onClose={() => {
          setAsking(null);
          settings.setError('');
        }}
        onYes={() =>
          void settings.send(values).then((done) => {
            if (!done) return;
            setAsking(null);
            onSlam('SAVED');
          })
        }
      />
    </>
  );
}

/** The route a new organisation starts on: today's card's choice, held → Are you sure? → saved. */
function DefaultRoute({ onSlam }: { onSlam: (text: string) => void }) {
  const id = useId();
  const route = useDefaultRoute();
  const { state, failed } = route;
  const [choice, setChoice] = useState<Route | null>(null);
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState<Route | null>(null);
  const title = 'Default route for new organisations';

  if (failed)
    return (
      <OpsCard title={title}>
        <p role="alert" className="ops-error">
          <strong>Couldn’t load the default route.</strong> It needs the Giving
          permission, or the connection failed.{' '}
          <button
            type="button"
            className="ops-link"
            onClick={() => void route.load()}
          >
            Try again
          </button>
        </p>
      </OpsCard>
    );
  if (!state)
    return (
      <OpsCard title={title}>
        <p className="ops-mute" role="status">
          Loading the default route
        </p>
      </OpsCard>
    );
  const selected = choice ?? state.route;

  return (
    <OpsCard
      title={title}
      right={<span className="ops-tag ops-p">{routeWords(state.route)}</span>}
    >
      <div className="ops-fields">
        <p className="ops-hint">
          In force: <strong>{routeWords(state.route)}</strong>. Organisations
          that already exist keep their route.
        </p>
        {!state.collectOn && (
          <p className="ops-note">
            <span className="ops-tag ops-warn">You collect is off</span> You
            collect is switched off, so new organisations start on the direct
            route.
          </p>
        )}
        {route.saved && (
          <p className="ops-note" role="status">
            <span className="ops-tag ops-ok">Saved</span> New organisations now
            start on this route.
          </p>
        )}
        <fieldset className="ops-field ops-routes">
          <legend className="ops-lab">
            Route a new organisation starts on
          </legend>
          {ROUTES.map((option) => (
            <label key={option.value} className="ops-dps-row ops-route">
              <input
                type="radio"
                name={`${id}-route`}
                value={option.value}
                checked={selected === option.value}
                onChange={() => setChoice(option.value)}
              />
              <span className="ops-dps-txt">
                <b>{option.label}</b>
                <small>{option.hint}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="ops-field">
          <label htmlFor={`${id}-why`}>Why? This goes in the audit log.</label>
          <textarea
            id={`${id}-why`}
            className="ops-inp ops-why"
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        {route.error && !asking && (
          <p role="alert" className="ops-error">
            <strong>Not done.</strong> {route.error}
          </p>
        )}
        <HoldPill
          label="Hold to save default route"
          name="Hold to save the default route for new organisations"
          onDone={() => {
            const checked = defaultRouteCheck(selected, state.route, reason);
            route.setError('error' in checked ? checked.error : '');
            if ('body' in checked) setAsking(checked.body.route);
          }}
        />
        <h4 className="ops-lab">History</h4>
        {state.history.length === 0 ? (
          <p className="ops-mute">
            The default has been You collect since the start.
          </p>
        ) : (
          <OpsTable
            label="Default route history"
            head={['Route', 'From', 'Why']}
            rows={state.history.map((row) => ({
              key: row.at,
              cells: [
                routeWords(row.route),
                when(row.at),
                <span key="r" className="ops-wrap">
                  {row.reason}
                </span>,
              ],
            }))}
          />
        )}
      </div>
      <ConfirmSheet
        open={asking !== null}
        testId="giving-default-route-confirm"
        what={
          asking &&
          `New organisations start on ${routeWords(asking)}. Organisations that already exist keep their route.`
        }
        yes="Yes, save it"
        busy={route.busy}
        error={asking ? route.error : ''}
        onClose={() => {
          setAsking(null);
          route.setError('');
        }}
        onYes={() =>
          void route.send(selected, reason).then((done) => {
            if (!done) return;
            setAsking(null);
            setChoice(null);
            setReason('');
            onSlam('SAVED');
          })
        }
      />
    </OpsCard>
  );
}
