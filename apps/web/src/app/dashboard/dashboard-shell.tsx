'use client';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  BachsPaymentAccountStatus,
  CollectStatusView,
  MyAccount,
  MyBusinessRoles,
  MyGivingRoles,
  MyProfile,
  RecoveryEmailStatus,
  VisitsToday,
} from '@tipme/contracts';
import { Button, Container, Skeleton, Slip } from '@tipme/ui';
import { RecipientContext } from '@/components/account/recipient-context';
import { AccountContext } from '@/components/account/account-context';
import {
  AccountMoveNotice,
  AccountMoveProvider,
} from '@/components/account/account-move';
import { HatSwitcher } from '@/components/dashboard/hat-switcher';
import {
  DashboardPreviewToggle,
  useDashboardPreview,
} from '@/components/dashboard/dashboard-preview-toggle';
import { TrialCardContext } from '@/components/dashboard/trial-card-context';
import { forgetAllPendingInvites } from '@/lib/business/pending-invite';
import { accountOnlyRoute } from '@/lib/account-only';
import { loadAccountOnly } from '@/lib/account-only-api';
import { useReleaseFlags } from '@/components/release-flags-context';
import { NotificationBell } from '@/components/dashboard/notification-bell';
import { OfflineLinks } from '@/components/dashboard/offline-links';
import { TestModePill } from '@/components/dashboard/test-mode-pill';
import {
  useWhatsNewLoader,
  WhatsNewContext,
} from '@/components/dashboard/whats-new-context';
import { hatsOf } from '@/lib/hats';
import { LiveProvider, useLiveEvents } from '@/components/live/live-provider';
import { liveProviderEnabled } from '@/lib/live-enabled';
import { usePaymentMode } from '@/components/payment-mode-context';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import {
  attentionHere,
  ownerAttention,
  COLLECT_BANK_CHANGED,
  collectBankSaved,
  shouldReadCollect,
  RECOVERY_EMAIL_CHANGED,
  recoveryEmailWanted,
} from '@/lib/owner-attention';
import { apiFetch } from '@/lib/session-client';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  dashboardLoadFailedBody,
  profileReadOutcome,
} from '@/lib/dashboard-load';
import { businessLinks, loadBusinessRoles } from '@/lib/business/roles-api';
import { BUSINESS_ROLES_CHANGED } from '@/lib/business/setup-api';
import { keepJoinLink, takeJoinCode } from '@/lib/business/join-link';
import { WORK_CHANGED } from '@/lib/business/members-api';
import { GIVING_ROLES_CHANGED, loadGivingRoles } from '@/lib/giving/setup-api';
import { hasNewUpdates } from '@/lib/whats-new';
import { useReferralConfig } from '@/lib/referral-client';
import { useDeveloperOpen } from '@/lib/developers/use-developer-open';
import {
  accountOnlyLinks,
  isCurrent,
  links,
  moreLinks,
  posterTabs,
  sceneFor,
  themeFor,
  WHATS_NEW,
} from '@/lib/dashboard-nav';
import { Banner } from '@/components/dashboard-poster/banner';
import { bannerIcon } from '@/lib/poster-banners';
import { PubFrame } from '@/components/pub/pub-frame';
import { RedesignFrame } from '@/components/dashboard-redesign/frame';
import { MakeLive } from '@/components/dashboard-redesign/make-live';
import { InRedesign } from '@/components/dashboard-redesign/redesign-or';
import { TipArrivals } from '@/components/dashboard-redesign/tip-arrivals';
import { useToast } from '@/components/dashboard-redesign/toast';
import { useLook } from '@/components/dashboard-redesign/use-look';
import { drawsRedesign, type RedesignDrawnBy } from '@/lib/dashboard-redesign';
import { clearDashboardTickets } from '@/lib/dashboard-tickets';
import { trialCardNow } from '@/lib/dashboard-trial';
import { DarkReadyContext } from './dark-ready';
import { PageSceneContext, type PageScene } from './page-scene';
import { PosterFrame, usePosterTheme } from './poster-frame';

