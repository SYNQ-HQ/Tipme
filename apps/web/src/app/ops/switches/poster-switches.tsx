'use client';
import { useEffect, useId, useRef, useState } from 'react';
import type { OpsFeatureSwitch, OpsFeatureSwitches } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { useHold } from '@/app/dashboard/use-hold';
import {
  hintDone,
  playOnce,
  useFirstOnPage,
  useHint,
  useHintWatch,
} from '@/components/dashboard-poster/hints';
import { Banner } from '@/components/dashboard-poster';
import { useOpsCalm } from '@/components/ops/ops-calm';
import { useCountUp } from '@/components/dashboard-poster/lower/use-count-up';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { useOwnApprovals } from '@/components/ops/approval-actions';
import { DashboardPreviewEmails } from '@/components/ops/dashboard-preview-emails';
import { DashboardTrialPeople } from '@/components/ops/dashboard-trial-people';
import {
  HoldPill,
  OpsCard,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import { when } from '@/lib/ops-client';
import { switchesOn, switchHold } from '@/lib/ops-poster';
import {
  BotCheckState,
  DisplayCard,
  OwnApproval,
  useSwitchChange,
  useSwitches,
  who,
} from './switch-parts';

// The admin Switches in the poster style (plan 2026-12-14-ops-poster-platform; reference/admin.html
// SCREENS.switches and OHOLD.switch). Presentation only: the read, each change's request, its
// reason, the fresh code, the second person for a money switch and the refusals are today's
// (switch-parts.tsx). Nothing built behind a switch: it can only ever be turned off, as today.

const HI = 'Switched on:';

export function PosterSwitches() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const { state, failed, read } = useSwitches();
  const ownApprovals = useOwnApprovals(
    state?.switches.map((item) => item.waitingRequestId) ?? [],
  );
  const [opened, setOpened] = useState<OpsFeatureSwitch['key'] | null>(null);
  const counts = switchesOn(failed ? null : (state?.switches ?? null));
  const openedItem = state?.switches.find((item) => item.key === opened);
  // One "Are you sure?" for the page: the held switch, as it was when held, and its row's change.
  const [asking, setAsking] = useState<Ask | null>(null);
  const [sending, setSending] = useState(false);
  // Today's form is keyed by the switch's state and a failed read replaces the page: so here, a
  // read that changed the held switch (or failed) closes the sheet rather than offer a stale change.
  if (asking && askIsStale(asking.item, failed, state?.switches))
    setAsking(null);
  const confirmBox = useRef<HTMLDivElement>(null);
  // The sheet opens after this renders: put the cursor in the Why box once it is shown.
  useEffect(() => {
    if (asking) confirmBox.current?.querySelector('textarea')?.focus();
  }, [asking]);
  const askWords = asking ? switchHold(asking.item) : null;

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
                check={state.signInCheck}
                ownApprovals={ownApprovals}
                onChanged={read}
                onSlam={fire}
                onAsk={setAsking}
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
        open={asking !== null}
        onClose={() => setAsking(null)}
        title="Are you sure?"
        testId="switch-confirm"
        busy={sending}
      >
        {asking && askWords && (
          <div className="ops-dps-page ops-confirm" ref={confirmBox}>
            <p>
              Turn {asking.item.label} {askWords.to ? 'on' : 'off'}, for
              everyone.
            </p>
            {askWords.hint && (
              <p className="ops-hint" data-testid="switch-approval-hint">
                {askWords.hint}
              </p>
            )}
            <ReasonAction
              startOpen
              open={`Turn ${asking.item.label} ${askWords.to ? 'on' : 'off'}…`}
              field={askWords.field}
              submit={askWords.submit}
              onCancel={() => setAsking(null)}
              onSubmit={async (reason) => {
                setSending(true);
                const problem = await asking
                  .change(reason)
                  .finally(() => setSending(false));
                if (!problem) setAsking(null);
                return problem;
              }}
            />
          </div>
        )}
      </PosterSheet>
      <PosterSheet
        open={openedItem !== undefined}
        onClose={() => setOpened(null)}
        title={openedItem?.label ?? 'Switch'}
        testId="switch-sheet"
      >
        {openedItem && (
          <SwitchFacts item={openedItem} check={state?.signInCheck ?? null} />
        )}
        {/* dashboard_poster's preview emails (owner, 13 Dec 2026), as on today's card. */}
        {openedItem?.key === 'dashboard_poster' && state && (
          <div className="ops-dps-page ops-today">
            <DashboardPreviewEmails
              items={state.dashboardPreview ?? []}
              switchOn={openedItem.on}
              onChanged={read}
            />
          </div>
        )}
        {/* dashboard_redesign's side-by-side trial (25 Dec 2026), as on today's card. */}
        {openedItem?.key === 'dashboard_redesign' && state && (
          <div className="ops-dps-page ops-today">
            <DashboardTrialPeople
              items={state.dashboardTrial ?? []}
              switchOn={openedItem.on}
              onChanged={read}
            />
          </div>
        )}
      </PosterSheet>
    </div>
  );
}

