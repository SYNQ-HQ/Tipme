'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import type { OpsGivingRoutePanel, OpsOrgAccount } from '@tipme/contracts';
import { Button, Card, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  checkOrganisationDirectAccount,
  loadOrganisationRoute,
  openOrganisationDirectAccount,
  switchOrganisationRoute,
} from '@/lib/giving/giving-route-api';
import {
  NOT_TAKING_WORDS,
  ROUTE_WORDS,
  switchChoice,
} from '@/lib/giving/giving-route-panel';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { outcomeIsUnknown, refusalWords } from '@/lib/ops-answers';

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');

function AccountRow({
  label,
  account,
}: {
  label: string;
  account: OpsOrgAccount | null;
}) {
  return (
    <tr>
      <th scope="row">{label}</th>
      {account ? (
        <>
          <td data-label="Status">{account.status}</td>
          <td data-label="Takes payments">{yesNo(account.chargesEnabled)}</td>
          <td data-label="TipMe controls payouts">
            {yesNo(account.manualPayouts)}
          </td>
          <td data-label="Requirements due">{account.requirementsDue}</td>
        </>
      ) : (
        <td colSpan={4}>No account</td>
      )}
    </tr>
  );
}

/**
 * An organisation's gift route for staff (Giving phase 2, slice 2): the route in force, its
 * accounts (each apart), the switch and its history. Switching needs a reason and a fresh code and
 * waits for a second person when one qualifies. `giving.route` is checked by the server; staff
 * without it see the panel but not the actions.
 */
export function OrgRoutePanel({ organisationId }: { organisationId: string }) {
  const titleId = useId();
  const access = useOpsAccess();
  const [panel, setPanel] = useState<OpsGivingRoutePanel | null>(null);
  const [failed, setFailed] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const [opened, setOpened] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkWords, setCheckWords] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await loadOrganisationRoute(organisationId);
    setFailed(!result.ok);
    if (result.ok) setPanel(result.data);
  }, [organisationId]);
  useEffect(() => {
    let current = true;
    void loadOrganisationRoute(organisationId).then((result) => {
      if (!current) return;
      setFailed(!result.ok);
      if (result.ok) setPanel(result.data);
    });
    return () => {
      current = false;
    };
  }, [organisationId]);

  const shell = (children: React.ReactNode) => (
    <Card className="settings-section ops-section">
      <section aria-labelledby={titleId}>
        <h2 id={titleId}>Gift route</h2>
        {children}
      </section>
    </Card>
  );
  if (failed)
    return shell(
      <LoadFailed dense title="Couldn’t load the route" onRetry={load}>
        It needs the Giving permission, or the connection failed.
      </LoadFailed>,
    );
  if (!panel) return shell(<Skeleton label="Loading the route" />);

  const choice = switchChoice(panel);
  const mayAct = can(access, 'giving.route');
  const targetWords = ROUTE_WORDS[choice.to];

  const openAccount = async (reason: string) => {
    const result = await openOrganisationDirectAccount(organisationId, reason);
    if (!result.ok) {
      if (outcomeIsUnknown(result)) await load();
      return refusalWords(result);
    }
    setPanel(result.data);
    setOpened(true);
    return null;
  };
  const checkAgain = async () => {
    setChecking(true);
    setCheckWords(null);
    const result = await checkOrganisationDirectAccount(organisationId);
    setChecking(false);
    if (!result.ok) {
      if (outcomeIsUnknown(result)) await load();
      setCheckWords(refusalWords(result));
      return;
    }
    setPanel(result.data);
  };
  const switchRoute = async (reason: string) => {
    const answer = await switchOrganisationRoute(organisationId, {
      to: choice.to,
      reason,
    });
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await load();
      return refusalWords(answer);
    }
    if (answer.kind === 'done') setPanel(answer.data);
    else await load();
    setOpened(false);
    setOutcome(
      outcomeOf(
        answer,
        `This organisation’s gifts now take the ${targetWords} route.`,
      ),
    );
    return null;
  };

  return shell(
    <>
      {outcome && <ActionOutcome outcome={outcome} />}
      <dl className="ops-facts">
        <div>
          <dt>Route</dt>
          <dd>{ROUTE_WORDS[panel.route]}</dd>
        </div>
        <div>
          <dt>Taking gifts</dt>
          <dd>
            {panel.takingGifts
              ? 'Yes'
              : `No: ${NOT_TAKING_WORDS[panel.notTakingReason ?? 'route_unavailable']}`}
          </dd>
        </div>
      </dl>

      <h3>Accounts</h3>
      <div className="ops-table-wrap">
        <table className="ops-table ops-table--stack" aria-label="Accounts">
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col">Status</th>
              <th scope="col">Takes payments</th>
              <th scope="col">TipMe controls payouts</th>
              <th scope="col">Requirements due</th>
            </tr>
          </thead>
          <tbody>
            <AccountRow
              label="Its own account"
              account={panel.accounts.merchant}
            />
            <AccountRow
              label="Receive-only account"
              account={panel.accounts.receiveOnly}
            />
          </tbody>
        </table>
      </div>
      {opened && (
        <Slip dense tone="done" title="Account opened">
          Its owner was told in the app and finishes the set-up.
        </Slip>
      )}
      {panel.accounts.merchant && !panel.ready.direct && (
        <>
          <Button variant="secondary" disabled={checking} onClick={checkAgain}>
            Check again
          </Button>
          {checkWords && (
            <p className="tm-hint" role="alert">
              {checkWords}
            </p>
          )}
        </>
      )}
      {!panel.accounts.merchant &&
        (mayAct ? (
          <ReasonAction
            open="Open its own account…"
            field="Why open it?"
            submit="Open its own account"
            onSubmit={openAccount}
          />
        ) : (
          <p className="tm-hint">Opening its account needs giving.route.</p>
        ))}

      <h3>Switch route</h3>
      {panel.pending && (
        <Slip dense tone="waiting" title="Waiting for a second person">
          <p>
            A switch to {ROUTE_WORDS[panel.pending.to]} was asked for{' '}
            {when(panel.pending.createdAt)}. Nothing has changed yet.
          </p>
        </Slip>
      )}
      {!mayAct ? (
        <p className="tm-hint">Switching needs giving.route.</p>
      ) : choice.disabledReason ? (
        <>
          <Button variant="secondary" disabled>
            Switch to {targetWords}…
          </Button>
          <p className="tm-hint">{choice.disabledReason}</p>
        </>
      ) : (
        <ReasonAction
          open={`Switch to ${targetWords}…`}
          field={`Why switch to ${targetWords}?`}
          submit={`Switch to ${targetWords}`}
          variant="primary"
          onSubmit={switchRoute}
        />
      )}

      <h3>History</h3>
      {panel.switches.length === 0 ? (
        <EmptyWell title="No switches yet" headingLevel={3}>
          <p>This organisation has never changed route.</p>
        </EmptyWell>
      ) : (
        <div className="ops-table-wrap">
          <table
            className="ops-table ops-table--stack"
            aria-label="Route history"
          >
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Change</th>
                <th scope="col">Reason</th>
                <th scope="col">Asked by</th>
                <th scope="col">Approved by</th>
              </tr>
            </thead>
            <tbody>
              {panel.switches.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{when(row.at)}</th>
                  <td data-label="Change">
                    {ROUTE_WORDS[row.from]} to {ROUTE_WORDS[row.to]}
                  </td>
                  <td data-label="Reason">{row.reason}</td>
                  <td data-label="Asked by">{row.requestedBy}</td>
                  <td data-label="Approved by">{row.approvedBy ?? 'Nobody'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>,
  );
}
