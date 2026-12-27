import type { Metadata } from 'next';
import Link from 'next/link';
import { GIVING_COPY } from '@tipme/contracts/copy';
// The site's not-found content itself: the root not-found page (app/not-found.tsx) may take the
// public poster, which belongs only to an address no page has.
import { SiteNotFound as NotFound } from '@/components/site-not-found';
import { GiveForm } from '@/components/giving/give-form';
import { GivingHeader } from '@/components/giving/giving-header';
import { GivingLook } from '@/components/giving/giving-look';
import {
  GivingNotFound,
  GivingUnavailable,
} from '@/components/giving/giving-unavailable';
import {
  GivePosterNotFound,
  GivePosterPage,
  GivePosterRetry,
} from '@/components/giving/poster/give-poster';
import { PageRetry } from '@/components/profile/page-retry';
import { API_ORIGIN } from '@/lib/avatar-source';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { giveRetryHref } from '@/lib/giving/give-poster';
import { givingImageSource, givingLook } from '@/lib/giving/giving-look-css';
import { loadPublicGivingPage } from '@/lib/giving/public-api';
import '@/components/giving/giving.css';

// TipMe Giving, Task 9 (spec §6.1): `/give/<org>`, `/give/<org>/<category>`, `/give/<org>/<branch>`
// and `/give/<org>/<branch>/<category>`. A server page around one client island (the steps). An
// address that no longer resolves is the organisation's page, never an error, so printed codes
// never break (G-R33). An unknown organisation renders the giving not-found; the `giving` switch
// off, the site's generic one (Task 10). Either is a screen (status 200 once the page streams, as /@handle; noindex). Wait for the cached answer, as a
// business page does.
export const instant = false;

type Props = {
  params: Promise<{ org: string; path?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// Staging only, and never indexed until the owner's call at launch (plan Task 20).
const NOINDEX = { index: false, follow: false } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { org, path = [] } = await params;
  const page = await loadPublicGivingPage(org, path);
  if (page === 'unreachable')
    return { title: GIVING_COPY.page.unreachableTitle, robots: NOINDEX };
  if (!page || page === 'off') return { robots: NOINDEX };
  return {
    title: page.organisation.name,
    robots: NOINDEX,
    // The address as resolved, without `?src=qr`: one page however a giver arrived.
    alternates: { canonical: page.canonicalPath },
    openGraph: { title: page.organisation.name, siteName: 'TipMe' },
  };
}

export default async function GivingPage({ params, searchParams }: Props) {
  const { org, path = [] } = await params;
  const query = await searchParams;
  const qr = query['src'] === 'qr';
  // The redesign (approved 27 Dec 2026) while the public_redesign switch is on. Else the poster page
  // (the Giving board's G2, 15 Dec 2026) while the dashboard_poster switch is on, or for a person on
  // the preview list who chose it; today's page otherwise, and on a failed read. Both are read beside
  // the page, never after it. Presentation only: the same page, rules and links.
  const [page, redesign, poster] = await Promise.all([
    loadPublicGivingPage(org, path),
    getPublicRedesignOn(),
    getGivePosterOn(),
  ]);
  // The switch off (or an address no organisation could have): the site's own not-found, so
  // nothing shows that Giving exists (Task 9 review, N1).
  if (page === 'off') return <NotFound />;
  if (redesign) {
    const { GiveDidNotLoad, GiveNotFound, GivePage } =
      await import('@/components/pub/give-page');
    if (page === 'unreachable')
      return <GiveDidNotLoad href={giveRetryHref(org, path, qr)} />;
    if (!page) return <GiveNotFound />;
    return (
      <GivePage
        page={page}
        logoSrc={givingImageSource(page.organisation.logoPath, API_ORIGIN)}
        coverSrc={givingImageSource(page.organisation.coverPath, API_ORIGIN)}
        qr={qr}
      />
    );
  }
  if (page === 'unreachable')
    return poster ? (
      <GivePosterRetry href={giveRetryHref(org, path, qr)} />
    ) : (
      <PageRetry href={giveRetryHref(org, path, qr)} />
    );
  if (!page) return poster ? <GivePosterNotFound /> : <GivingNotFound />;
  const { organisation } = page;
  const look = givingLook(organisation.look, organisation.name);
  if (poster)
    return (
      <GivePosterPage
        page={page}
        look={look}
        logoSrc={givingImageSource(organisation.logoPath, API_ORIGIN)}
        coverSrc={givingImageSource(organisation.coverPath, API_ORIGIN)}
        qr={qr}
      />
    );
  return (
    <>
      <GivingLook look={look} />
      <main
        id="main"
        tabIndex={-1}
        className="giving-public"
        data-look={organisation.look.style}
        data-mode={look.mode}
        style={look.tokens}
      >
        <div className="giving-public__sheet">
          <GivingHeader
            name={organisation.name}
            verified={organisation.verified}
            logoSrc={givingImageSource(organisation.logoPath, API_ORIGIN)}
            coverSrc={givingImageSource(organisation.coverPath, API_ORIGIN)}
            branch={page.branch}
          />
          {organisation.takingGifts ? (
            <GiveForm
              page={page}
              source={qr ? 'qr' : 'link'}
              // Task 18: the gift starts on the pretend provider (G-R21).
              giveEnabled
            />
          ) : (
            <GivingUnavailable organisation={organisation} />
          )}
          <footer className="giving-public__foot">
            <Link href="/legal/privacy">{GIVING_COPY.page.privacy}</Link>
            <Link href="/legal/terms">{GIVING_COPY.page.terms}</Link>
          </footer>
        </div>
      </main>
    </>
  );
}
