'use client';
import type { OpsSplitAccount } from '@tipme/contracts';
import { Badge, Button, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import {
  SplitCheck,
  splitOwnerKey,
  useSplitAccounts,
  useSplitRead,
} from '@/components/ops/split-accounts';
import { PROVIDER_ROLE_LABELS } from '@/lib/ops-client';
import { PosterSplit } from './poster-split';

/**
 * Split accounts (per-provider balances, spec §7): each owner whose money is at more than one
 * configured payment provider, with the ledger's available, what is queued at each provider and the
 * last daily check. Staff may read each provider's balance now (audited). Staff screens may name
 * providers; users never see them.
 */
export default function SplitAccountsPage() {
  // The dashboard_poster switch on: the poster Split accounts (plan 2026-12-14-ops-poster-money),
  // with the same reads.
  if (useOpsPosterOn()) return <PosterSplit />;
  return <TodaysSplitAccounts />;
}

function TodaysSplitAccounts() {
  const { items, cursor, failed, load, more } = useSplitAccounts();

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Split accounts</h1>
      <p>
        People and businesses whose money is held at more than one payment
        provider. Withdrawals are always capped by the ledger; each provider’s
        figures are read once a day, and you can read them now.
      </p>
      {failed && (
        <LoadFailed dense title="Couldn’t load split accounts" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      )}
      {!items && !failed && <Skeleton label="Loading split accounts" />}
      {items?.length === 0 && (
        <EmptyWell title="No split accounts">
          <p>Everyone’s money is at one payment provider.</p>
        </EmptyWell>
      )}
      {items && items.length > 0 && (
        <div className="ops-table-wrap">
          <table
            className="ops-table ops-table--stack"
            aria-label="Split accounts"
          >
            <thead>
              <tr>
                <th scope="col">Owner</th>
                <th scope="col">Ledger available</th>
                <th scope="col">Providers</th>
                <th scope="col">Last check</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <SplitRow key={splitOwnerKey(item)} item={item} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cursor && (
        <Button variant="secondary" onClick={() => void more()}>
          Show more
        </Button>
      )}
    </section>
  );
}

function SplitRow({ item }: { item: OpsSplitAccount }) {
  const { reading, read, now } = useSplitRead(item);
  const business = Boolean(item.owner.businessId);
  const name = item.owner.handle
    ? `${business ? '' : '@'}${item.owner.handle}`
    : business
      ? 'A business'
      : 'No page';
  return (
    <tr data-testid="split-account">
      <td data-label="Owner">
        <span className="ops-split-owner">
          <strong>{name}</strong>
          {business && <Badge>Business</Badge>}
        </span>
      </td>
      <td data-label="Ledger available">
        <Money minor={item.ledgerMinor} />
      </td>
      <td data-label="Providers">
        <ul className="ops-split-providers">
          {item.providers.map((row) => (
            <li key={row.provider}>
              <span className="ops-split-providers__name">
                <span className="ops-mono">{row.provider}</span>
                <Badge>{PROVIDER_ROLE_LABELS[row.role] ?? row.role}</Badge>
              </span>
              <span className="tm-hint">
                Queued <Money minor={row.queuedMinor} />
                {now && (
                  <>
                    {' · holds '}
                    {now.get(row.provider) == null ? (
                      'couldn’t be read'
                    ) : (
                      <Money minor={now.get(row.provider)!} />
                    )}
                    {' now'}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </td>
      <td data-label="Last check">
        <SplitCheck item={item} />
      </td>
      <td className="ops-table__action">
        <Button
          variant="secondary"
          className="ops-split-read"
          disabled={reading === 'busy'}
          onClick={() => void read()}
        >
          {reading === 'busy' ? 'Reading…' : 'Read balances now'}
        </Button>
        {reading === 'failed' && (
          <Slip dense tone="error" title="Couldn’t read the balances">
            Please try again in a minute.
          </Slip>
        )}
      </td>
    </tr>
  );
}
