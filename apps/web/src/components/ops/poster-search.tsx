'use client';
import { lagosDateWords } from '@tipme/domain';
import Link from 'next/link';
import { useState } from 'react';
import type { OpsSearchResult } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner } from '@/components/dashboard-poster';
import { Money } from '@/components/money';
import {
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { TipRefund } from '@/components/ops/tip-refund';
import { useOpsSearch } from '@/components/ops/use-ops-search';
import { formatNaira } from '@/lib/demo-amount';
import { can, useOpsAccess } from '@/lib/ops-client';
import { searchRows, searchTitle } from '@/lib/ops-poster';

// Admin search in the poster style (plan 2026-12-14-ops-poster-now; reference/admin.html
// SCREENS.find and osearch). Presentation only: the permission, the 2-character rule, the call and
// its audit record are today's (use-ops-search.ts). Every result is one row of one table; a row
// opens its sheet with today's details, the Pages link and the tip's refund.

const whenAt = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }).format(new Date(iso));

export function PosterSearch() {
  const access = useOpsAccess();
  const { query, setQuery, result, searched, error, busy, find, total } =
    useOpsSearch();
  const [opened, setOpened] = useState<string | null>(null);
  const may = can(access, 'search.view');
  const rows = searchRows(result, formatNaira);

  return (
    <div className="dp ops-now ops-search-poster">
      <PosterHead
        title="Search"
        chip="Search"
        hi="Find anything."
        big={<div className="ops-word dp-rl">Who?</div>}
        say={{
          text: 'A username or name, or the end of the reference of a tip, withdrawal or ledger entry.',
          highlight: 'end of the reference',
        }}
        sticker={{ kind: 'coin', tilt: -10, symbol: '₦' }}
      >
        {may ? (
          <form
            className="ops-search dp-rl"
            role="search"
            onSubmit={(e) => void find(e)}
          >
            <input
              type="search"
              aria-label="Search"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'ops-search-error' : undefined}
              placeholder="@username, a name, or …4F2A"
              autoComplete="off"
              spellCheck={false}
              maxLength={100}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="submit"
              className="dp-pill dp-pill-black"
              disabled={busy}
              aria-busy={busy}
            >
              Search
            </button>
          </form>
        ) : null}
        {may && error && (
          <p id="ops-search-error" className="ops-search-error" role="alert">
            {error}
          </p>
        )}
        {may && (
          <p className="ops-holdtip dp-rl">
            Searches are recorded in the audit log (without what you typed).
          </p>
        )}
      </PosterHead>
      {!may && (
        <div className="ops-banners">
          <Banner icon="lock" title="Not part of your role">
            Searching needs the “search.view” permission.
          </Banner>
        </div>
      )}
      {/* Only the count is announced, not every result. */}
      <p role="status" className="dp-sr">
        {result
          ? total === 0
            ? 'Nothing found.'
            : `${total} ${total === 1 ? 'result' : 'results'}.`
          : ''}
      </p>
      {result && (
        <OpsCard title={searchTitle(total, searched)}>
          {total === 0 ? (
            <p className="ops-mute">Nothing found.</p>
          ) : (
            <OpsTable
              label="Search results"
              head={['Kind', 'Match', 'Detail']}
              rows={rows.map((row) => ({
                key: row.key,
                cells: [row.kind, row.match, row.detail],
                onOpen: () => setOpened(row.key),
                openLabel: `${row.kind} ${row.match}. Open`,
              }))}
            />
          )}
        </OpsCard>
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={rows.find((row) => row.key === opened)?.kind ?? 'Result'}
        testId="search-sheet"
      >
        {opened && result && (
          <ResultSheet
            result={result}
            open={opened}
            mayRefund={can(access, 'payments.repair')}
          />
        )}
      </PosterSheet>
    </div>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ops-dps-row">
      <div className="ops-dps-txt">
        <b>{label}</b>
        <small>{children}</small>
      </div>
    </div>
  );
}

/** One result's details: today's words for it, and what today offers on it. */
function ResultSheet({
  result,
  open,
  mayRefund,
}: {
  result: OpsSearchResult;
  open: string;
  mayRefund: boolean;
}) {
  const [type, id] = [
    open.slice(0, open.indexOf(':')),
    open.slice(open.indexOf(':') + 1),
  ];
  const page =
    type === 'page' ? result.pages.find((p) => p.profileId === id) : null;
  const tip = type === 'tip' ? result.tips.find((t) => t.tipId === id) : null;
  const payout =
    type === 'payout' ? result.payouts.find((o) => o.payoutId === id) : null;
  const ledger =
    type === 'ledger'
      ? result.ledgerTransactions.find((l) => l.transactionId === id)
      : null;
  return (
    <div className="ops-dps-page ops-result">
      {page && (
        <>
          <Fact label="Page">
            @{page.handle} · {page.displayName}
          </Fact>
          <Fact label="Plan">{page.plan === 'pro' ? 'Pro' : 'Free'}</Fact>
          <Fact label="State">
            {page.suspended
              ? 'Paused'
              : page.pageState === 'live'
                ? 'Live'
                : 'Not live'}
          </Fact>
          {page.takenBackOn && (
            <Fact label="Username">
              Taken back on {lagosDateWords(new Date(page.takenBackOn))}
            </Fact>
          )}
          <p className="tm-hint">
            Each page opens in Pages, where its plan can be changed.
          </p>
          <Link
            className="dp-pill dp-pill-black ops-pill-sm"
            href={`/ops/pages?handle=${encodeURIComponent(page.handle)}`}
          >
            Open in Pages
          </Link>
        </>
      )}
      {tip && (
        <>
          <Fact label="Amount">
            <Money code minor={tip.grossMinor} />
          </Fact>
          <Fact label="To">
            {tip.handle ? `@${tip.handle}` : 'a deleted page'}
          </Fact>
          <Fact label="Status">{tip.status}</Fact>
          <Fact label="When">{whenAt(tip.at)}</Fact>
          <Fact label="Reference">
            <code>{tip.tipId}</code>
          </Fact>
          {tip.status === 'SUCCEEDED' && mayRefund && (
            <TipRefund tipId={tip.tipId} />
          )}
        </>
      )}
      {payout && (
        <>
          <Fact label="Amount">
            <Money code minor={payout.amountMinor} />
          </Fact>
          <Fact label="For">
            {payout.handle ? `@${payout.handle}` : 'a deleted page'}
          </Fact>
          <Fact label="Status">{payout.status}</Fact>
          <Fact label="When">{whenAt(payout.at)}</Fact>
          <Fact label="Reference">
            <code>{payout.payoutId}</code>
          </Fact>
        </>
      )}
      {ledger && (
        <>
          <Fact label="Operation">{ledger.operationType}</Fact>
          <Fact label="When">{whenAt(ledger.at)}</Fact>
          <Fact label="Reference">
            <code>{ledger.transactionId}</code>
          </Fact>
        </>
      )}
    </div>
  );
}
