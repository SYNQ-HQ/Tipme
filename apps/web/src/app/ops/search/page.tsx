'use client';
import { lagosDateWords } from '@tipme/domain';
import Link from 'next/link';
import { useId } from 'react';
import { Button, Card, InputField, Slip } from '@tipme/ui';
import { can, useOpsAccess } from '@/lib/ops-client';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterSearch } from '@/components/ops/poster-search';
import { useOpsSearch } from '@/components/ops/use-ops-search';
import { TipRefund } from '@/components/ops/tip-refund';
import { Money } from '@/components/money';

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }).format(new Date(iso));

/** Admin search (PR-013): pages, tips, withdrawals and ledger entries. Ids and labels only. */
export default function OpsSearchPage() {
  // The dashboard_poster switch on: the poster Search (plan 2026-12-14-ops-poster-now), with the
  // same permission, read and words.
  if (useOpsPosterOn()) return <PosterSearch />;
  return <TodaysSearch />;
}

function TodaysSearch() {
  const id = useId();
  const access = useOpsAccess();
  const { query, setQuery, result, error, busy, find, total } = useOpsSearch();

  if (!can(access, 'search.view'))
    return (
      <Slip dense tone="neutral" title="Not part of your role">
        Searching needs the “search.view” permission.
      </Slip>
    );

  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Search</h1>
      <p className="tm-hint">
        A username or name, or the id or end of the reference of a tip,
        withdrawal or ledger entry. Searches are recorded in the audit log
        (without what you typed).
      </p>
      <form className="settings-form" onSubmit={(e) => void find(e)}>
        <InputField
          id={`${id}-q`}
          label="Search"
          type="search"
          autoComplete="off"
          spellCheck={false}
          maxLength={100}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          error={error || undefined}
        />
        <Button
          variant="continue"
          type="submit"
          disabled={busy}
          aria-busy={busy}
        >
          Search
        </Button>
      </form>
      {/* Only the count is announced, not every result. */}
      <p role="status" className="tm-hint">
        {result
          ? total === 0
            ? 'Nothing found.'
            : `${total} ${total === 1 ? 'result' : 'results'}.`
          : ''}
      </p>
      {result && (
        <div>
          {total === 0 ? null : (
            <>
              {result.pages.length > 0 && (
                <Card className="settings-section">
                  <h2>Pages</h2>
                  <ul className="activity-list">
                    {result.pages.map((p) => (
                      <li key={p.profileId}>
                        <Link
                          href={`/ops/pages?handle=${encodeURIComponent(p.handle)}`}
                        >
                          @{p.handle}
                        </Link>{' '}
                        · {p.displayName} · {p.plan === 'pro' ? 'Pro' : 'Free'}{' '}
                        ·{' '}
                        {p.suspended
                          ? 'Paused'
                          : p.pageState === 'live'
                            ? 'Live'
                            : 'Not live'}
                        {p.takenBackOn &&
                          ` · username taken back on ${lagosDateWords(new Date(p.takenBackOn))}`}
                      </li>
                    ))}
                  </ul>
                  <p className="tm-hint">
                    Each page opens in Pages, where its plan can be changed.
                  </p>
                </Card>
              )}
              {result.tips.length > 0 && (
                <Card className="settings-section">
                  <h2>Tips</h2>
                  <ul className="activity-list">
                    {result.tips.map((t) => (
                      <li key={t.tipId}>
                        <Money code minor={t.grossMinor} /> to{' '}
                        {t.handle ? `@${t.handle}` : 'a deleted page'} ·{' '}
                        {t.status} · {when(t.at)} · <code>{t.tipId}</code>
                        {t.status === 'SUCCEEDED' &&
                          can(access, 'payments.repair') && (
                            <TipRefund tipId={t.tipId} />
                          )}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {result.payouts.length > 0 && (
                <Card className="settings-section">
                  <h2>Withdrawals</h2>
                  <ul className="activity-list">
                    {result.payouts.map((o) => (
                      <li key={o.payoutId}>
                        <Money code minor={o.amountMinor} /> for{' '}
                        {o.handle ? `@${o.handle}` : 'a deleted page'} ·{' '}
                        {o.status} · {when(o.at)} · <code>{o.payoutId}</code>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {result.ledgerTransactions.length > 0 && (
                <Card className="settings-section">
                  <h2>Ledger entries</h2>
                  <ul className="activity-list">
                    {result.ledgerTransactions.map((l) => (
                      <li key={l.transactionId}>
                        {l.operationType} · {when(l.at)} ·{' '}
                        <code>{l.transactionId}</code>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
