'use client';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Tape } from '@/components/dashboard-poster';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { PageDetail, usePageLookup } from '@/components/ops/page-detail';
import { MINIMUM_TIP_TEXT, PagesHint } from '@/components/ops/pages-hint';
import { useLivePages } from '@/components/ops/use-live-pages';
import { can } from '@/lib/ops-client';
import { listCount, opsTagClass, pageTags, pagesSay } from '@/lib/ops-poster';

// The admin Pages in the poster style (plan 2026-12-14-ops-poster-people; reference/admin.html
// OT.pages). Presentation only: the lookup and every card on a found page, each behind today's
// permission, are today's (page-detail.tsx). The found page is the table's row; it opens its sheet.

const HI = 'Live pages now:';

export function PosterPages() {
  const lookup = usePageLookup();
  const { access, allowed, handle, setHandle, page, error, done, busy, find } =
    lookup;
  const live = useLivePages(allowed && can(access, 'analytics.view'));
  const [open, setOpen] = useState(false);
  // Opened from Search or People with ?handle=: the page's sheet opens once it is found.
  const params = useSearchParams();
  const arrived = useRef(params.get('handle')?.trim().replace(/^@/, '') ?? '');
  useEffect(() => {
    if (page && arrived.current && page.handle === arrived.current) {
      arrived.current = '';
      setOpen(true);
    }
  }, [page]);

  return (
    <div className="dp ops-now ops-pages-poster">
      <PosterHead
        title="Pages"
        chip="Pages"
        hi={HI}
        big={<GiantCount value={listCount(live)} label={HI} />}
        say={pagesSay(MINIMUM_TIP_TEXT)}
        sticker={{ kind: 'heart', tilt: 12 }}
      />
      {!allowed ? (
        <div className="ops-banners">
          <Banner icon="lock" title="Not part of your role">
            Finding a page needs a permission that acts on pages.
          </Banner>
        </div>
      ) : (
        <>
          <Tape
            items={
              page ? [{ id: page.profileId, content: `@${page.handle}` }] : []
            }
            tone="black"
            angle={-2.2}
          />
          <form
            className="ops-fil dp-rv"
            role="search"
            aria-label="Find a page"
            onSubmit={(e) => void find(e)}
          >
            <input
              className="ops-inp"
              aria-label="Username"
              placeholder="Search"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'ops-pages-error' : undefined}
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
            />
            <button
              type="submit"
              className="dp-pill ops-pill-chip ops-pill-sm"
              disabled={busy}
              aria-busy={busy}
            >
              Find page
            </button>
          </form>
          {error && (
            <p id="ops-pages-error" className="ops-search-error" role="alert">
              {error}
            </p>
          )}
          <PagesHint className="ops-holdtip" />
          {done && (
            <div className="ops-banners">
              <Banner icon="shield" title="Plan changed">
                {done}
              </Banner>
            </div>
          )}
          {page && (
            <OpsCard title="Found">
              <OpsTable
                label="Pages"
                head={['Username', 'Name', 'Plan', 'Page']}
                rows={[
                  {
                    key: page.profileId,
                    cells: [
                      `@${page.handle}`,
                      page.displayName,
                      <span
                        key="p"
                        className={opsTagClass(
                          page.plan === 'pro' ? 'Pro' : 'Free',
                        )}
                      >
                        {page.plan === 'pro' ? 'Pro' : 'Free'}
                      </span>,
                      <span key="s">
                        {pageTags(page).map((word) => (
                          <span
                            key={word}
                            className={`${opsTagClass(word)} ops-tag-after`}
                          >
                            {word}
                          </span>
                        ))}
                      </span>,
                    ],
                    onOpen: () => setOpen(true),
                    openLabel: `@${page.handle}. Open`,
                  },
                ]}
              />
            </OpsCard>
          )}
        </>
      )}
      <PosterSheet
        open={open && page !== null}
        onClose={() => setOpen(false)}
        title={page ? `@${page.handle}` : 'Page'}
        testId="page-sheet"
      >
        {page && (
          <div className="ops-dps-page ops-page-sheet">
            {done && (
              <Banner icon="shield" title="Plan changed">
                {done}
              </Banner>
            )}
            <PageDetail lookup={lookup} />
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
