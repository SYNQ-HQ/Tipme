'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useTips } from '@/app/dashboard/tips/use-tips';
import { posterTipsPhase } from '@/lib/poster-tips';
import { Pill } from '../pill';
import { TipSheet } from './tip-sheet';
import { TipsBar } from './tips-bar';
import { TipsFeed } from './tips-feed';
import { TipsHead } from './tips-head';
import { TipsTape } from './tips-tape';
import { StickerBomb } from '../sticker-bomb';

/** Page size on the poster (the reference's 33); today's page keeps the API's 20. */
const POSTER_PAGE = 33;

/**
 * The poster Tips behind the dashboard_poster switch (plan 2026-12-13-dashboard-tips-fidelity): the
 * reference's #/tips on the lilac scene. Presentation only: every read and rule comes from
 * useTips(), the hook today's Tips page calls too. `openTipId` is the tip a /dashboard/tips/<id>
 * link opens; a card tap opens one without leaving the page.
 */
export function PosterTips({ openTipId }: { openTipId?: string }) {
  const model = useTips({ limit: POSTER_PAGE });
  const [open, setOpen] = useState<string | null>(openTipId ?? null);
  const phase = posterTipsPhase({
    failed: model.error === 'load' && model.items === null,
    items: model.items,
    filter: model.filter,
    searched: model.searched,
  });

  const openTip = (tipId: string) => {
    setOpen(tipId);
    history.pushState(null, '', `/dashboard/tips/${tipId}`);
  };
  // Closing returns the URL to the list without a reload (the reference's closeSheet).
  const closeTip = () => {
    setOpen(null);
    history.replaceState(null, '', '/dashboard/tips');
  };

  return (
    <div className="dp dpt">
      <TipsHead model={model} />
      <TipsTape model={model} />
      {phase === 'failed' ? (
        // SCREENS §16 failed, as Home's: a black scene block, one white pill and a way to tell us.
        <section className="dp-failed" aria-labelledby="dpt-failed">
          <h2 id="dpt-failed">That didn’t load.</h2>
          <div className="dp-failed-acts">
            <Pill tone="white" onClick={() => void model.reload()}>
              Try again
            </Pill>
            <Link className="dp-failed-link" href="/dashboard/help">
              Tell us
            </Link>
          </div>
        </section>
      ) : (
        <>
          <TipsBar model={model} />
          <TipsFeed model={model} phase={phase} onOpen={openTip} />
        </>
      )}
      <StickerBomb />
      {open && <TipSheet tipId={open} onClose={closeTip} />}
    </div>
  );
}
