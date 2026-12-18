'use client';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import type { OpsCollectHeldRecipient } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Tape } from '@/components/dashboard-poster';
import { Money } from '@/components/money';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  useCollectOverview,
  useNameChange,
  type NameChangeValues,
} from '@/components/ops/collect-overview';
import {
  ConfirmSheet,
  GiantNaira,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { COLLECT_TABS, PAUSED_WORDS, daysWords } from '@/lib/collect-ops-words';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { heldRow } from '@/lib/ops-poster';

// The admin You collect in the poster style (plan 2026-12-14-ops-poster-money; reference/admin.html
// OT.collect). Presentation only: the four reads and the verified-name change are today's
// (collect-overview.tsx). Its sub-pages aren't drawn in the reference: they keep today's content on
// the card, reached from the filter row (today's tabs) and the stamps (today's tiles).

const HI = 'TipMe is holding';

export function PosterCollect() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const access = useOpsAccess();
  const { state, failed, load, open, ngn } = useCollectOverview();
  const [opened, setOpened] = useState<OpsCollectHeldRecipient | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const links = COLLECT_TABS.filter(
    (tab) => tab.href !== '/ops/collect' && can(access, tab.needs),
  );
  const recipients = state?.held.recipients ?? [];

  return (
    <div ref={root} className="dp ops-now ops-money-poster">
      <PosterHead
        title="You collect"
        chip="You collect · needs a fresh code"
        hi={HI}
        big={
          <GiantNaira
            minor={state ? (ngn?.heldMinor ?? '0') : null}
            label={HI}
          />
        }
        say={{
          text: 'Taken on TipMe’s own payment partner account and held for each recipient until it pays them.',
          highlight: 'held for each recipient',
        }}
        sticker={{ kind: 'coin', tilt: 12, symbol: '₦' }}
      >
        {/* The total is the ledger's own sum; the table below lists people only. */}
        {state && (
          <p className="ops-since dp-rl">
            From the ledger: people, businesses and organisations together.
          </p>
        )}
        {state && (
          <div className="dp-stamps dp-rl">
            <Link className="dp-stamp ops-lstamp" href="/ops/collect/held">
              <span>Held for</span>
              <b className="dp-num">{state.held.recipients.length}</b>
              <small>
                recipient{state.held.recipients.length === 1 ? '' : 's'}
              </small>
            </Link>
            <Link
              className="dp-stamp ops-lstamp"
              href="/ops/collect/transfers?status=review"
            >
              <span>Transfers in review</span>
              <b className="dp-num">{state.review.length}</b>
              <small>tap to open</small>
            </Link>
            <Link className="dp-stamp ops-lstamp" href="/ops/collect/disputes">
              <span>Open disputes</span>
              <b className="dp-num">{open?.length ?? 0}</b>
              <small>tap to open</small>
            </Link>
            <Link className="dp-stamp ops-lstamp" href="/ops/collect/unclaimed">
              <span>Past the holding cap</span>
              <b className="dp-num">{state.unclaimed.length}</b>
              <small>tap to open</small>
            </Link>
          </div>
        )}
      </PosterHead>
      {stamp}
      <Tape
        items={recipients.map((row) => ({
          id: row.profileId,
          content: heldRow(row).recipient,
        }))}
        tone="black"
        angle={-2.2}
      />
      {links.length > 0 && (
        <nav aria-label="You collect" className="ops-fil dp-rv">
          {links.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              className="dp-pill ops-pill-chip ops-pill-sm"
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      )}
      {failed && (
        <div className="ops-banners">
          <Banner icon="info" title="Couldn’t load You collect">
            Your role may not include it, or the connection failed.{' '}
            <button
              type="button"
              className="ops-link"
              onClick={() => void load()}
            >
              Try again
            </button>
          </Banner>
        </div>
      )}
      {!state && !failed && (
        <p className="ops-mute" role="status">
          Loading You collect
        </p>
      )}
      {outcome && (
        <div className="ops-dps-page ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      {state && (
        <OpsCard
          title="Held for recipients"
          right={
            <span className="ops-mute">
              {recipients.length} recipient{recipients.length === 1 ? '' : 's'}
            </span>
          }
        >
          {recipients.length === 0 ? (
            <p className="ops-mute">TipMe holds nothing for anyone now.</p>
          ) : (
            <OpsTable
              label="Held for recipients"
              head={['Recipient', 'Held', 'Since', 'State']}
              rows={recipients.map((row) => {
                const cells = heldRow(row);
                return {
                  key: row.profileId,
                  cells: [
                    cells.recipient,
                    <Money key="h" minor={cells.heldMinor} />,
                    cells.since,
                    <HeldStates key="s" states={cells.states} />,
                  ],
                  onOpen: () => setOpened(row),
                  openLabel: `${cells.recipient}. Open`,
                };
              })}
            />
          )}
        </OpsCard>
      )}
      {can(access, 'recoveries.manage') && (
        <NameChangeCard
          onOutcome={(next) => {
            setOutcome(next);
            if (next.kind === 'waiting') fire('SENT FOR APPROVAL');
          }}
        />
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened ? heldRow(opened).recipient : 'Recipient'}
        testId="held-sheet"
      >
        {opened && <HeldFacts row={opened} />}
      </PosterSheet>
    </div>
  );
}

/** Every badge today's Held page shows for a recipient, side by side. */
function HeldStates({
  states,
}: {
  states: ReturnType<typeof heldRow>['states'];
}) {
  return (
    <span className="ops-tags">
      {states.map((state) => (
        <span key={state.label} className={`ops-tag ops-${state.tone}`}>
          {state.label}
        </span>
      ))}
    </span>
  );
}

/** A held recipient in its sheet: the Held page's facts for them. */
function HeldFacts({ row }: { row: OpsCollectHeldRecipient }) {
  const cells = heldRow(row);
  const facts: [string, React.ReactNode][] = [
    ['Held', <Money key="h" minor={row.heldMinor} />],
    ['Oldest tip held', row.oldestTipAt ? when(row.oldestTipAt) : '—'],
    // S4: the holding cap's own clock (a refund never moves it); Days left counts from it.
    [
      'Pause clock started',
      row.clockStartedAt ? when(row.clockStartedAt) : '—',
    ],
    ['Days left', row.daysLeft === null ? '—' : daysWords(row.daysLeft)],
    ['Reminders', String(row.remindersSent)],
    ['Page', row.pausedReason ? PAUSED_WORDS[row.pausedReason] : 'Taking tips'],
  ];
  return (
    <div className="ops-dps-page">
      <p>
        <HeldStates states={cells.states} />
      </p>
      {facts.map(([label, value]) => (
        <div key={label} className="ops-dps-row">
          <div className="ops-dps-txt">
            <b>{label}</b>
            <small>{value}</small>
          </div>
        </div>
      ))}
      {row.nameRecheckSince && (
        <p className="tm-hint">
          Transfers wait for their bank details again (name changed{' '}
          {when(row.nameRecheckSince)})
        </p>
      )}
      <p>
        <Link href="/ops/collect/held">See all held money</Link>
      </p>
    </div>
  );
}

const EMPTY: NameChangeValues = { handle: '', first: '', last: '', reason: '' };

/**
 * Support's change of a verified name, as the reference's card: today's fields and checks, then
 * "Hold to ask for this change" (or Enter) → Are you sure? → today's request. A second person decides.
 */
function NameChangeCard({
  onOutcome,
}: {
  onOutcome: (state: ActionOutcomeState) => void;
}) {
  const id = useId();
  const change = useNameChange();
  const [values, setValues] = useState(EMPTY);
  const [asking, setAsking] = useState<string | null>(null);
  const field = (name: keyof NameChangeValues) => ({
    id: `${id}-${name}`,
    value: values[name],
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => setValues((was) => ({ ...was, [name]: event.target.value })),
  });

  return (
    <OpsCard title="Change a verified name">
      <div className="ops-fields">
        <p className="ops-hint">
          Only after checking it with the person. The name stays locked, and the
          payment partner checks the new name when they add their bank details
          again; transfers to them wait until then.
        </p>
        <div className="ops-field">
          <label htmlFor={`${id}-handle`}>Page username</label>
          <input className="ops-inp" {...field('handle')} />
        </div>
        <div className="ops-grid ops-grid-tight">
          <div className="ops-field ops-c6">
            <label htmlFor={`${id}-first`}>
              First name, as on their bank account
            </label>
            <input className="ops-inp" autoComplete="off" {...field('first')} />
          </div>
          <div className="ops-field ops-c6">
            <label htmlFor={`${id}-last`}>
              Last name, as on their bank account
            </label>
            <input className="ops-inp" autoComplete="off" {...field('last')} />
          </div>
        </div>
        <div className="ops-field">
          <label htmlFor={`${id}-reason`}>What you checked</label>
          <textarea
            className="ops-inp ops-why"
            maxLength={500}
            aria-describedby={`${id}-reason-hint`}
            {...field('reason')}
          />
          <p id={`${id}-reason-hint`} className="ops-hint">
            Recorded in the audit log with your name and the time. The names are
            not.
          </p>
        </div>
        {change.error && asking === null && (
          <p role="alert" className="ops-error">
            <strong>Not done.</strong> {change.error}
          </p>
        )}
        <HoldPill
          label="Hold to ask for this change"
          name="Hold to ask for this change: a verified name"
          onDone={() => {
            const checked = change.check(values);
            change.setError(checked.error ?? '');
            if (checked.error === null) setAsking(checked.body.handle);
          }}
        />
      </div>
      <ConfirmSheet
        open={asking !== null}
        testId="name-change-confirm"
        what={`Ask to change @${asking ?? ''}’s verified name. It waits for a second person when someone else can approve it.`}
        yes="Yes, ask for it"
        busy={change.busy}
        error={asking !== null ? change.error : ''}
        onClose={() => {
          setAsking(null);
          change.setError('');
        }}
        onYes={() =>
          void change
            .send(values, () => setValues(EMPTY))
            .then((next) => {
              if (!next) return;
              setAsking(null);
              onOutcome(next);
            })
        }
      />
    </OpsCard>
  );
}
