'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { OpsFeeWaiverRule } from '@tipme/contracts';
import { FEE_WAIVER_STAFF_COPY as C } from '@tipme/contracts/copy';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Pill, Tape } from '@/components/dashboard-poster';
import {
  AccountFeeWaivers,
  WaiverCost,
} from '@/components/ops/account-fee-waivers';
import {
  approvedByWords,
  endWords,
  payerWords,
  setByWords,
  useFeeWaivers,
  UUID,
  whoWords,
} from '@/components/ops/fee-waiver-rules';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { when } from '@/lib/ops-client';
import { listCount } from '@/lib/ops-poster';

// The admin Fee waivers in the poster style (plan 2026-12-14-ops-poster-money; reference/admin.html
// OT.waivers). Presentation only: the read and the words are today's (fee-waiver-rules.tsx); every
// change is made where it is today (Fees → Who pays, an account's own waivers).

const HI = 'Rules in force:';

type Opened = { rule: OpsFeeWaiverRule; upcoming: boolean };

export function PosterWaivers() {
  // An organisation's page links here with it chosen, to set who pays its withdrawal fee.
  const organisationId = useSearchParams().get('organisation');
  const { state, failed, load } = useFeeWaivers();
  const [opened, setOpened] = useState<Opened | null>(null);
  const cols = C.columns;

  const rows = (rules: OpsFeeWaiverRule[], upcoming: boolean) =>
    rules.map((rule) => {
      const who = whoWords(rule);
      return {
        key: rule.id,
        cells: [
          // Giving's rules are stored and nothing reads them yet: the row says so, as today's.
          rule.kind === 'giving' && rule.scope === 'kind'
            ? `${who} ${C.notLive}`
            : who,
          C.fees[rule.fee],
          payerWords(rule),
          ...(upcoming ? [when(rule.startsAt)] : []),
          endWords(rule),
          setByWords(rule),
          approvedByWords(rule),
        ],
        onOpen: () => setOpened({ rule, upcoming }),
        openLabel: `${who}, ${C.fees[rule.fee]}. Open`,
      };
    });

  return (
    <div className="dp ops-now ops-money-poster">
      <PosterHead
        title={C.listTitle}
        chip={C.listTitle}
        hi={HI}
        big={
          <GiantCount
            value={listCount(state ? state.inForce.length : null)}
            label={HI}
          />
        }
        say={{
          // The count is today's In force: every rule, waivers and opt-outs alike.
          text: 'Every rule in force, a waiver or not: who it is for, who pays, when it ends.',
          highlight: 'a waiver or not',
        }}
        sticker={{ kind: 'coin', tilt: 12, symbol: '₦' }}
      >
        <div className="ops-lacts dp-rl">
          <Pill tone="outline" href="/ops/plan-fees">
            {C.backToFees}
          </Pill>
        </div>
      </PosterHead>
      <Tape
        items={(state?.inForce ?? []).map((rule) => ({
          id: rule.id,
          content: whoWords(rule),
        }))}
        tone="black"
        angle={-2.2}
      />
      {(failed ||
        state?.tipWaiversPaused ||
        (state && state.waitingRequestIds.length > 0)) && (
        <div className="ops-banners">
          {failed && (
            <Banner icon="info" title="Couldn’t load the waivers">
              Your role may not include them, or the connection failed.{' '}
              <button
                type="button"
                className="ops-link"
                onClick={() => void load()}
              >
                Try again
              </button>
            </Banner>
          )}
          {state?.tipWaiversPaused && (
            <Banner icon="info" title={C.pausedTitle}>
              {C.pausedBody}
            </Banner>
          )}
          {state && state.waitingRequestIds.length > 0 && (
            <Banner icon="info" title="Waiting for a second person">
              {C.waiting(state.waitingRequestIds.length)}{' '}
              <Link href="/ops/approvals">See it in Approvals</Link>
            </Banner>
          )}
        </div>
      )}
      {!state && !failed && (
        <p className="ops-mute" role="status">
          Loading the waivers
        </p>
      )}
      {state && (
        <>
          {organisationId !== null && UUID.test(organisationId) && (
            <div className="ops-dps-page ops-today">
              <AccountFeeWaivers owner={{ organisationId }} />
            </div>
          )}
          <OpsCard
            title={C.inForce}
            right={
              <span className="ops-mute">{state.inForce.length} in force</span>
            }
          >
            {state.inForce.length === 0 ? (
              <p className="ops-mute">
                {C.noneInForce}. {C.hint}
              </p>
            ) : (
              <OpsTable
                label={`${C.inForce}: every rule`}
                head={[
                  cols.who,
                  cols.fee,
                  cols.payer,
                  cols.ends,
                  cols.setBy,
                  cols.approvedBy,
                ]}
                rows={rows(state.inForce, false)}
              />
            )}
          </OpsCard>
          <OpsCard title={C.upcoming}>
            {state.upcoming.length === 0 ? (
              <p className="ops-mute">
                {C.noneUpcoming}. {C.noneUpcomingBody}
              </p>
            ) : (
              <OpsTable
                label={`${C.upcoming}: every rule`}
                head={[
                  cols.who,
                  cols.fee,
                  cols.payer,
                  cols.starts,
                  cols.ends,
                  cols.setBy,
                  cols.approvedBy,
                ]}
                rows={rows(state.upcoming, true)}
              />
            )}
          </OpsCard>
        </>
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened ? whoWords(opened.rule) : C.listTitle}
        testId="fee-waiver-sheet"
      >
        {opened && <RuleFacts {...opened} />}
      </PosterSheet>
    </div>
  );
}

/** A rule's facts in its sheet: today's columns, each a row. */
function RuleFacts({
  rule,
  upcoming,
}: {
  rule: OpsFeeWaiverRule;
  upcoming: boolean;
}) {
  const cols = C.columns;
  const facts: [string, React.ReactNode][] = [
    [cols.fee, C.fees[rule.fee]],
    [cols.payer, payerWords(rule)],
    ...(upcoming
      ? ([[cols.starts, when(rule.startsAt)]] as [string, React.ReactNode][])
      : []),
    [cols.ends, endWords(rule)],
    [cols.setBy, setByWords(rule)],
    [cols.approvedBy, approvedByWords(rule)],
    ...(upcoming
      ? []
      : ([[cols.cost, <WaiverCost key="c" cost={rule.cost} />]] as [
          string,
          React.ReactNode,
        ][])),
    [cols.reason, rule.reason],
  ];
  return (
    <div className="ops-dps-page">
      {rule.kind === 'giving' && rule.scope === 'kind' && (
        <p className="tm-hint">{C.notLive}</p>
      )}
      {facts.map(([label, value]) => (
        <div key={label} className="ops-dps-row">
          <div className="ops-dps-txt">
            <b>{label}</b>
            <small>{value}</small>
          </div>
        </div>
      ))}
    </div>
  );
}
