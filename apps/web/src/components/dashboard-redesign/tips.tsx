'use client';
import { useState } from 'react';
import { useTips, type TipsModel } from '@/app/dashboard/tips/use-tips';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { useOnline } from '@/components/use-online';
import { POSTER_PAGE, posterTipsPhase } from '@/lib/poster-tips';
import { groupTips, shownChips, tipsLine } from '@/lib/redesign-tips';
import { Bone, LoadFailedCard, Money } from './parts';
import { TipRow } from './tip-row';
import { TipSheet } from './tip-sheet';
import { useOpenTip } from './use-open-tip';

/**
 * The redesigned Tips (approved on the review board, 24 Dec 2026): every tip in groups by date, with
 * search, filters and a file to download. Drawing only: every read and rule is useTips(), the hook
 * today's Tips calls too. `openTipId` is the tip a /dashboard/tips/<id> link opens.
 */
export function RedesignTips({ openTipId }: { openTipId?: string }) {
  const model = useTips({ limit: POSTER_PAGE });
  const online = useOnline();
  const sheet = useOpenTip(openTipId);
  const phase = posterTipsPhase({
    failed: model.error === 'load' && model.items === null,
    items: model.items,
    filter: model.filter,
    searched: model.searched,
  });
  const totals = model.totals.data;
  return (
    <>
      <div className="dr-title">
        <h1>Tips</h1>
        {(phase === 'list' || phase === 'nomatch') && (
          <button
            type="button"
            className="dr-btn dr-btn--ground dr-btn--small"
            disabled={!online}
            onClick={() => void model.downloadCsv()}
          >
            {online ? 'Download' : 'Download when online'}
          </button>
        )}
      </div>
      <p role="status" className="dr-said-so">
        {model.download}
      </p>
      {phase === 'failed' ? (
        <LoadFailedCard onRetry={model.reload} />
      ) : phase === 'loading' ? (
        <section className="dr-card dr-bones" role="status">
          <span className="sr-only">Loading your tips</span>
          <Bone height={48} width="min(420px, 100%)" />
          <Bone height={44} width="70%" />
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <Bone key={n} height={52} />
          ))}
        </section>
      ) : phase === 'none' ? (
        <NoTips />
      ) : (
        <>
          {totals ? (
            <p className="dr-tips__line" data-testid="tips-line">
              {tipsLine(totals)} You kept{' '}
              <Money minor={totals.thisWeek.keptMinor} /> this week.
            </p>
          ) : (
            model.totals.error === 'load' && (
              <p className="dr-tips__line">
                Couldn’t load your tip count.{' '}
                <button
                  type="button"
                  className="dr-textbtn"
                  onClick={() => void model.totals.reload()}
                >
                  Try again
                </button>
              </p>
            )
          )}
          <TipsCard model={model} online={online} onOpen={sheet.open} />
        </>
      )}
      {sheet.tipId && (
        <TipSheet
          key={sheet.tipId}
          tipId={sheet.tipId}
          onClose={sheet.close}
          onChanged={(tipId) => {
            // The note leaves every row at once, even if the reads after it fail.
            model.dropNote(tipId);
            void model.refreshAll();
            void model.totals.reload();
          }}
        />
      )}
    </>
  );
}

function NoTips() {
  const { share, shared } = useShareLink();
  return (
    <section className="dr-card">
      <p className="dr-lead">No tips yet</p>
      <p className="dr-quiet">
        Share your link or put your QR where people can see it.
      </p>
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small"
          onClick={() => void share()}
        >
          Share my link
        </button>
        <span role="status">{shared}</span>
      </div>
    </section>
  );
}

function TipsCard({
  model,
  online,
  onOpen,
}: {
  model: TipsModel;
  online: boolean;
  onOpen: (tipId: string, from: HTMLElement) => void;
}) {
  const [more, setMore] = useState(false);
  const items = model.items ?? [];
  return (
    <section className="dr-card" aria-label="Your tips">
      {model.canSearch && (
        <label className="dr-search">
          <svg
            className="dps-i"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M11 18A7 7 0 1 0 11 4A7 7 0 0 0 11 18ZM16 16L21 21" />
          </svg>
          <input
            type="search"
            aria-label="Search names and notes"
            placeholder="Search names and notes"
            autoComplete="off"
            maxLength={100}
            value={model.query}
            onChange={(e) => model.setQuery(e.target.value)}
          />
        </label>
      )}
      <div className="dr-filters" role="group" aria-label="Show">
        {shownChips(model.totals.data, model.filter).map((chip) => (
          <button
            key={chip.value}
            type="button"
            aria-pressed={model.filter === chip.value}
            onClick={() => model.setFilter(chip.value)}
          >
            {chip.label}
            {chip.count !== null && ` ${chip.count}`}
          </button>
        ))}
      </div>
      {model.newTips && (
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small dr-btn--full"
          onClick={model.showNewTips}
        >
          New tips. Show them
        </button>
      )}
      {model.error === 'refresh' && (
        <p className="dr-quiet" role="status">
          Couldn’t refresh
        </p>
      )}
      {items.length === 0 ? (
        <div className="dr-nomatch">
          <div role="status">
            <p className="dr-lead">Nothing matches</p>
            <p className="dr-quiet">Try another filter or search.</p>
          </div>
          <button
            type="button"
            className="dr-btn dr-btn--small"
            onClick={() => {
              model.setQuery('');
              model.setFilter('all');
            }}
          >
            Show all tips
          </button>
        </div>
      ) : (
        groupTips(items, {
          now: model.now,
          complete: model.next === null,
        }).map((group) => (
          <section key={group.title} className="dr-group">
            <div className="dr-group__top">
              <h2>{group.title}</h2>
              {group.keptMinor !== null && (
                <span>
                  You kept <Money minor={group.keptMinor} />
                </span>
              )}
            </div>
            {group.tips.map((tip) => (
              <TipRow
                key={tip.tipId}
                tip={tip}
                now={model.now}
                onOpen={onOpen}
              />
            ))}
          </section>
        ))
      )}
      {items.length > 0 && model.next !== null && (
        <button
          type="button"
          className="dr-btn dr-btn--full dr-more-tips"
          disabled={!online}
          aria-busy={more}
          onClick={() => {
            if (more) return;
            setMore(true);
            void model.showMore().finally(() => setMore(false));
          }}
        >
          {online ? 'Load more' : 'Load more when online'}
        </button>
      )}
    </section>
  );
}
