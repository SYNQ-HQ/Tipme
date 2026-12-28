'use client';
import { useId } from 'react';
import type {
  OpsDashboardPreviewEmail,
  OpsDashboardTrialPerson,
  OpsFeatureSwitch,
  OpsFeatureSwitches,
} from '@tipme/contracts';
import { Badge, Button, Lamp, Skeleton, Slip } from '@tipme/ui';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { useOwnApprovals } from '@/components/ops/approval-actions';
import { DashboardPreviewEmails } from '@/components/ops/dashboard-preview-emails';
import { DashboardTrialPeople } from '@/components/ops/dashboard-trial-people';
import { ReasonAction } from '@/components/ops/reason-action';
import { when } from '@/lib/ops-client';
import { switchApprovalWords } from '@/lib/switch-approval-words';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import {
  BotCheckState,
  DisplayCard,
  OwnApproval,
  useSwitchChange,
  useSwitches,
  who,
} from './switch-parts';
import { PosterSwitches } from './poster-switches';

function SwitchCard({
  item,
  previewEmails,
  trialPeople,
  check,
  ownApprovals,
  onChanged,
}: {
  item: OpsFeatureSwitch;
  /** Only for dashboard_poster: its preview emails (owner, 13 Dec 2026). */
  previewEmails?: OpsDashboardPreviewEmail[];
  /** Only for dashboard_redesign: its side-by-side trial (25 Dec 2026). */
  trialPeople?: OpsDashboardTrialPerson[];
  check: OpsFeatureSwitches['signInCheck'];
  /** Staging only: the waiting requests this reader may approve themselves. */
  ownApprovals: ReadonlySet<string>;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const { outcome, change, approve, approving, refused } = useSwitchChange(
    item,
    onChanged,
  );
  const to = !item.on;
  const words = to ? 'on' : 'off';
  const approval = switchApprovalWords(item, to);

  const last = item.history[0];
  // A hairline row in one paper (OpsShell board `.switch`): the words on the left, the action on
  // the right; the lamp is the success colour when on, never purple (UI audit F11).
  return (
    <section
      className="ops-switch-row"
      aria-labelledby={`${id}-name`}
      data-testid={`switch-${item.key}`}
    >
      <div className="ops-switch-row__words">
        <h2 id={`${id}-name`} className="ops-switch-row__name">
          {item.label} {item.money && <Badge>Money</Badge>}{' '}
          {item.notBuilt && <Badge>Not built yet</Badge>}
        </h2>
        <p>{item.description}</p>
        <p data-testid="switch-state" className="ops-switch-row__state">
          <Lamp tone={item.on ? 'green' : 'off'} />{' '}
          <strong>{item.on ? 'On' : 'Off'}</strong>
          {item.on !== item.default && (
            <span className="tm-hint">
              {' '}
              (default {item.default ? 'on' : 'off'})
            </span>
          )}
        </p>
        <BotCheckState item={item} check={check} />
        {last && (
          <p className="tm-hint">
            {when(last.createdAt)} · {who(last)}
            <br />
            {last.reason}
          </p>
        )}
        {item.envName && (
          <p className="tm-hint">
            Replaces the <code>{item.envName}</code> setting.
          </p>
        )}
      </div>
      <div className="ops-switch-row__act">
        {outcome && <ActionOutcome outcome={outcome} />}
        {item.waitingRequestId && !outcome && (
          <Slip dense tone="waiting" title="Waiting for a second person">
            A change is waiting in Approvals. {item.label} hasn’t changed yet.
          </Slip>
        )}
        {item.waitingRequestId && ownApprovals.has(item.waitingRequestId) && (
          <OwnApproval item={item} refused={refused}>
            <Button
              variant="continue"
              disabled={approving}
              aria-busy={approving}
              onClick={() => void approve()}
            >
              Approve it myself
            </Button>
          </OwnApproval>
        )}
        {/* Nothing behind it yet: no dead "Turn on" (the API refuses it too). Off always works. */}
        {item.notBuilt && to ? (
          <p className="tm-hint" data-testid="switch-not-built">
            Nothing is built behind this switch yet, so it can’t be turned on.
          </p>
        ) : (
          <ReasonAction
            key={String(item.on)}
            open={`Turn ${item.label} ${words}…`}
            field={`Why turn ${item.label} ${words}?`}
            submit={approval.submit}
            onSubmit={change}
          />
        )}
        {approval.hint && !(item.notBuilt && to) && (
          <p className="tm-hint" data-testid="switch-approval-hint">
            {approval.hint}
          </p>
        )}
      </div>
      {item.history.length > 0 && (
        <details className="ops-switch-row__history">
          <summary>History</summary>
          <ol className="ops-list">
            {item.history.map((change) => (
              <li key={change.id}>
                <strong>{change.on ? 'On' : 'Off'}</strong> ·{' '}
                {when(change.createdAt)} · {who(change)}
                <br />
                <span className="tm-hint">{change.reason}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
      {previewEmails && (
        <DashboardPreviewEmails
          items={previewEmails}
          switchOn={item.on}
          onChanged={onChanged}
        />
      )}
      {trialPeople && (
        <DashboardTrialPeople
          items={trialPeople}
          switchOn={item.on}
          onChanged={onChanged}
        />
      )}
    </section>
  );
}

/**
 * Feature switches (owner, 14 Nov 2026; docs/runbooks/settings-and-switches.md). Each turns a
 * feature on or off for everyone, with no deploy: a reason and a fresh code, and a second person for
 * one that moves money or that everybody sees at once.
 */
export default function SwitchesPage() {
  // The dashboard_poster switch on: the poster Switches (plan 2026-12-14-ops-poster-platform),
  // with the same read and changes.
  if (useOpsPosterOn()) return <PosterSwitches />;
  return <TodaysSwitches />;
}

function TodaysSwitches() {
  const { state, failed, read } = useSwitches();
  const ownApprovals = useOwnApprovals(
    state?.switches.map((item) => item.waitingRequestId) ?? [],
  );

  if (failed)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Switches</h1>
        <LoadFailed dense title="Couldn’t load the switches" onRetry={read}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      </section>
    );
  if (!state)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Switches</h1>
        <Skeleton label="Loading the switches" />
      </section>
    );
  return (
    <section className="dashboard-section ops-page-body">
      <h1>Switches</h1>
      <p className="tm-hint">
        Each switch turns a feature on or off for everyone, without a deploy.
        Every copy of TipMe follows within 15 seconds.
      </p>
      <div className="ops-paper ops-switch-list">
        {state.switches.map((item) => (
          <SwitchCard
            key={item.key}
            item={item}
            previewEmails={
              item.key === 'dashboard_poster'
                ? (state.dashboardPreview ?? [])
                : undefined
            }
            trialPeople={
              item.key === 'dashboard_redesign'
                ? (state.dashboardTrial ?? [])
                : undefined
            }
            check={state.signInCheck}
            ownApprovals={ownApprovals}
            onChanged={read}
          />
        ))}
      </div>
      <h2>What the web app shows</h2>
      <p className="tm-hint">
        These replace settings in the web app&apos;s hosting. Until one is set
        here, the web app keeps its own setting.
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
        Limits TipMe keeps itself. Until one is set here, its default applies.
      </p>
      <div className="ops-paper ops-switch-list">
        {state.display
          .filter((item) => item.group === 'limits')
          .map((item) => (
            <DisplayCard key={item.key} item={item} onChanged={read} />
          ))}
      </div>
    </section>
  );
}
