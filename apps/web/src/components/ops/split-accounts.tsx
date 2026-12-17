'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type {
  OpsSplitAccount,
  OpsSplitAccountReading,
  OpsSplitAccounts,
} from '@tipme/contracts';
import { Badge } from '@tipme/ui';
import { SPLIT_OUTCOME_LABELS, when } from '@/lib/ops-client';
import { opsFetch } from '@/lib/ops-staff-api';

// Split accounts' reads, moved out of the page unchanged (plan 2026-12-14-ops-poster-money) so
// today's page and the poster Split accounts use one path.

export const SPLIT_PATH = '/v1/ops/split-accounts';

export const splitOwnerKey = (item: OpsSplitAccount) =>
  item.owner.profileId ?? item.owner.businessId ?? '';

/** Every split account, a page at a time (Show more follows the cursor). */
export function useSplitAccounts() {
  const [items, setItems] = useState<OpsSplitAccount[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const show = useCallback(
    (result: Awaited<ReturnType<typeof opsFetch<OpsSplitAccounts>>>) => {
      setFailed(!result.ok);
      if (result.ok) {
        setItems(result.data.items);
        setCursor(result.data.nextCursor);
      }
    },
    [],
  );
  const load = useCallback(
    async () => show(await opsFetch<OpsSplitAccounts>(SPLIT_PATH)),
    [show],
  );
  useEffect(() => {
    void opsFetch<OpsSplitAccounts>(SPLIT_PATH).then(show);
  }, [show]);
  const more = async () => {
    if (!cursor) return;
    const result = await opsFetch<OpsSplitAccounts>(
      `${SPLIT_PATH}?cursor=${encodeURIComponent(cursor)}`,
    );
    if (!result.ok) return setFailed(true);
    setItems((now) => [...(now ?? []), ...result.data.items]);
    setCursor(result.data.nextCursor);
  };
  return { items, cursor, failed, load, more };
}

/** Each provider's balance of one owner's account, read now (audited). */
export function useSplitRead(item: OpsSplitAccount) {
  const [reading, setReading] = useState<
    OpsSplitAccountReading[] | 'busy' | 'failed' | null
  >(null);
  const business = Boolean(item.owner.businessId);
  const read = async () => {
    setReading('busy');
    const result = await opsFetch<OpsSplitAccountReading[]>(
      `${SPLIT_PATH}/read`,
      {
        method: 'POST',
        body: business
          ? { businessId: item.owner.businessId }
          : { profileId: item.owner.profileId },
      },
    );
    setReading(result.ok ? result.data : 'failed');
  };
  const now = Array.isArray(reading)
    ? new Map(reading.map((row) => [row.provider, row.availableMinor]))
    : null;
  return { reading, read, now };
}

/**
 * The latest daily check. A short check opens an issue only when its re-read agrees, so a short
 * with no open issue says it wasn't confirmed, rather than leaving staff to look for one.
 */
export function SplitCheck({ item }: { item: OpsSplitAccount }) {
  const check = item.lastCheck;
  if (!check) return <span className="tm-hint">Not checked yet</span>;
  return (
    <span className="ops-split-check">
      <span className="ops-split-providers__name">
        <Badge>{SPLIT_OUTCOME_LABELS[check.outcome] ?? check.outcome}</Badge>
        <span className="tm-hint">{when(check.checkedAt)}</span>
      </span>
      {check.outcome === 'short' &&
        (item.openIssueId ? (
          <Link href={`/ops/issues/${item.openIssueId}`}>
            See the open issue
          </Link>
        ) : (
          <span className="tm-hint">
            No open issue: not confirmed on recheck, or already resolved
          </span>
        ))}
    </span>
  );
}