/** The giant count with its "of N" (reference lbig + lunit), counting up as GiantCount does. */
function SwitchedOn({ on, total }: { on: string; total: number | null }) {
  const calm = useOpsCalm();
  const plain = !calm && /^\d+$/.test(on) ? Number(on) : null;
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

/** Whether the latest read no longer shows the switch as it was when held. */
function askIsStale(
  held: OpsFeatureSwitch,
  failed: boolean,
  switches: OpsFeatureSwitch[] | undefined,
): boolean {
  const live = switches?.find((item) => item.key === held.key);
  return (
    failed ||
    !live ||
    live.on !== held.on ||
    live.waitingRequestId !== held.waitingRequestId
  );
}

type Ask = {
  item: OpsFeatureSwitch;
  change: (reason: string) => Promise<string | null>;
};

/**
 * One switch as the reference's row: its name, tags and description, and the switch, held 0.9 s
 * (or Enter) to open the page's "Are you sure?" with today's Why. The name opens its facts.
 */
function SwitchRow({
  item,
  check,
  ownApprovals,
  onChanged,
  onSlam,
  onAsk,
  onOpen,
}: {
  item: OpsFeatureSwitch;
  check: OpsFeatureSwitches['signInCheck'];
  /** Staging only: the waiting requests this reader may approve themselves. */
  ownApprovals: ReadonlySet<string>;
  onChanged: () => Promise<void>;
  onSlam: (text: string) => void;
  onAsk: (ask: Ask) => void;
  onOpen: () => void;
}) {
  const hint = useId();
  const hold = switchHold(item);
  const { outcome, change, approve, approving, refused } = useSwitchChange(
    item,
    onChanged,
    (next) => onSlam(hold.stamp(next.kind === 'waiting' ? 'waiting' : 'done')),
  );
  // Pressed, not held, in the redesigned admin: either way "Are you sure?" opens with today's Why.
  const calm = useOpsCalm();
  const ask = () => {
    hintDone('H16');
    onAsk({ item, change });
  };
  const { attach, holding, handlers } = useHold(ask, hold.canHold && !calm);
  const words = hold.to ? 'on' : 'off';
  // H16 (hints board): no words, the page line says it; the first switch's knob nudges towards the
  // other side twice.
  const self = useRef<HTMLButtonElement | null>(null);
  const first = useFirstOnPage('H16', self, hold.canHold);
  const h16 = useHint('H16', first && !calm);
  useHintWatch(self, 'H16', h16, {
    nudge: () => playOnce(self.current, 'dphx-knob', 1300),
  });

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
          <BotCheckState as="small" item={item} check={check} />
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
          ref={(node) => {
            self.current = node;
            attach(node);
          }}
          aria-checked={item.on}
          aria-label={item.label}
          aria-describedby={hint}
          className={`ops-sw${holding ? ' ops-on' : ''}`}
          disabled={!hold.canHold}
          {...(calm ? { onClick: ask } : handlers)}
        />
        <span id={hint} className="dp-sr">
          {hold.canHold
            ? `${item.on ? 'On' : 'Off'}. ${calm ? 'Press' : 'Hold'} to turn it ${words}.`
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
      {item.waitingRequestId && ownApprovals.has(item.waitingRequestId) && (
        <OwnApproval item={item} refused={refused}>
          <HoldPill
            label="Hold to approve it myself"
            name={`Hold to approve it myself: ${item.label}`}
            atOnce={`Approve it yourself: turn ${item.label} ${words}, for everyone.`}
            busy={approving}
            onDone={() => void approve()}
          />
        </OwnApproval>
      )}
    </>
  );
}

/** A switch's facts in its sheet: state, default, the setting it replaced and its history. */
function SwitchFacts({
  item,
  check,
}: {
  item: OpsFeatureSwitch;
  check: OpsFeatureSwitches['signInCheck'];
}) {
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
      <BotCheckState item={item} check={check} />
      {/* As today's card: a switch that replaced no variable (live payments) says nothing here. */}
      {item.envName && (
        <div className="ops-dps-row">
          <div className="ops-dps-txt">
            <b>Setting it replaces</b>
            <small>
              Replaces the <code>{item.envName}</code> setting.
            </small>
          </div>
        </div>
      )}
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
