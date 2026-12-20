'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { OpsChangelogRow } from '@tipme/contracts';
import { Slip } from '@tipme/ui';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Tape } from '@/components/dashboard-poster';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { CHANGELOG_VIEW_CHOICES } from '@/lib/changelog-words';
import { when } from '@/lib/ops-client';
import { changelogRow, draftsCount } from '@/lib/ops-poster';
import { EMPTY, useChangelogList, useDraftsCount } from './changelog-parts';

// The admin Changelog in the poster style (plan 2026-12-14-ops-poster-record; reference/admin.html
// OT.changelog). Presentation only: who may read it, the views, the read and Show older are today's
// (changelog-parts.tsx). Editing, Approve, Ask for approval and Withdraw stay on an entry's own page
// (not drawn in the reference: today's content on the card), which a row's sheet opens.

const HI = 'Drafts waiting to be published:';

export function PosterChangelog() {
  const { allowed, view, list, failed, loadingMore, choose, loadMore } =
    useChangelogList();
  const drafts = useDraftsCount(allowed, view, list);
  const [opened, setOpened] = useState<OpsChangelogRow | null>(null);

  return (
    <div className="dp ops-now ops-platform-poster ops-record-poster">
      <PosterHead
        title="Changelog"
        chip="Changelog"
        hi={HI}
        big={<GiantCount value={draftsCount(drafts)} label={HI} />}
        say={{
          text: 'Staff text stays in admin. Users read only what is published to What’s new.',
          highlight: 'published to What’s new',
        }}
        sticker={{ kind: 'heart', tilt: -10 }}
      />
      {!allowed && (
        <div className="ops-dps-page ops-today">
          <Slip tone="neutral" title="Not part of your role" dense>
            The changelog needs changelog.edit or changelog.publish.
          </Slip>
        </div>
      )}
      {allowed && (
        <>
          {list && (
            <Tape
              items={(list?.rows ?? []).map((row) => ({
                id: String(row.number),
                content: changelogRow(row).change,
              }))}
              tone="black"
              angle={-2.2}
            />
          )}
          <div className="ops-fil dp-rv">
            <div className="ops-seg" role="group" aria-label="Show">
              {CHANGELOG_VIEW_CHOICES.map((choice) => (
                <button
                  key={choice.view}
                  type="button"
                  aria-pressed={view === choice.view}
                  onClick={() => choose(choice.view)}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>
          {/* As today: a failed Show older keeps the rows and pager under the words. */}
          {failed && (
            <div className="ops-dps-page ops-today">
              <Slip tone="error" title="Couldn’t load the changelog" dense>
                {failed}
              </Slip>
            </div>
          )}
          {!list && !failed && (
            <p className="ops-mute" role="status">
              Loading the changelog
            </p>
          )}
          {list && (
            <OpsCard title="Newest first">
              <p className="ops-hint ops-card-hint">
                Every pull request merged into dev, newest first. Users read an
                entry in What’s new only after a publisher approves it and the
                change is live in production.
              </p>
              {list.rows.length === 0 ? (
                <p className="ops-mute">
                  {EMPTY[view].title} {EMPTY[view].text}
                </p>
              ) : (
                <OpsTable
                  label="Entries"
                  head={['Change', 'Shown in', 'State', 'Merged']}
                  rows={list.rows.map((row) => {
                    const cells = changelogRow(row);
                    return {
                      key: String(row.number),
                      cells: [
                        <span key="c" className="ops-wrap">
                          <span className="ops-mute">#{row.number}</span>{' '}
                          {cells.change}
                        </span>,
                        <span key="u">
                          {cells.forUsers}
                          {cells.docs && <DocsTag />}
                        </span>,
                        <span key="s">
                          <span
                            className={`ops-tag ops-${cells.tone}`}
                            data-testid="changelog-state"
                          >
                            {cells.state}
                          </span>
                          {cells.notes.map((note) => (
                            <small key={note} className="ops-subline">
                              {note}
                            </small>
                          ))}
                        </span>,
                        cells.merged,
                      ],
                      onOpen: () => setOpened(row),
                      openLabel: `#${row.number} ${cells.change}. Open`,
                    };
                  })}
                />
              )}
            </OpsCard>
          )}
          {list?.nextBefore && (
            <div className="ops-pager">
              <button
                type="button"
                className="dp-pill ops-pill-chip ops-pill-sm"
                disabled={loadingMore}
                aria-busy={loadingMore}
                onClick={() => void loadMore()}
              >
                Show older entries
              </button>
            </div>
          )}
        </>
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened ? `#${opened.number} ${opened.title}` : 'Entry'}
        testId="changelog-sheet"
      >
        {opened && <EntryFacts row={opened} />}
      </PosterSheet>
    </div>
  );
}

/** An entry at a glance; editing and approving are on its own page. */
function EntryFacts({ row }: { row: OpsChangelogRow }) {
  const cells = changelogRow(row);
  return (
    <div className="ops-dps-page">
      <Fact label="State">{[cells.state, ...cells.notes].join(' · ')}</Fact>
      <Fact label="Merged">{when(row.mergedAt)}</Fact>
      <Fact label="Staff text">
        <span className="ops-pre">{row.staffText}</span>
      </Fact>
      <Fact label="For users">{cells.forUsers}</Fact>
      {cells.docs && (
        <Fact label="For developers">
          On docs.usetipme.xyz/whats-new once approved and live.
        </Fact>
      )}
      <div className="ops-acts">
        <Link
          className="dp-pill dp-pill-purple ops-pill-sm"
          href={`/ops/changelog/${row.number}`}
        >
          Open the entry
        </Link>
      </div>
    </div>
  );
}

/** Board W1: the entry has a "For developers" note, so it shows on the developer docs too. */
function DocsTag() {
  return (
    <span
      className="ops-tag ops-docs ops-tag-after"
      data-testid="changelog-docs"
    >
      Docs
    </span>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ops-dps-row">
      <div className="ops-dps-txt">
        <b>{label}</b>
        <small>{children}</small>
      </div>
    </div>
  );
}