/** The dot after an update goes live, with words for screen readers. */
const newUpdatesDot = (
  <span className="dashboard-nav__dot">
    <span className="sr-only"> (new updates)</span>
  </span>
);

/**
 * Loads the signed-in recipient's page. Signed out → sign in (and come back here); signed in
 * without a page → choose a handle; a read that failed → the error slip with Try again.
 */
export function DashboardShell({
  children,
  pilotNotice,
  poster,
  redesignBy = null,
  trialTicket = false,
}: {
  children: React.ReactNode;
  /** The pilot notice, rendered on the server (null outside live mode). */
  pilotNotice?: ReactNode;
  /**
   * The dashboard_poster switch, read on the server: the poster frame (plan
   * 2026-12-12-dashboard-home-fidelity) in place of today's bar. Off (or absent) is today's shell.
   */
  poster?: boolean;
  /**
   * Why the server draws the redesigned dashboard (owner, 24 Dec 2026): the dashboard_redesign switch,
   * or this browser's trial ticket (25 Dec 2026). It wins over the poster, but only on the screens
   * rebuilt so far (lib/dashboard-redesign.ts); the rest are as they are. Null: not drawn.
   */
  redesignBy?: RedesignDrawnBy;
  /** This browser holds a trial ticket, in use or not. */
  trialTicket?: boolean;
}) {
  const redesign = redesignBy !== null;
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const copy = paymentModeCopy(usePaymentMode());
  const [profile, setProfile] = useState<MyProfile | null>(null);
  // From the first profile read only (later writes return a profile without it): with live updates
  // off, no stream is opened and the page makes exactly the requests it made before the feature.
  const [liveUpdates, setLiveUpdates] = useState(false);
  // Business sign-up (Task D4): a login with a business and no page uses the dashboard as itself.
  const [accountOnly, setAccountOnly] = useState<MyAccount | null>(null);
  const [accountRead, setAccountRead] = useState(0);
  // The first profile read failed for a reason that isn't the session (UI audit, 15 Nov 2026).
  const [loadFailed, setLoadFailed] = useState<'unreachable' | 'failed' | null>(
    null,
  );
  // Try again settles once the read it started has answered.
  const settleRetry = useRef<(() => void) | null>(null);
  const flags = useReleaseFlags();
  // Null while the referrals switch is off (the API answers 404): no Referrals link then.
  const referrals = useReferralConfig() !== null;
  // Developers (public API step 6b): in More and the account menu only while the API is open.
  // Only the poster and redesigned dashboards have the link, so the old one never reads it.
  const developers = useDeveloperOpen(poster === true || redesign);

  useEffect(() => {
    let live = true;
    void apiFetch<MyProfile>('/v1/me/profile').then(async (result) => {
      if (!live) return;
      const outcome = profileReadOutcome(result);
      if (outcome !== 'failed' && outcome !== 'unreachable')
        setLoadFailed(null);
      settleRetry.current?.();
      settleRetry.current = null;
      if (result.ok) {
        setProfile(result.data);
        setLiveUpdates(result.data.liveUpdates === true);
        setAccountOnly(null);
        return;
      }
      // Only a signed-out answer is "signed out". A server or network failure keeps the person
      // here, with Try again: sending them to Sign in would loop ("Go to my dashboard").
      if (outcome === 'failed' || outcome === 'unreachable') {
        // A page already on screen stays: this is only the first read's failure.
        setLoadFailed((prev) => prev ?? outcome);
        return;
      }
      // A business invitation's link (`#join=`) is a fragment: it survives sign-in only in
      // this tab's storage, and never in `next`.
      keepJoinLink();
      if (outcome === 'signed_out') {
        router.replace(`/sign-in?next=${encodeURIComponent(pathname)}`);
        return;
      }
      // No page: with business sign-up on, someone who runs a business stays (never /sign-up);
      // everyone else chooses a handle, as today.
      const found = await loadAccountOnly(flags);
      if (!live) return;
      if (!found) {
        router.replace('/sign-up');
        return;
      }
      setAccountOnly(found.account);
      const elsewhere = accountOnlyRoute(pathname, {
        manages: found.roles.manages.length > 0,
      });
      if (elsewhere) router.replace(elsewhere);
    });
    return () => {
      live = false;
    };
  }, [router, pathname, accountRead, flags]);

  // Once per dashboard load: while BUSINESS_ENABLED is off the API answers 404 and no link shows.
  const [business, setBusiness] = useState({ business: false, work: false });
  const [roles, setRoles] = useState<MyBusinessRoles | null>(null);
  // TipMe Giving (Task 10): null while the switch is off (the API answers 404), so nothing shows.
  const [giving, setGiving] = useState<MyGivingRoles | null>(null);
  useEffect(() => {
    const refresh = () => void loadGivingRoles().then(setGiving);
    refresh();
    // Again after registering an organisation or joining one, so its hat shows without a reload.
    window.addEventListener(GIVING_ROLES_CHANGED, refresh);
    return () => window.removeEventListener(GIVING_ROLES_CHANGED, refresh);
  }, []);
  useEffect(() => {
    const refresh = () =>
      void loadBusinessRoles().then((roles) => {
        setRoles(roles);
        const links = businessLinks(roles);
        // An invitation link kept through sign-in (or sign-up) leads to Work, where it is answered.
        setBusiness(roles && takeJoinCode() ? { ...links, work: true } : links);
      });
    refresh();
    // Again after creating a business (PR B1), so its Business link shows without a reload; and
    // after accepting an invitation on Work (business sign-up: a manager with no page).
    window.addEventListener(BUSINESS_ROLES_CHANGED, refresh);
    window.addEventListener(WORK_CHANGED, refresh);
    return () => {
      window.removeEventListener(BUSINESS_ROLES_CHANGED, refresh);
      window.removeEventListener(WORK_CHANGED, refresh);
    };
  }, []);
  // With a page, the login is drawn from the page's own read: no extra request.
  const account: MyAccount | null = profile
    ? {
        userId: '',
        email: profile.email ?? null,
        emailVerified: profile.emailVerified,
        hasProfile: true,
        handle: profile.handle,
      }
    : accountOnly;
  const signedIn = Boolean(profile || accountOnly);
  // Preview emails (owner, 13 Dec 2026): a listed person flips between the two dashboards while the
  // switch is off. Only with a page (a login with only a business keeps today's shell either way).
  const preview = useDashboardPreview(
    signedIn,
    poster === true,
    redesignBy,
    trialTicket,
  );
  const trialCard = trialCardNow(preview.preview, {
    poster: poster === true,
    redesignBy,
  });
  const previewToggle = (className?: string) => (
    <DashboardPreviewToggle
      preview={preview.preview}
      hasProfile={Boolean(profile)}
      choose={preview.choose}
      chooseTrial={preview.chooseTrial}
      className={className}
    />
  );

  // Read on every page change too, so a finished setup clears its notice on the next click.
  const [payments, setPayments] = useState<
    BachsPaymentAccountStatus | null | undefined
  >(undefined);
  const [visitsToday, setVisitsToday] = useState<number | null>(null);
  // The one read of the You collect status (GET /v1/me/collect) for the whole dashboard: Home's
  // passive line, the add-bank to-do and the nav dot all come from it, so they never disagree and
  // it costs one request, not one per page change (the route is rate-limited). Same rules as
  // useCollectStatus: only a 404 means direct; a failure before a first answer is `failed`; a failed
  // re-read keeps the last answer.
  const [collectRead, setCollectRead] = useState<{
    collect: CollectStatusView | null;
    known: boolean;
    failed: boolean;
  }>({ collect: null, known: false, failed: false });
  const readCollect = useCallback(
    () =>
      apiFetch<CollectStatusView>('/v1/me/collect').then((result) => {
        if (result.ok)
          setCollectRead({
            collect: result.data.mode === 'collect' ? result.data : null,
            known: true,
            failed: false,
          });
        else if (result.status === 404)
          setCollectRead({ collect: null, known: true, failed: false });
        else
          setCollectRead((prev) =>
            prev.known ? prev : { ...prev, failed: true },
          );
      }),
    [],
  );
  const readPayments = useCallback(
    () =>
      apiFetch<BachsPaymentAccountStatus>('/v1/me/payment-account').then(
        (result) => {
          const account = result.ok ? result.data : null;
          setPayments(account);
          // Only worth asking while tips are blocked: the number is shown in that notice alone.
          if (
            account?.enabled &&
            !(account.status === 'ACTIVE' && account.chargesEnabled)
          )
            void apiFetch<VisitsToday>('/v1/me/visits-today').then((visits) =>
              setVisitsToday(visits.ok ? visits.data.visits : null),
            );
        },
      ),
    [],
  );
  const refreshAttention = useCallback(
    () => void readPayments(),
    [readPayments],
  );
  useEffect(refreshAttention, [refreshAttention, pathname]);
  // Read when the page is known and on each page change that needs it (shouldReadCollect: every
  // Home visit, and any page while no read has answered), and again when a bank is added.
  const hasProfile = Boolean(profile);
  // On Home only (shouldReadCollect): the route is rate-limited per person, and Withdraw and
  // Settings read it themselves. One read per Home load; a failed one is tried on the next visit.
  useEffect(() => {
    if (hasProfile && shouldReadCollect({ pathname })) void readCollect();
  }, [hasProfile, pathname, readCollect]);
  useEffect(() => {
    const refresh = () => void readCollect();
    window.addEventListener(COLLECT_BANK_CHANGED, refresh);
    return () => window.removeEventListener(COLLECT_BANK_CHANGED, refresh);
  }, [readCollect]);
  const [needsRecoveryEmail, setNeedsRecoveryEmail] = useState(false);
  const [accountRound, setAccountRound] = useState(0);
  useEffect(() => {
    const refresh = () =>
      void apiFetch<RecoveryEmailStatus>('/v1/me/recovery-email').then(
        (result) =>
          setNeedsRecoveryEmail(result.ok && recoveryEmailWanted(result.data)),
      );
    refresh();
    window.addEventListener(RECOVERY_EMAIL_CHANGED, refresh);
    return () => window.removeEventListener(RECOVERY_EMAIL_CHANGED, refresh);
  }, [pathname, accountRound]);
  // Plan, suspension and page edits from staff, another tab or another device (live updates).
  const readProfile = useCallback(async () => {
    const result = await apiFetch<MyProfile>('/v1/me/profile');
    if (result.ok) setProfile(result.data);
  }, []);
  const attention =
    profile && payments !== undefined
      ? ownerAttention({
          profile,
          payments,
          needsRecoveryEmail,
          visitsToday,
          // You collect: carried on the same read, so it is as fresh as the account itself. A read
          // that failed says nothing (null), and nothing is said about payments then.
          // An API from before `collecting` sends none: null too, never read as direct (R2-M3).
          collect: payments ? (payments.collecting ?? null) : null,
          // S4: carried on the payment-account read every page makes, so the paused to-do shows
          // everywhere; an API from before it sends none, and Home's collect read answers then
          // (null while loading or failed).
          bankSaved:
            payments?.bank !== undefined
              ? payments.bank
              : collectRead.collect
                ? collectBankSaved(collectRead.collect)
                : null,
          collectPaused:
            payments?.paused ?? collectRead.collect?.paused ?? false,
          // Owner, 18 Dec 2026: sign-ups paused, so an undecided page shown You collect waits.
          tipsStartSoon: payments?.tipsStartSoon ?? false,
          // From the first held tip: the date the page pauses without a bank (null before).
          pausesOn: collectRead.collect?.pauseOn ?? null,
        })
      : null;
  // The nav dots keep the full list; the reminders shown are this page's own.
  const needsFix = new Set(attention?.map((item) => item.navHref));
  const shown = attentionHere(attention, pathname);
  // Read once the profile has loaded (the person is known), and again after a seen call.
  // Read once the login is known: its page, or (business sign-up) the login with no page.
  const whatsNew = useWhatsNewLoader(
    profile?.handle ?? accountOnly?.userId ?? null,
  );
  const newUpdates = hasNewUpdates(whatsNew.status);

  // Set by Sign out: the sign-out ends this session's live stream too, and that stream's own
  // signed-out answer must not send the page to /sign-in?next=… after (or instead of) Sign out's
  // own move to /sign-in, whichever of the two happens to land last (CI, 16 Dec 2026).
  const signingOut = useRef(false);
  const signOut = async () => {
    signingOut.current = true;
    // An invitation typed here is this person's, not the next one's.
    forgetAllPendingInvites();
    await apiFetch('/v1/auth/sign-out', { method: 'POST', body: {} });
    // The new dashboards' tickets name this person: never left for the next one.
    await clearDashboardTickets();
    router.replace('/sign-in');
  };

  // A session ended elsewhere (sign out other devices): the same redirect as a signed-out load.
  const signedOutElsewhere = useCallback(() => {
    if (signingOut.current) return;
    forgetAllPendingInvites();
    void clearDashboardTickets();
    router.replace(`/sign-in?next=${encodeURIComponent(pathname)}`);
  }, [router, pathname]);

  const navLinks =
    accountOnly && !profile
      ? accountOnlyLinks({ ...business, referrals })
      : links(profile?.handle ?? null, {
          ...business,
          giving: (giving?.organisations.length ?? 0) > 0,
          referrals,
        });
  const badge = copy.dashboardBadge && (
    <TestModePill
      label={copy.dashboardBadge}
      detail={copy.dashboardBadgeDetail}
      sentence={copy.withdrawNotice}
    />
  );
  // The account menu, or Sign out: in today's bar, and in the poster frame's More sheet, where the
  // preview toggle sits above it (today's shell shows that toggle under its bar instead).
  const accountSlot = (signOutClass?: string) => (
    <>
      {signOutClass && previewToggle('dps-preview')}
      {accountMenu(signOutClass)}
    </>
  );
  const accountMenu = (signOutClass?: string) =>
    signedIn && account && flags?.businessSignup ? (
      <HatSwitcher
        account={account}
        roles={roles}
        giving={giving}
        personName={profile?.displayName ?? null}
        personAvatarPath={profile?.avatarPath ?? null}
        developers={developers}
        onSignOut={() => void signOut()}
      />
    ) : (
      profile && (
        <Button
          variant="quiet"
          className={signOutClass}
          onClick={() => void signOut()}
        >
          Sign out
        </Button>
      )
    );
  const pilot =
    pathname !== '/dashboard/welcome' &&
    pathname !== '/dashboard/withdraw' &&
    pilotNotice;
  const suspendedSlip = profile?.suspended && (
    <Slip tone="neutral" title="TipMe has paused your page">
      Visitors see “This page isn’t available right now” and nobody can start a
      new tip. Tips already on their way still reach you, and you can still
      withdraw your balance.
      {profile.suspendedReason && (
        <>
          {' '}
          Reason: <q>{profile.suspendedReason}</q>
        </>
      )}{' '}
      Questions? Reply to any TipMe email or contact support.
    </Slip>
  );
  // A short line from the shell itself: an offline tap, a page put live from its notice.
  const { text: said, say } = useToast();
  // Every page but the welcome: this protects the account, and an email about it can be missed.
  const moveNotice = (redesign: boolean) =>
    pathname !== '/dashboard/welcome' && (
      <AccountMoveNotice redesign={redesign} />
    );
  const attentionSlips = shown &&
    shown.length > 0 &&
    pathname !== '/dashboard/welcome' && (
      <section className="owner-attention" aria-label="Needs your attention">
        {shown.map((item) => (
          <Slip key={item.id} tone="neutral" title={item.title}>
            {item.body}
            {item.action && (
              <>
                {' '}
                <Link
                  className="tm-button tm-button--primary owner-attention__action"
                  href={item.action.href}
                >
                  {item.action.label}
                </Link>
              </>
            )}
          </Slip>
        ))}
      </section>
    );
  // The poster frame draws the same reminders as the reference's banners: same items, words and links.
  const posterAttention = shown &&
    shown.length > 0 &&
    pathname !== '/dashboard/welcome' && (
      <section
        className="owner-attention dps-banners"
        aria-label="Needs your attention"
      >
        {shown.map((item) => (
          <Banner
            key={item.id}
            icon={bannerIcon(item.id)}
            title={item.title}
            action={item.action}
          >
            {item.body}
          </Banner>
        ))}
      </section>
    );
  // The redesigned frame says the same things in its own white notice: same items, words and links.
  // The redesigned Home draws them itself, one at a time (homeNotices).
  const redesignNotices = (
    <>
      {profile?.suspended && (
        <div className="dr-notice">
          <span>
            <b>TipMe has paused your page</b>
            Visitors see “This page isn’t available right now” and nobody can
            start a new tip. Tips already on their way still reach you, and you
            can still withdraw your balance.
            {profile.suspendedReason && (
              <>
                {' '}
                Reason: <q>{profile.suspendedReason}</q>
              </>
            )}{' '}
            Questions? Reply to any TipMe email or contact support.
          </span>
        </div>
      )}
      {pathname !== '/dashboard' && shown && shown.length > 0 && (
        <section aria-label="Needs your attention">
          {shown.map((item) => (
            <div key={item.id} className="dr-notice">
              <span>
                <b>{item.title}</b>
                {item.body}
              </span>
              {item.id === 'page_offline' &&
              item.action &&
              profile &&
              pathname === '/dashboard/settings' ? (
                <MakeLive
                  label={item.action.label}
                  profile={profile}
                  setProfile={setProfile}
                  say={say}
                />
              ) : (
                item.action && (
                  <Link
                    className="dr-btn dr-btn--black dr-btn--small"
                    href={item.action.href}
                  >
                    {item.action.label}
                  </Link>
                )
              )}
            </div>
          ))}
        </section>
      )}
    </>
  );
  const redesignOn = drawsRedesign({
    on: redesign,
    pathname,
    hasPage: !(accountOnly && !profile),
    // Only the catch-all for unknown addresses ([...missing]) names this.
    lost: params.missing !== undefined,
  });
  // The page itself, in today's shell and the poster frame alike.
  const content = signedIn ? (
    <AccountContext.Provider
      value={{
        account,
        roles,
        flags,
        accountOnly: !profile && Boolean(accountOnly),
        refreshAccount: () => setAccountRead((n) => n + 1),
      }}
    >
      <WhatsNewContext.Provider value={whatsNew}>
        {profile ? (
          <RecipientContext.Provider
            value={{
              profile,
              setProfile,
              attention,
              collect: collectRead.collect,
              collectKnown: collectRead.known,
              collectFailed: collectRead.failed,
              refreshAttention,
              paymentsNeedSetup:
                payments === undefined ? null : Boolean(payments?.enabled),
            }}
          >
            <TrialCardContext.Provider
              value={
                trialCard
                  ? {
                      card: trialCard,
                      dashboard: redesignOn ? 'new' : 'old',
                      putAway: preview.putCardAway,
                    }
                  : null
              }
            >
              {redesignOn ? <TipArrivals>{children}</TipArrivals> : children}
            </TrialCardContext.Provider>
          </RecipientContext.Provider>
        ) : accountOnlyRoute(pathname, {
            manages: (roles?.manages.length ?? 1) > 0,
          }) ? (
          // On its way to the business: never draw a page that needs a page.
          <div className="dashboard-loading">
            <Skeleton label="Loading your dashboard" />
          </div>
        ) : (
          children
        )}
      </WhatsNewContext.Provider>
    </AccountContext.Provider>
  ) : loadFailed ? (
    <LoadFailed
      title="We couldn’t load your dashboard"
      onRetry={() =>
        new Promise<void>((resolve) => {
          settleRetry.current = resolve;
          setAccountRead((n) => n + 1);
        })
      }
    >
      {dashboardLoadFailedBody(loadFailed)}
    </LoadFailed>
  ) : (
    <div className="dashboard-loading">
      <Skeleton label="Loading your dashboard" />
    </div>
  );
  // The poster frame: the switch is on, and this login has a page (a login with only a business
  // keeps today's shell).
  const posterOn = poster === true && !(accountOnly && !profile);
  const [look] = useLook();
  const [theme, toggleTheme] = usePosterTheme();
  // A page outside DARK_READY that is built for dark anyway (the 404): dark-ready.tsx.
  const [darkPage, setDarkPage] = useState(false);
  // A page state that wears another scene than its page's (page-scene.tsx).
  const [pageScene, setPageScene] = useState<PageScene | undefined>();

  const live = (frame: ReactNode) => (
    // Around the bar too: the bell is live. It connects once the profile has loaded.
    <LiveProvider
      stream="me"
      enabled={liveProviderEnabled({ profile, liveUpdates })}
      onSignedOut={signedOutElsewhere}
    >
      <LiveShellSync
        onProfile={readProfile}
        onPayments={readPayments}
        onCollect={readCollect}
        // An ordinary page's answer is "nothing here" (404): once known, it isn't asked for again
        // on every resync, only when a bank is added or something about the money changes.
        home={
          shouldReadCollect({ pathname }) &&
          !(collectRead.known && !collectRead.collect)
        }
        onAccount={() => setAccountRound((n) => n + 1)}
      />
      <AccountMoveProvider signedIn={signedIn}>{frame}</AccountMoveProvider>
      <OfflineLinks say={say} />
      <div role="status" className="toast-region">
        {said && <div className="toast">{said}</div>}
      </div>
    </LiveProvider>
  );

  // The welcome is sign up's last step: that page's frame, with no dashboard around it.
  if (redesignOn && pathname === '/dashboard/welcome')
    return (
      <PubFrame tone="join" label="welcome">
        {live(content)}
      </PubFrame>
    );

  if (redesignOn)
    return (
      <main
        id="main"
        tabIndex={-1}
        className="dashboard-page dr"
        data-area="recipient"
        data-look={look}
      >
        {live(
          <RedesignFrame
            pathname={pathname}
            tabs={
              profile
                ? posterTabs(navLinks)
                : navLinks.filter((link) => link.phone)
            }
            more={moreLinks(navLinks, { developers })}
            needsFix={needsFix}
            newUpdates={newUpdates}
            who={
              profile && {
                name: profile.displayName,
                handle: profile.handle,
                pro: profile.plan === 'pro',
                avatarPath: profile.avatarPath ?? null,
              }
            }
            menu={{
              hats: account ? hatsOf(account, roles, giving) : [],
              giving,
              canAddBusiness: flags?.businessSignup === true,
              test: copy.dashboardBadge
                ? {
                    label: copy.dashboardBadge,
                    sentence: copy.withdrawNotice,
                  }
                : null,
              preview: previewToggle('dr-menupreview'),
              onSignOut: () => void signOut(),
            }}
            bell={
              signedIn && (
                <NotificationBell
                  variant="redesign"
                  tipsTold={Boolean(profile)}
                />
              )
            }
            banners={
              <>
                {pilot}
                {moveNotice(true)}
                {redesignNotices}
              </>
            }
          >
            <InRedesign.Provider value>{content}</InRedesign.Provider>
          </RedesignFrame>,
        )}
      </main>
    );

  if (posterOn)
    return (
      <main
        id="main"
        tabIndex={-1}
        className="dashboard-page dps"
        data-area="recipient"
        data-scene={
          (pageScene === undefined ? sceneFor(pathname) : pageScene) ??
          undefined
        }
        data-theme={darkPage ? theme : themeFor(pathname, theme)}
      >
        {live(
          <PosterFrame
            pathname={pathname}
            tabs={posterTabs(navLinks)}
            more={moreLinks(navLinks, { developers })}
            needsFix={needsFix}
            newUpdates={newUpdates}
            who={
              profile && {
                name: profile.displayName,
                handle: profile.handle,
                pro: profile.plan === 'pro',
                avatarPath: profile.avatarPath ?? null,
              }
            }
            theme={theme}
            darkPage={darkPage}
            onTheme={toggleTheme}
            badge={badge}
            bell={signedIn && <NotificationBell variant="poster" />}
            account={accountSlot('dps-signout')}
            banners={
              <>
                {pilot}
                {moveNotice(false)}
                {suspendedSlip}
                {posterAttention}
              </>
            }
          >
            <DarkReadyContext.Provider value={setDarkPage}>
              <PageSceneContext.Provider value={setPageScene}>
                {content}
              </PageSceneContext.Provider>
            </DarkReadyContext.Provider>
          </PosterFrame>,
        )}
      </main>
    );

  return (
    <main
      id="main"
      tabIndex={-1}
      className="dashboard-page"
      data-area="recipient"
    >
      {live(
        <Container>
          {/* The welcome is a moment of its own: no dashboard toolbar around it. */}
          {pathname !== '/dashboard/welcome' && (
            <div className="dashboard-bar">
              <nav aria-label="Dashboard" className="dashboard-nav">
                {navLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={
                      isCurrent(pathname, link.href) ? 'page' : undefined
                    }
                    data-desktop-only={link.phone ? undefined : ''}
                  >
                    {link.label}
                    {needsFix.has(link.href) && (
                      <span className="dashboard-nav__dot">
                        <span className="sr-only"> (needs your attention)</span>
                      </span>
                    )}
                    {link.href === WHATS_NEW && newUpdates && newUpdatesDot}
                  </Link>
                ))}
              </nav>
              {badge}
              {/* Phones only: the tab bar stays four items, so What's new sits beside the bell. */}
              {signedIn && (
                <Link
                  href={WHATS_NEW}
                  className="dashboard-bar__whats-new"
                  aria-current={
                    isCurrent(pathname, WHATS_NEW) ? 'page' : undefined
                  }
                >
                  What’s new
                  {newUpdates && newUpdatesDot}
                </Link>
              )}
              {/* Every login: notices belong to the account, so one with no page (a business
                  owner or manager who refers, or a BRM) sees its referral notices too. */}
              {signedIn && <NotificationBell />}
              {/* Business sign-up (Task D6): the account menu takes Sign out's place. */}
              {accountSlot()}
            </div>
          )}
          {pathname !== '/dashboard/welcome' && previewToggle()}
          {/* Withdraw carries its own beside the Withdraw action. */}
          {pilot}
          {moveNotice(false)}
          {suspendedSlip}
          {/* Not on the welcome, which walks through the same steps itself. */}
          {attentionSlips}
          {content}
        </Container>,
      )}
    </main>
  );
}

