'use client';
import { useEffect, useId, useRef, useState } from 'react';
import type { OpsFeatureSwitch } from '@tipme/contracts';
import { PosterSheet } from '@/app/dashboard/poster-more';
import { useHold } from '@/app/dashboard/use-hold';
import { Banner } from '@/components/dashboard-poster';
import { useCountUp } from '@/components/dashboard-poster/lower/use-count-up';
import { ActionOutcome } from '@/components/ops/action-outcome';
import {
  OpsCard,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import { when } from '@/lib/ops-client';
import { switchesOn, switchHold } from '@/lib/ops-poster';
import { DisplayCard, useSwitchChange, useSwitches, who } from './switch-parts';

// The admin Switches in the poster style (plan 2026-12-14-ops-poster-platform; reference/admin.html
// SCREENS.switches and OHOLD.switch). Presentation only: the read, each change's request, its
// reason, the fresh code, the second person for a money switch and the refusals are today's
// (switch-parts.tsx). Nothing built behind a switch: it can only ever be turned off, as today.

const HI = 'Switched on:';

export function PosterSwitches() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const { state, failed, read } = useSwitches();
  const [opened, setOpened] = useState<OpsFeatureSwitch['key'] | null>(null);
  const counts = switchesOn(failed ? null : (state?.switches ?? null));
  const openedItem = state?.switches.find((item) => item.key === opened);

  return (
    <div ref={root} className="dp ops-now ops-platform-poster">
      <PosterHead
        title="Switches"
        chip="Switches · needs a fresh code"
        hi={HI}
        big={<SwitchedOn on={counts.on} total={counts.total} />}
        say={{
          text: 'Each one turns a feature on or off for everyone, without a deploy. Hold a switch to flip it.',
          highlight: 'for everyone',
        }}
        sticker={{ kind: 'bell', tilt: 10 }}
      />
      {stamp}
      {failed && (
        <div className="ops-banners">
          <Banner icon="info" title="Couldn’t load the switches">
            Your role may not include them, or the connection failed.{' '}
            <button
              type="button"
              className="ops-link"
              onClick={() => void read()}
            >
              Try again
            </button>
          </Banner>
        </div>
      )}
      {!state && !failed && (
        <p className="ops-mute" role="status">
          Loading the switches
        </p>
      )}
      {/* After a good read, a failed one shows only the error, as today's page does. */}
      {state && !failed && (
        <>
          <OpsCard title="Every switch">
            <p className="ops-hint ops-card-hint">
              Every copy of TipMe follows within 15 seconds.
            </p>
            {state.switches.map((item) => (
              <SwitchRow
                key={item.key}
                item={item}
                onChanged={read}
                onSlam={fire}
                onOpen={() => setOpened(item.key)}
              />
            ))}
          </OpsCard>
          <div className="ops-dps-page ops-today">
            <h2>What the web app shows</h2>
            <p className="tm-hint">
              These replace settings in the web app&apos;s hosting. Until one is
              set here, the web app keeps its own setting.
            </p>
            <div className="ops-paper ops-switch-list">
              {state.display
                .filter((item) => item.group === 'web')
                .map((item) => (
                  <DisplayCard key={item.key} item={item} onChanged={read} />
                ))}
            </div>
            <h2>Limits</h2>
            <p className="tm-hint">
              Limits TipMe keeps itself. Until one is set here, its default
              applies.
            </p>
            <div className="ops-paper ops-switch-list">
              {state.display
                .filter((item) => item.group === 'limits')
                .map((item) => (
                  <DisplayCard key={item.key} item={item} onChanged={read} />
                ))}
            </div>
          </div>
        </>
      )}
      <PosterSheet
        open={openedItem !== undefined}
        onClose={() => setOpened(null)}
        title={openedItem?.label ?? 'Switch'}
        testId="switch-sheet"
      >
        {openedItem && <SwitchFacts item={openedItem} />}
      </PosterSheet>
    </div>
  );
}

/** The giant count with its "of N" (reference lbig + lunit), counting up as GiantCount does. */
function SwitchedOn({ on, total }: { on: string; total: number | null }) {
  const plain = /^\d+$/.test(on) ? Number(on) : null;
  const shown = useCountUp(plain);
  return (
    <div className="ops-big dp-num dp-rl">
      <span aria-hidden="true">
        {plain === null ? on : (shown ?? 0)}
        {total !== null && <span className="ops-unit">of {total}</span>}
      </span>
      <span className="dp-sr">
        {HI} {on}
        {total !== null ? ` of ${total}` : ''}
      </span>
    </div>
  );
}

/**
 * One switch as the reference's row: its name, tags and description, and the switch, held 0.9 s
 * (or Enter) to open "Are you sure?" with today's Why. The name opens its facts and history.
 */
