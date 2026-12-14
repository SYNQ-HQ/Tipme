'use client';
import Link from 'next/link';
import { useWhatsNewList } from '@/app/dashboard/whats-new/use-whats-new-list';
import { newsHead, newsTag } from '@/lib/poster-news';
import { Chip } from '../chip';
import { Pill } from '../pill';
import { PosterSticker } from '../poster-sticker';
import { Tape, type TapeItem } from '../tape';
import { NewsRope } from './news-rope';

/**
 * The poster What's new (reference SCREENS.news 1741–1746) on the purple scene: the newest entry's
 * date as the chip, "What’s new.", a sentence, a tape of the entries and the entries as paper on
 * ropes. Presentation only: the list and the mark-seen call come from useWhatsNewList(), the hook
 * today's page calls too. Not shown: the giant short headline and each entry's body and Fixed tag
 * (changelog entries have one line and a Pro flag; plan flags S1 and S2).
 */
export function PosterNews() {
  const { list, reload } = useWhatsNewList();
  const entries = list && list !== 'error' ? list.entries : [];
  const head = newsHead(entries);
  const tape: TapeItem[] = entries.map((e) => ({
    id: String(e.number),
    content: (
      <>
        <b>{newsTag(e)}</b> {e.line}
      </>
    ),
  }));
  return (
    <div className="dp dpn">
      <section className="dpn-hd" aria-labelledby="dpn-hi">
        <PosterSticker
          kind="bell"
          style={
            { top: '5%', right: '6%', '--sr': '10deg' } as React.CSSProperties
          }
        />
        <div className="dp-rl">
          <Chip>{head?.chip ?? 'What’s new'}</Chip>
        </div>
        <h1 id="dpn-hi" className="dp-hi dp-rl" tabIndex={-1}>
          What’s new.
        </h1>
        {head && (
          <p className="dp-say dp-rl" data-testid="news-sentence">
            <em>
              {head.count} {head.count === 1 ? 'update' : 'updates'}
            </em>{' '}
            lately. The newest: {head.newest}
          </p>
        )}
      </section>
      {list === 'error' ? (
        <section className="dp-failed" aria-labelledby="dpn-failed">
          <h2 id="dpn-failed">That didn’t load.</h2>
          <div className="dp-failed-acts">
            <Pill tone="white" onClick={reload}>
              Try again
            </Pill>
            <Link className="dp-failed-link" href="/dashboard/help">
              Tell us
            </Link>
          </div>
        </section>
      ) : list && entries.length === 0 ? (
        <div className="dpn-empty">
          <b>Nothing new yet</b>
          <span>Updates to TipMe will show here.</span>
        </div>
      ) : (
        list && (
          <>
            <div className="dpn-tapegap">
              <Tape items={tape} tone="black" angle={-2.2} />
            </div>
            <NewsRope entries={entries} />
          </>
        )
      )}
    </div>
  );
}
