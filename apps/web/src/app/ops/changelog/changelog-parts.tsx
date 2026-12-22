'use client';
// The Changelog list's logic, lifted unchanged out of page.tsx so today's page and the poster
// Changelog (plan 2026-12-14-ops-poster-record) share one path: who may read it, the view, the
// read and Show older.
import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { OpsChangelogList, OpsChangelogView } from '@tipme/contracts';
import { changelogView } from '@/lib/changelog-words';
import { can, useOpsAccess } from '@/lib/ops-client';
import { refusalWords } from '@/lib/ops-answers';
import { opsFetch } from '@/lib/ops-staff-api';

export const EMPTY: Record<OpsChangelogView, { title: string; text: string }> =
  {
    all: {
      title: 'No merged pull requests yet.',
      text: 'Each pull request merged into dev appears here as a draft.',
    },
    drafts: {
      title: 'No drafts.',
      text: 'Nothing is waiting to be written or approved for users.',
    },
    users: {
      title: 'Nothing approved for users yet.',
      text: 'Approved entries show here, and in What’s new once they are live.',
    },
    staff: {
      title: 'No staff-only entries.',
      text: 'Entries with no text for users are recorded here.',
    },
    developers: {
      title: 'No entries for developers.',
      text: 'Entries tagged Developers show on docs.usetipme.xyz/whats-new once live.',
    },
  };

export function useChangelogList() {
  const access = useOpsAccess();
  const allowed =
    can(access, 'changelog.edit') || can(access, 'changelog.publish');
  const router = useRouter();
  const pathname = usePathname();
  const view = changelogView(useSearchParams().get('view'));
  const [list, setList] = useState<OpsChangelogList | null>(null);
  const [failed, setFailed] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(
    (before?: number) =>
      opsFetch<OpsChangelogList>(
        `/v1/ops/changelog?view=${view}${before ? `&before=${before}` : ''}`,
      ),
    [view],
  );

  useEffect(() => {
    if (!allowed) return;
    let current = true;
    void fetchPage().then((result) => {
      if (!current) return;
      if (result.ok) {
        setList(result.data);
        setFailed('');
      } else setFailed(refusalWords(result));
    });
    return () => {
      current = false;
    };
  }, [allowed, fetchPage]);

  const choose = (next: OpsChangelogView) => {
    if (next === view) return;
    setList(null);
    setFailed('');
    router.replace(next === 'all' ? pathname : `${pathname}?view=${next}`, {
      scroll: false,
    });
  };

  const loadMore = async () => {
    if (!list?.nextBefore) return;
    setLoadingMore(true);
    const result = await fetchPage(list.nextBefore);
    setLoadingMore(false);
    if (result.ok)
      setList({
        rows: [...list.rows, ...result.data.rows],
        nextBefore: result.data.nextBefore,
      });
    else setFailed(refusalWords(result));
  };

  return {
    allowed,
    view,
    list,
    failed,
    loadingMore,
    choose,
    loadMore,
  };
}

/**
 * The poster's giant count: today's Drafts view, read once more (the same read and permission as
 * choosing Drafts), or the list itself while Drafts is chosen. Null before it lands or if it fails.
 */
export function useDraftsCount(
  allowed: boolean,
  view: OpsChangelogView,
  list: OpsChangelogList | null,
): OpsChangelogList | null {
  const [drafts, setDrafts] = useState<OpsChangelogList | null>(null);
  useEffect(() => {
    if (!allowed || view === 'drafts') return;
    let current = true;
    void opsFetch<OpsChangelogList>('/v1/ops/changelog?view=drafts').then(
      (result) => {
        if (current) setDrafts(result.ok ? result.data : null);
      },
    );
    return () => {
      current = false;
    };
  }, [allowed, view]);
  return view === 'drafts' ? list : drafts;
}
