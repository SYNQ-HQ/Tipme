import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { resolveCover } from '@tipme/contracts';
import { AppreciationForm } from '@/components/appreciation-form';
import { BusinessHeader } from '@/components/business/business-header';
import { BusinessUnavailable } from '@/components/business/business-unavailable';
import { PosterStaff } from '@/components/business/poster/business-poster';
import {
  PosterRetry,
  PosterUnavailable,
} from '@/components/business/poster/business-poster-frame';
import {
  NotTakingTips,
  PersonNotTakingTips,
  PlaceDidNotLoad,
} from '@/components/business/place/place-pages';
import { PilotNotice } from '@/components/pilot-notice';
import { PageRetry } from '@/components/profile/page-retry';
import {
  TipsNotReady,
  TipsPausedHere,
} from '@/components/profile/tips-not-ready';
import { ProfileCover } from '@/components/profile/cover';
import { TippingOpensSoon } from '@/components/tipping-opens-soon';
import { loadStaffTipPage, withQrSource } from '@/lib/business/public-api';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { getDisplaySettings } from '@/lib/display-settings-api';
import { getPaymentMode } from '@/lib/payment-mode-api';
import { profileTippingClosed } from '@/lib/payment-mode';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import {
  PILOT_NOTICE_SUPPORT_EMAIL,
  PILOT_NOTICE_TEXT,
  pilotNoticeShown,
} from '@/lib/pilot';

// A staff tip page at a business (`/b/<business>/<location>/<handle>`, M2, PR B4): the person's
// own tip form, exactly as on their page, with "{name} at {business}". A code for someone no longer
// working here opens their own page (a 307, the tip unlabelled); unknown or not yet verified shows
// the "isn't taking tips" state (M11).
export const instant = false;

