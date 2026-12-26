'use client';
import { useState } from 'react';
import { useWhatsNewList } from '@/app/dashboard/whats-new/use-whats-new-list';
import { newsDay } from '@/lib/redesign-extras';
import { groupByDay } from '@/lib/whats-new';
import { HeartButton } from './heart-button';
import { Bone } from './parts';

/**
 * The redesigned What's new (approved on the review board, 24 Dec 2026). Drawing only: the read, and
 * marking the updates seen, are use-whats-new-list.ts, which today's page calls too.
 */
export function RedesignWhatsNew() {
  const { list, reload } = useWhatsNewList();
  const [now] = useState(() => new Date());
  return (
    <>
      <div className="dr-title">
        <h1>What’s new</h1>
      </div>
      {list === null ? (
        <div role="status" className="dr-card dr-bones">
          <span className="sr-only">Loading updates</span>
          <Bone height={20} width="30%" />
          <Bone height={44} />
          <Bone height={20} width="30%" />
          <Bone height={44} />
        </div>
      ) : list === 'error' ? (
        <section className="dr-card" role="alert">
          <p className="dr-lead">Updates didn’t load.</p>
          <p className="dr-quiet">Check your connection and try again.</p>
          <div className="dr-acts">
            <button
              type="button"
              className="dr-btn dr-btn--white dr-btn--small"
              onClick={reload}
            >
              Try again
            </button>
          </div>
        </section>
      ) : list.entries.length === 0 ? (
        <section className="dr-card dr-newsnone">
          <HeartButton mood="glad" small />
          <p className="dr-lead">Nothing new yet</p>
          <p className="dr-quiet">Updates to TipMe show here.</p>
        </section>
      ) : (
        <section className="dr-card dr-news">
          {groupByDay(list.entries).map((day) => (
            <article key={day.liveOn}>
              <h2>
                <time dateTime={day.liveOn}>{newsDay(day.liveOn, now)}</time>
              </h2>
              <ul>
                {day.entries.map((entry) => (
                  <li key={entry.number}>
                    {entry.line}
                    {entry.pro && (
                      <>
                        {' '}
                        <span className="dr-tag dr-news__pro">Pro</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      )}
    </>
  );
}
