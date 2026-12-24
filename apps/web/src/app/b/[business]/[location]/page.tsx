import type { Metadata } from 'next';
import Link from 'next/link';
import { BusinessHeader } from '@/components/business/business-header';
import { BusinessUnavailable } from '@/components/business/business-unavailable';
import { PosterLocation } from '@/components/business/poster/business-poster';
import {
  PosterRetry,
  PosterUnavailable,
} from '@/components/business/poster/business-poster-frame';
import {
  NotTakingTips,
  PlaceDidNotLoad,
  PlacePage,
} from '@/components/business/place/place-pages';
import { StaffPicker } from '@/components/business/staff-picker';
import { PageRetry } from '@/components/profile/page-retry';
import {
  loadPublicBusiness,
  loadPublicLocation,
  withQrSource,
} from '@/lib/business/public-api';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';

// A business location page (`/b/<business>/<location>`, PR B4): the printed location code opens
// it. Unknown, waiting, paused or closed shows the "isn't taking tips" state, 200 and noindex (M11).
// Wait for the cached answer rather than stream a silhouette, as a person's page does.
export const instant = false;

type Props = {
  params: Promise<{ business: string; location: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// A location page lists people: never indexed. Its preview names the business only.
const NOINDEX = { index: false, follow: false } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { business, location } = await params;
  const page = await loadPublicLocation(business, location);
  if (page === 'unreachable')
    return { title: 'Let’s try that again', robots: NOINDEX };
  if (!page) return { title: 'Not taking tips', robots: NOINDEX };
  return {
    title: page.business.name,
    robots: NOINDEX,
    openGraph: { title: page.business.name, siteName: 'TipMe' },
  };
}

export default async function BusinessLocationPage({
  params,
  searchParams,
}: Props) {
  const { business, location } = await params;
  const query = await searchParams;
  // The poster page (the public pages board's B2, 16 Dec 2026) while the dashboard_poster switch
  // is on, or for a person on the preview list who chose it; today's page otherwise.
  // The redesigned page (approved 24 Dec 2026) comes before both while dashboard_redesign is on.
  const [page, poster, redesign] = await Promise.all([
    loadPublicLocation(business, location),
    getGivePosterOn(),
    getPublicRedesignOn(),
  ]);
  if (redesign) {
    if (page === 'unreachable')
      return (
        <PlaceDidNotLoad
          href={withQrSource(`/b/${business}/${location}`, query)}
        />
      );
    if (!page) return <NotTakingTips business={business} />;
    // Whether there is anywhere else to be: both reads are kept, and a failed one says no.
    const all = await loadPublicBusiness(business);
    const others =
      all !== null &&
      all !== 'unreachable' &&
      all.locations.some((place) => place.slug !== page.location.slug);
    const qr = withQrSource('', query);
    if (page.notTakingTips)
      return (
        <NotTakingTips
          business={business}
          otherPlaces={others ? `/b/${page.business.slug}${qr}` : undefined}
        />
      );
    return <PlacePage page={page} qr={qr} otherPlaces={others} />;
  }
  if (page === 'unreachable')
    return poster ? (
      <PosterRetry href={withQrSource(`/b/${business}/${location}`, query)} />
    ) : (
      <PageRetry href={withQrSource(`/b/${business}/${location}`, query)} />
    );
  if (!page) return poster ? <PosterUnavailable /> : <BusinessUnavailable />;
  // Its code is good, but nobody can be tipped at this place right now.
  if (page.notTakingTips)
    return poster ? <PosterUnavailable place /> : <BusinessUnavailable place />;
  if (poster) return <PosterLocation page={page} qr={query['src'] === 'qr'} />;
  return (
    <main id="main" tabIndex={-1} className="business-public">
      <div className="business-public__sheet">
        <BusinessHeader
          name={page.business.name}
          location={page.location.name}
          titleLevel="h1"
          onToday={page.people.some((person) => person.onShift)}
          logoPath={page.business.logoPath}
        />
        <p className="business-public__ask">
          Who served you? Tap their name to tip them. The tip goes to them.
        </p>
        <StaffPicker
          business={page.business.slug}
          businessName={page.business.name}
          location={page.location.slug}
          locationName={page.location.name}
          people={page.people}
          qr={query['src'] === 'qr'}
        />
        <footer className="business-public__foot">
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
        </footer>
      </div>
    </main>
  );
}