type Props = {
  params: Promise<{ business: string; location: string; handle: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const NOINDEX = { index: false, follow: false } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { business, location, handle } = await params;
  const page = await loadStaffTipPage(business, location, handle);
  if (page === 'unreachable')
    return { title: 'Let’s try that again', robots: NOINDEX };
  if (!page || 'redirectTo' in page)
    return { title: 'Not taking tips', robots: NOINDEX };
  return {
    title: page.business.name,
    robots: NOINDEX,
    openGraph: { title: page.business.name, siteName: 'TipMe' },
  };
}

export default async function BusinessStaffPage({
  params,
  searchParams,
}: Props) {
  const { business, location, handle } = await params;
  const query = await searchParams;
  // The poster page (the public pages board's B3, 16 Dec 2026) while the dashboard_poster switch
  // is on, or for a person on the preview list who chose it; today's page otherwise. Presentation
  // only: the tip panel below is built once and is the same element either way.
  // The redesign (24 and 25 Dec 2026, behind public_redesign) comes before both.
  const [page, poster, redesign] = await Promise.all([
    loadStaffTipPage(business, location, handle),
    getGivePosterOn(),
    getPublicRedesignOn(),
  ]);
  if (page === 'unreachable') {
    const retry = withQrSource(`/b/${business}/${location}/${handle}`, query);
    if (redesign) return <PlaceDidNotLoad href={retry} />;
    return poster ? <PosterRetry href={retry} /> : <PageRetry href={retry} />;
  }
  if (!page && redesign) return <NotTakingTips business={business} />;
  if (!page) return poster ? <PosterUnavailable /> : <BusinessUnavailable />;
  // Temporary: they may work here again, and the printed code should follow.
  if ('redirectTo' in page) redirect(withQrSource(page.redirectTo, query));
  if (redesign && page.notTakingTips)
    return (
      <PersonNotTakingTips
        page={page}
        someoneElse={withQrSource(
          `/b/${page.business.slug}/${page.location.slug}`,
          query,
        )}
      />
    );
  const { profile, person } = page;
  const mode = await getPaymentMode();
  const copy = paymentModeCopy(mode);
  const pilotShown = pilotNoticeShown(
    await getDisplaySettings(),
    process.env,
    mode,
  );
  const opensSoon = !copy.payable || profileTippingClosed(mode, profile);
  const firstName = person.shownName;
  const someoneElse = withQrSource(
    `/b/${page.business.slug}/${page.location.slug}`,
    query,
  );
  // The tip's label, and the split told before paying: the same in every look.
  const workplace = {
    memberId: person.memberId,
    name: page.business.name,
    slug: page.business.slug,
    ...(page.share
      ? {
          share: {
            personKeepsPercent: page.share.personKeepsPercent,
            businessPercent: page.share.businessPercent,
          },
        }
      : {}),
  };
  if (redesign) {
    const [{ StaffTipPage, TipsNotReadyYet }, { TipForm }, { TipsOpenSoon }] =
      await Promise.all([
        import('@/components/pub/tip-page'),
        import('@/components/pub/tip-form'),
        import('@/components/pub/tips-open-soon'),
      ]);
    return (
      <StaffTipPage
        page={page}
        someoneElse={someoneElse}
        // A business has no cover of its own: TipMe's automatic one, always the same for it.
        cover={
          <ProfileCover
            cover={resolveCover({
              handle: page.business.slug,
              coverPath: null,
              coverDesign: null,
              coverColour: null,
            })}
            priority
          />
        }
        panel={
          opensSoon ? (
            <TipsOpenSoon handle={profile.handle} name={firstName} />
          ) : profile.acceptingTips === false ? (
            <TipsNotReadyYet
              name={firstName}
              someoneElse={{ href: someoneElse, place: page.location.name }}
            />
          ) : (
            <TipForm
              paymentMode={mode}
              {...(pilotShown ? { pilotNotice: <PilotNotice /> } : {})}
              recipient={firstName}
              handle={profile.handle}
              refundFeeBps={profile.refundFeeBps}
              {...(profile.tipAmounts
                ? { tipAmounts: profile.tipAmounts }
                : {})}
              business={workplace}
            />
          )
        }
      />
    );
  }
  const panel = page.notTakingTips ? (
    <TipsPausedHere recipient={firstName} place={page.location.name} />
  ) : opensSoon ? (
    <TippingOpensSoon handle={profile.handle} name={firstName} />
  ) : profile.acceptingTips === false ? (
    <TipsNotReady recipient={firstName} />
  ) : (
    <AppreciationForm
      surface="profile"
      paymentMode={mode}
      {...(pilotShown
        ? {
            pilotNotice: <PilotNotice />,
            barNotice: (
              <>
                {PILOT_NOTICE_TEXT}{' '}
                <a href={`mailto:${PILOT_NOTICE_SUPPORT_EMAIL}`}>
                  {PILOT_NOTICE_SUPPORT_EMAIL}
                </a>
              </>
            ),
          }
        : {})}
      recipient={firstName}
      handle={profile.handle}
      {...(profile.tipAmounts ? { tipAmounts: profile.tipAmounts } : {})}
      business={workplace}
    />
  );
  if (poster)
    return (
      <PosterStaff page={page} panel={panel} someoneElseHref={someoneElse} />
    );
  return (
    <main id="main" tabIndex={-1} className="profile-page business-staff">
      <div className="profile-sheet business-public__sheet">
        <BusinessHeader
          name={page.business.name}
          location={page.location.name}
          titleLevel="p"
          onToday={page.person.onShift}
          logoPath={page.business.logoPath}
        />
        <h1 className="business-staff__title">
          {firstName} <span>at {page.business.name}</span>
        </h1>
        <aside
          className="profile-composer tip-instrument business-staff__composer"
          aria-label={`Tip ${firstName}`}
          data-tip-panel
        >
          {panel}
        </aside>
        <footer className="business-public__foot">
          <Link href={someoneElse}>Someone else at {page.location.name}</Link>
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
        </footer>
      </div>
    </main>
  );
}
