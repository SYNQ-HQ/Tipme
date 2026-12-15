'use client';
import { useEffect, useState } from 'react';
import type { WhatsNewList } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { newestLiveAt } from '@/lib/whats-new';
import { useWhatsNew } from '@/components/dashboard/whats-new-context';

/**
 * What's new's list, as today's page and the poster's both read it: the approved updates, newest
 * first. An API from before What's new has nothing to show (404 is empty); another failure is
 * 'error'. Opening it marks the updates seen on every device when there are unseen ones.
 */
export function useWhatsNewList(): {
  list: WhatsNewList | null | 'error';
  reload: () => void;
} {
  const { markSeen } = useWhatsNew();
  const [list, setList] = useState<WhatsNewList | null | 'error'>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    void apiFetch<WhatsNewList>('/v1/me/whats-new').then((result) => {
      if (result.ok) setList(result.data);
      // An API from before What's new has nothing to show yet.
      else if (result.status === 404) setList({ entries: [], unseen: 0 });
      else setList('error');
    });
  }, [round]);

  const through = list && list !== 'error' ? newestLiveAt(list.entries) : null;
  const unseen = list && list !== 'error' ? list.unseen : 0;
  useEffect(() => {
    if (through && unseen > 0) void markSeen(through);
  }, [through, unseen, markSeen]);

  return {
    list,
    reload: () => {
      setList(null);
      setRound((n) => n + 1);
    },
  };
}