function SwitchRow({
  item,
  onChanged,
  onSlam,
  onOpen,
}: {
  item: OpsFeatureSwitch;
  onChanged: () => Promise<void>;
  onSlam: (text: string) => void;
  onOpen: () => void;
}) {
  const hint = useId();
  const hold = switchHold(item);
  const { outcome, change } = useSwitchChange(item, onChanged, (next) =>
    onSlam(hold.stamp(next.kind === 'waiting' ? 'waiting' : 'done')),
  );
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const confirmBox = useRef<HTMLDivElement>(null);
  const { attach, holding, handlers } = useHold(
    () => setAsking(true),
    hold.canHold,
  );
  const words = hold.to ? 'on' : 'off';
  // The sheet opens after this renders: put the cursor in the Why box once it is shown.
  useEffect(() => {
    if (asking) confirmBox.current?.querySelector('textarea')?.focus();
  }, [asking]);

  return (
    <>
      <div className="ops-dps-row ops-swrow" data-testid={`switch-${item.key}`}>
        <button
          type="button"
          className="ops-rowbtn ops-dps-txt ops-swtxt"
          aria-haspopup="dialog"
          onClick={onOpen}
        >
          <b>
            {item.label}
            {item.money && <span className="ops-tag ops-bad">Money</span>}
            {item.notBuilt && (
              <span className="ops-tag ops-plain">Not built yet</span>
            )}
          </b>
          <small>{item.description}</small>
          {item.waitingRequestId && !outcome && (
            <small>
              <span className="ops-tag ops-warn">Waiting</span> A change is
              waiting in Approvals. {item.label} hasn’t changed yet.
            </small>
          )}
        </button>
        <button
          type="button"
          role="switch"
          ref={attach}
          aria-checked={item.on}
          aria-label={item.label}
          aria-describedby={hint}
          className={`ops-sw${holding ? ' ops-on' : ''}`}
          disabled={!hold.canHold}
          {...handlers}
        />
        <span id={hint} className="dp-sr">
          {hold.canHold
            ? `${item.on ? 'On' : 'Off'}. Hold to turn it ${words}.`
            : 'Off. Nothing is built behind this switch yet, so it can’t be turned on.'}
        </span>
      </div>
      {!hold.canHold && (
        <p className="ops-hint" data-testid="switch-not-built">
          Nothing is built behind this switch yet, so it can’t be turned on.
        </p>
      )}
      {outcome && (
        <div className="ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      <PosterSheet
        open={asking}
        onClose={() => setAsking(false)}
        title="Are you sure?"
        testId="switch-confirm"
        busy={sending}
      >
        {asking && (
          <div className="ops-dps-page ops-confirm" ref={confirmBox}>
            <p>
              Turn {item.label} {words}, for everyone.
            </p>
            {item.money && (
              <p className="ops-hint">
                This moves money, so another qualified person approves. A lone
                admin changes it alone, with an alert.
              </p>
            )}
            <ReasonAction
              startOpen
              open={`Turn ${item.label} ${words}…`}
              field={hold.field}
              submit={hold.submit}
              onCancel={() => setAsking(false)}
              onSubmit={async (reason) => {
                setSending(true);
                const problem = await change(reason).finally(() =>
                  setSending(false),
                );
                if (!problem) setAsking(false);
                return problem;
              }}
            />
          </div>
        )}
      </PosterSheet>
    </>
  );
}

/** A switch's facts in its sheet: state, default, the setting it replaced and its history. */
function SwitchFacts({ item }: { item: OpsFeatureSwitch }) {
  return (
    <div className="ops-dps-page" data-testid="switch-facts">
      <p className="ops-tags">
        {item.money && <span className="ops-tag ops-bad">Money</span>}
        {item.notBuilt && (
          <span className="ops-tag ops-plain">Not built yet</span>
        )}
      </p>
      <p>{item.description}</p>
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>Now</b>
          {item.on !== item.default && (
            <small>Default {item.default ? 'on' : 'off'}</small>
          )}
        </div>
        <b data-testid="switch-state">{item.on ? 'On' : 'Off'}</b>
      </div>
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>Setting it replaces</b>
          <small>
            Replaces the <code>{item.envName}</code> setting.
          </small>
        </div>
      </div>
      {item.history.length === 0 ? (
        <p className="ops-mute">No changes yet.</p>
      ) : (
        item.history.map((change) => (
          <div key={change.id} className="ops-dps-row">
            <div className="ops-dps-txt">
              <b>
                {change.on ? 'On' : 'Off'} · {when(change.createdAt)}
              </b>
              <small>{who(change)}</small>
              <small>{change.reason}</small>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
