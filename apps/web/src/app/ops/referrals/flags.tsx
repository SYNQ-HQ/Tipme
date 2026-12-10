'use client';
import { useCallback, useEffect, useState } from 'react';
import type { OpsReferralRow } from '@tipme/contracts';
import { Button, Card, EmptyWell, Skeleton } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { ReasonAction } from '@/components/ops/reason-action';
import { when } from '@/lib/ops-client';
import { opsFetch } from '@/lib/ops-staff-api';
import { BASIS_WORDS, FLAG_WORDS } from '@/lib/referral-ops-words';
import {
  BASE,
  type Outcome,
  type Referrer,
  act,
  personName,
} from './ops-referrals-helpers';
import { SwitchCodeOff } from './brms';
import { Exclude, FlagList } from './referrer-card';

export function Flags({
  manage,
  round,
  onOpen,
  onChanged,
}: {
  manage: boolean;
  round: number;
  onOpen: (referrer: Referrer) => void;
  onChanged: () => void;
}) {
  const [rows, setRows] = useState<OpsReferralRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const show = useCallback(
    (result: Awaited<ReturnType<typeof opsFetch<OpsReferralRow[]>>>) => {
      setFailed(!result.ok);
      if (result.ok) setRows(result.data);
    },
    [],
  );
  const load = useCallback(
    async () => show(await opsFetch<OpsReferralRow[]>(`${BASE}/flags`)),
    [show],
  );
  useEffect(() => {
    void opsFetch<OpsReferralRow[]>(`${BASE}/flags`).then(show);
  }, [show, round]);
  const done: Outcome = (state) => {
    setOutcome(state);
    onChanged();
  };
  return (
    <Card className="settings-section">
      <h2>Flags to look at</h2>
      <p className="tm-hint">
        A flag never blocks anyone, and the referrer is never told. Clear it
        once you’ve looked, or exclude the referral.
      </p>
      {outcome && <ActionOutcome outcome={outcome} />}
      {failed && (
        <LoadFailed dense title="Couldn’t load the flags" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      )}
      {!rows && !failed && <Skeleton label="Loading the flags" />}
      {rows?.length === 0 && (
        <EmptyWell title="No flags to look at" headingLevel={3}>
          <p>New flags appear here as referrals come in.</p>
        </EmptyWell>
      )}
      {rows && rows.length > 0 && (
        <div className="ops-table-wrap">
          <table
            className="ops-table ops-table--stack"
            aria-label="Flags to look at"
          >
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Referrer</th>
                <th scope="col">Flags</th>
                <th scope="col">Raised</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const open = row.flags.filter((flag) => !flag.clearedAt);
                return (
                  <tr key={row.id}>
                    <td data-label="Person">
                      <strong>{personName(row)}</strong>
                      <br />
                      <span className="tm-hint">{BASIS_WORDS[row.basis]}</span>
                    </td>
                    <td data-label="Referrer">
                      <span className="ops-mono">{row.referrerCode}</span>
                      <br />
                      <Button
                        variant="quiet"
                        onClick={() =>
                          onOpen({
                            id: row.referrerId,
                            label: `code ${row.referrerCode}`,
                          })
                        }
                      >
                        View referrer
                      </Button>
                    </td>
                    <td data-label="Flags">
                      <FlagList row={row} open />
                    </td>
                    <td data-label="Raised">
                      {open[0] ? when(open[0].raisedAt) : '—'}
                    </td>
                    <td data-label="Actions" className="ops-table__action">
                      {manage ? (
                        <div className="ops-actions">
                          {open.map((flag) => (
                            <ReasonAction
                              key={flag.id}
                              open={`Clear the ${FLAG_WORDS[flag.kind] ?? flag.kind} flag…`}
                              field="Why clear this flag?"
                              submit="Clear flag"
                              onSubmit={(reason) =>
                                act(
                                  `${BASE}/flags/${flag.id}/clear`,
                                  { reason },
                                  'clear',
                                  `Cleared the ${FLAG_WORDS[flag.kind] ?? flag.kind} flag on ${personName(row)}.`,
                                  done,
                                )
                              }
                            />
                          ))}
                          <Exclude row={row} onOutcome={done} />
                          {row.referrerCodeActive && (
                            <SwitchCodeOff
                              codeId={row.referrerCodeId}
                              code={row.referrerCode}
                              onOutcome={done}
                            />
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