const PROFILE_CHANGED = ['profile.changed'] as const;
const PAYMENTS_CHANGED = ['payments.changed'] as const;
// What moves the You collect status: a tip changes what is kept, a check that ends writes a
// notification, a withdrawal ends the first-withdrawal cap (as useCollectStatus).
const COLLECT_CHANGED = [
  'tips.changed',
  'payments.changed',
  'notifications.changed',
  'withdrawals.changed',
] as const;
const ACCOUNT_CHANGED = ['account.changed'] as const;

/**
 * The shell's own reads, inside the live provider. The profile is also read on every resync: the
 * paused-page notice and the plan must not stay wrong after a dropped signal. The payment account
 * and recovery email only on their signals: they are read again on every page change anyway.
 */
function LiveShellSync({
  onProfile,
  onPayments,
  onCollect,
  home,
  onAccount,
}: {
  onProfile: () => Promise<void>;
  onPayments: () => Promise<void>;
  onCollect: () => Promise<void>;
  /** On Home, the only page that reads the collect status for the shell. */
  home: boolean;
  onAccount: () => void;
}) {
  useLiveEvents(PROFILE_CHANGED, onProfile);
  useLiveEvents(PAYMENTS_CHANGED, onPayments, { resync: false });
  // Its resync and poll read only on Home, as Home's own read did; other pages never read it here.
  useLiveEvents(COLLECT_CHANGED, onCollect, { resync: home });
  useLiveEvents(ACCOUNT_CHANGED, async () => onAccount(), { resync: false });
  return null;
}
