'use client';
import { useId } from 'react';
import { Button, InputField, Slip } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PageDetail, usePageLookup } from '@/components/ops/page-detail';
import { PagesHint } from '@/components/ops/pages-hint';
import { PosterPages } from './poster-pages';

/** Free and Pro (PR-012): find a page by handle and change its plan. No billing; audited. */
export default function OpsPagesPage() {
  // The dashboard_poster switch on: the poster Pages (plan 2026-12-14-ops-poster-people), with the
  // same lookup and cards.
  if (useOpsPosterOn()) return <PosterPages />;
  return <TodaysPages />;
}

function TodaysPages() {
  const id = useId();
  const lookup = usePageLookup();
  const { allowed, handle, setHandle, error, done, busy, find } = lookup;

  if (!allowed)
    return (
      <Slip dense tone="neutral" title="Not part of your role">
        Finding a page needs a permission that acts on pages.
      </Slip>
    );

  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Pages</h1>
      <PagesHint />
      <form className="settings-form" onSubmit={(e) => void find(e)}>
        <InputField
          id={`${id}-handle`}
          label="Username"
          autoComplete="off"
          spellCheck={false}
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          error={error || undefined}
        />
        <Button
          variant="continue"
          type="submit"
          disabled={busy}
          aria-busy={busy}
        >
          Find page
        </Button>
      </form>
      {done && (
        <Slip dense tone="done" title="Plan changed">
          {done}
        </Slip>
      )}
      <PageDetail lookup={lookup} />
    </div>
  );
}
