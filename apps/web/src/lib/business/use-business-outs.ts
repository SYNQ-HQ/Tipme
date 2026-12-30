'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { WithdrawalRow, WithdrawalsPage } from '@tipme/contracts';
import { useBusinessRevision } from '@/lib/business/use-business-live';
import { apiFetch } from '@/lib/session-client';

const pageOf = (businessId: string, cursor: string | null) =>
  apiFetch<WithdrawalsPage>(
    `/v1/me/businesses/${encodeURIComponent(businessId)}/withdrawals${
      cursor ? `?${new URLSearchParams({ cursor })}` : ''
    }`,
  );

/** A business's withdrawals, newest first, a page at a time. `rows` is null until the first of them is read. */
export function useBusinessOuts(businessId: string) {
  const [list, setList] = useState<WithdrawalsPage | null>(null);
  const [failed, setFailed] = useState(false);
  // Read again, or a page more: only the last one asked for counts.
  const asked = useRef(0);
  const read = useCallback(
    (after: WithdrawalsPage | null) => {
      const me = (asked.current += 1);
      return pageOf(businessId, after?.nextCursor ?? null).then((answer) => {
        if (me !== asked.current) return;
        setFailed(!answer.ok);
        if (answer.ok)
          setList({
            items: [...(after?.items ?? []), ...answer.data.items],
            nextCursor: answer.data.nextCursor,
          });
      });
    },
    [businessId],
  );
  const reload = useCallback(() => read(null), [read]);
  const revision = useBusinessRevision();
  useEffect(() => void reload(), [reload, revision]);
  const rows: WithdrawalRow[] | null = list?.items ?? null;
  const next = list?.nextCursor ?? null;
  return {
    rows,
    failed,
    reload,
    next,
    more: next ? () => void read(list) : null,
  };
}
