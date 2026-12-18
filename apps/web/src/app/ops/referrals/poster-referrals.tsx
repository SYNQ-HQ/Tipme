'use client';
import { useCallback, useRef, useState } from 'react';
import type { OpsBrmSummary } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Tape } from '@/components/dashboard-poster';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { can, useOpsAccess } from '@/lib/ops-client';
import { brmRow, listCount } from '@/lib/ops-poster';
import { plainDay } from '@/lib/referral-dates';
import { BrmActions, MakeBrm, useBrms } from './brms';
import { Flags } from './flags';
import { ReferrerCard } from './referrer-card';
import { Rule } from './rule';
import type { Referrer } from './ops-referrals-helpers';

// The admin Referrals in the poster style (plan 2026-12-14-ops-poster-people; reference/admin.html
// OT.referrals). Presentation only: the BRM counts and every change (make, end, custom code, code
// off), the referrer card, the flags and the rule are today's (brms.tsx and its neighbours).

const HI = 'Brand relationship managers:';

export function PosterReferrals() {
  const access = useOpsAccess();
  const manage = can(access, 'referrals.manage');
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const [referrer, setReferrer] = useState<Referrer | null>(null);
  // Any change: the BRM counts, the open referrer and the flag queue read again.
  const [round, setRound] = useState(0);
  const changed = useCallback(() => setRound((n) => n + 1), []);
  const referrerCard = useRef<HTMLHeadingElement>(null);
  const { range, rows, failed, pick } = useBrms(round);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const [making, setMaking] = useState<{
    displayName: string;
    accountId?: string;
  } | null>(null);
  const [opened, setOpened] = useState<OpsBrmSummary | null>(null);

  const open = (next: Referrer) => {
    setOpened(null);
    setReferrer(next);
    requestAnimationFrame(() => referrerCard.current?.focus());
  };
  const told = (state: ActionOutcomeState) => {
    setOutcome(state);
    if (state.kind === 'waiting') fire('SENT FOR APPROVAL');
    changed();
  };

  return (
    <div ref={root} className="dp ops-now ops-referrals-poster">
      <PosterHead
        title="Referrals"
        chip="Referrals"
        hi={HI}
        big={
          <GiantCount value={listCount(rows ? rows.length : null)} label={HI} />
        }
        say={{
          text: 'Counts are the stages reached between the two days, both included.',
          highlight: 'between the two days',
        }}
        sticker={{ kind: 'heart', tilt: 12 }}
      />
      {stamp}
      <Tape
        items={(rows ?? []).map((row) => ({
          id: row.accountId,
          content: row.displayName,
        }))}
        tone="black"
        angle={-2.2}
      />
      {outcome && (
        <div className="ops-dps-page ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      <form className="ops-fil dp-rv" onSubmit={pick} aria-label="BRM dates">
        <input
          className="ops-inp"
          name="from"
          type="date"
          aria-label="From"
          defaultValue={range.from}
          required
        />
        <input
          className="ops-inp"
          name="to"
          type="date"
          aria-label="To"
          defaultValue={range.to}
          required
        />
        <button type="submit" className="dp-pill ops-pill-chip ops-pill-sm">
          Show
        </button>
        {manage && (
          <button
            type="button"
            className="dp-pill ops-pill-chip ops-pill-sm"
            aria-haspopup="dialog"
            onClick={() => setMaking({ displayName: '' })}
          >
            Make someone a BRM…
          </button>
        )}
      </form>
      <p className="ops-holdtip">
        Excluded referrals never count. Nothing here works out a reward.
      </p>
      {failed && (
        <div className="ops-banners">
          <Banner icon="info" title="Couldn’t load the BRMs">
            {failed}
          </Banner>
        </div>
      )}
      {!rows && !failed && (
        <p className="ops-mute" role="status">
          Loading the BRMs
        </p>
      )}
      {rows && (
        <OpsCard title="BRMs">
          {rows.length === 0 ? (
            <p className="ops-mute">
              No BRMs in these days. A BRM shows here for any day their period
              covers.
            </p>
          ) : (
            <OpsTable
              label="BRMs"
              head={[
                'BRM',
                'Period',
                'Signed up',
                'Page live',
                'First tip',
                'Qualified',
              ]}
              rows={rows.map((row) => {
                const cells = brmRow(row);
                return {
                  key: row.accountId,
                  cells: [
                    cells.name,
                    `${plainDay(row.startsOn)} to ${row.endsOn ? plainDay(row.endsOn) : 'now'}`,
                    cells.signedUp,
                    cells.pageLive,
                    cells.firstTip,
                    cells.qualified,
                  ],
                  onOpen: () => setOpened(row),
                  openLabel: `${cells.name}. Open`,
                };
              })}
            />
          )}
        </OpsCard>
      )}
      <div className="ops-dps-page ops-today ops-referrals">
        <ReferrerCard
          manage={manage}
          referrer={referrer}
          round={round}
          onPick={open}
          onChanged={changed}
          heading={referrerCard}
        />
        <Flags
          manage={manage}
          round={round}
          onOpen={open}
          onChanged={changed}
        />
        <Rule manage={manage} />
      </div>
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened?.displayName ?? 'BRM'}
        testId="brm-sheet"
      >
        {opened && (
          <div className="ops-dps-page ops-brm">
            <div className="ops-dps-row">
              <div className="ops-dps-txt">
                <b>Code</b>
                <small className="ops-mono">
                  {opened.code || 'No code yet'}
                  {opened.code && !opened.codeActive ? ' · Code off' : ''}
                </small>
              </div>
            </div>
            <div className="ops-dps-row">
              <div className="ops-dps-txt">
                <b>Period</b>
                <small>
                  {plainDay(opened.startsOn)} to{' '}
                  {opened.endsOn ? plainDay(opened.endsOn) : 'now'}
                </small>
              </div>
            </div>
            <BrmActions
              row={opened}
              manage={manage}
              onOpen={open}
              onAgain={() => {
                setOpened(null);
                setMaking({
                  displayName: opened.displayName,
                  accountId: opened.accountId,
                });
              }}
              onOutcome={(state) => {
                setOpened(null);
                told(state);
              }}
            />
          </div>
        )}
      </PosterSheet>
      <PosterSheet
        open={making !== null}
        onClose={() => setMaking(null)}
        title="Make someone a BRM"
        testId="make-brm-sheet"
      >
        {making && (
          <div className="ops-dps-page">
            <MakeBrm
              key={making.accountId ?? making.displayName}
              displayName={making.displayName}
              accountId={making.accountId}
              onCancel={() => setMaking(null)}
              onOutcome={(state) => {
                setMaking(null);
                told(state);
              }}
            />
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
