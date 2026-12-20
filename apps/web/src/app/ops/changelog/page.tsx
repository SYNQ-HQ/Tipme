'use client';
import { useId } from 'react';
import Link from 'next/link';
import { Button, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import {
  CHANGELOG_VIEW_CHOICES,
  changelogNotes,
  changelogStamp,
  firstLine,
} from '@/lib/changelog-words';
import { when } from '@/lib/ops-client';
import { EMPTY, useChangelogList } from './changelog-parts';
import { PosterChangelog } from './poster-changelog';

/**
 * Every merged pull request, newest merged first, 50 at a time (changelog plan, Design §5). Open to
 * changelog.edit or changelog.publish; the server checks every call.
 */
export default function ChangelogPage() {
  // The dashboard_poster switch on: the poster Changelog (plan 2026-12-14-ops-poster-record), with
  // the same permission, views, read and Show older.
  if (useOpsPosterOn()) return <PosterChangelog />;
  return <TodaysChangelog />;
}

function TodaysChangelog() {
  const id = useId();
  const { allowed, view, list, failed, loadingMore, choose, loadMore } =
    useChangelogList();

  if (!allowed)
    return (
      <Slip tone="neutral" title="Not part of your role" dense>
        The changelog needs changelog.edit or changelog.publish.
      </Slip>
    );

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Changelog</h1>
      <p className="tm-hint">
        Every pull request merged into dev, newest first. Staff text stays in
        admin. Users read an entry in What’s new only after a publisher approves
        it and the change is live in production.
      </p>
      <div
        className="filter-row"
        role="group"
        aria-label="Show"
        aria-controls={`${id}-list`}
      >
        {CHANGELOG_VIEW_CHOICES.map((choice) => (
          <Button
            key={choice.view}
            variant={view === choice.view ? 'primary' : 'secondary'}
            aria-pressed={view === choice.view}
            onClick={() => choose(choice.view)}
          >
            {choice.label}
          </Button>
        ))}
      </div>
      {failed && (
        <Slip tone="error" title="Couldn’t load the changelog" dense>
          {failed}
        </Slip>
      )}
      {!list && !failed && <Skeleton label="Loading the changelog" />}
      {list?.rows.length === 0 && (
        <EmptyWell title={EMPTY[view].title}>{EMPTY[view].text}</EmptyWell>
      )}
      {list && list.rows.length > 0 && (
        <ul className="ops-list" id={`${id}-list`} aria-label="Entries">
          {list.rows.map((row) => {
            const notes = changelogNotes(row);
            return (
              <li key={row.number}>
                <article
                  className="ops-row"
                  aria-labelledby={`${id}-${row.number}`}
                >
                  <div className="ops-row__head">
                    <h2
                      className="ops-changelog__number"
                      id={`${id}-${row.number}`}
                    >
                      <Link href={`/ops/changelog/${row.number}`}>
                        #{row.number}
                      </Link>
                    </h2>
                    <strong>{changelogStamp(row)}</strong>
                    {notes.map((note) => (
                      <span key={note} className="tm-hint">
                        · {note}
                      </span>
                    ))}
                    {row.forDevelopers && (
                      <span className="tm-hint" data-testid="changelog-docs">
                        · Docs
                      </span>
                    )}
                  </div>
                  <p>{firstLine(row.staffText)}</p>
                  <p className="tm-hint">Merged {when(row.mergedAt)}</p>
                </article>
              </li>
            );
          })}
        </ul>
      )}
      {list?.nextBefore && (
        <Button
          variant="secondary"
          disabled={loadingMore}
          aria-busy={loadingMore}
          onClick={() => void loadMore()}
        >
          Show older entries
        </Button>
      )}
    </section>
  );
}
