import { usePathname, useRouter } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  BachsPaymentAccountStatus,
  CollectStatusView,
  LiveEventType,
  MyAccount,
  MyBusinessRoles,
  MyGivingRoles,
  MyProfile,
  RecoveryEmailStatus,
  VisitsToday,
} from '@tipme/contracts';
import { AccountContext } from '@/components/account/account-context';
import { RecipientContext } from '@/components/account/recipient-context';
import {
  useWhatsNewLoader,
  WhatsNewContext,
} from '@/components/dashboard/whats-new-context';
import { LiveProvider, useLiveEvents } from '@/components/live/live-provider';
import { usePaymentMode } from '@/components/payment-mode-context';
import { useReleaseFlags } from '@/components/release-flags-context';
import { accountOnlyRoute } from '@/lib/account-only';
import { loadAccountOnly } from '@/lib/account-only-api';
import { keepJoinLink, takeJoinCode } from '@/lib/business/join-link';
import { WORK_CHANGED } from '@/lib/business/members-api';
import { forgetAllPendingInvites } from '@/lib/business/pending-invite';
import { businessLinks, loadBusinessRoles } from '@/lib/business/roles-api';
import { BUSINESS_ROLES_CHANGED } from '@/lib/business/setup-api';
import {
  accountOnlyLinks,
  links,
  moreLinks,
  type NavLink,
} from '@/lib/dashboard-nav';
import {
  dashboardLoadFailedBody,
  profileReadOutcome,
} from '@/lib/dashboard-load';
import { useDeveloperOpen } from '@/lib/developers/use-developer-open';
import { GIVING_ROLES_CHANGED, loadGivingRoles } from '@/lib/giving/setup-api';
import { hatsOf, type Hat } from '@/lib/hats';
import { liveProviderEnabled } from '@/lib/live-enabled';
import {
  attentionHere,
  COLLECT_BANK_CHANGED,
  collectBankSaved,
  ownerAttention,
  RECOVERY_EMAIL_CHANGED,
  shouldReadCollect,
  type AttentionItem,
} from '@/lib/owner-attention';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { useReferralConfig } from '@/lib/referral-client';
import { apiFetch } from '@/lib/session-client';
import { hasNewUpdates } from '@/lib/whats-new';
import { PhoneAlerts } from '~/alerts/phone-alerts';
import { forgetVisit } from '~/native/window';
import { Purchases } from '~/pro/purchases';
import { LoadFailed } from '~/ui/parts';
import { forgetFace } from '~/withdraw/face-pin';
import { useRelease } from './release';
import { Waiting } from './waiting';

/** What the menu, the header and the notices need. What a page needs is in the shared contexts. */
export interface Shell {
  profile: MyProfile | null;
  hats: readonly Hat[];
  roles: MyBusinessRoles | null;
  /** Null while TipMe Giving is off. */
  giving: MyGivingRoles | null;
  /** Every page the bottom bar lacks. */
  more: readonly NavLink[];
  needsFix: ReadonlySet<string>;
  /** This page's own reminders. */
  shown: readonly AttentionItem[] | null;
  newUpdates: boolean;
  canAddBusiness: boolean;
  /** Test mode in words, or null outside it. */
  test: { label: string; sentence: string | null } | null;
  /** False: nobody at TipMe heard it, so they are still signed in. `gone`: the account itself was just closed. */
  signOut: (gone?: boolean) => Promise<boolean>;
}
const ShellContext = createContext<Shell | null>(null);
export function useShell(): Shell {
  const value = useContext(ShellContext);
  if (!value) throw new Error('useShell must be used inside the dashboard');
  return value;
}

/**
 * Who is signed in and what they can open: the website's dashboard-shell.tsx, read for read, without its
 * drawing. Signed out → the first screen (and back here after); a login with no page → choose a username;
 * a read that failed → say so, with Try again.
 */
export function Session({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const copy = paymentModeCopy(usePaymentMode());
  const flags = useReleaseFlags();
  const known = useRelease() !== null;
  const [profile, setProfile] = useState<MyProfile | null>(null);
  // From the first profile read only: later writes return a profile without it.
  const [liveUpdates, setLiveUpdates] = useState(false);
  const [accountOnly, setAccountOnly] = useState<MyAccount | null>(null);
  const [accountRead, setAccountRead] = useState(0);
  const [loadFailed, setLoadFailed] = useState<'unreachable' | 'failed' | null>(
    null,
  );
  const settleRetry = useRef<(() => void) | null>(null);
  const referrals = useReferralConfig() !== null;
  const developers = useDeveloperOpen(true);
  const signingOut = useRef(false);

  useEffect(() => {
    let live = true;
    void apiFetch<MyProfile>('/v1/me/profile').then(async (result) => {
      if (!live || signingOut.current) return;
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
      // Only a signed-out answer is "signed out"; a server or network failure keeps the person here.
      if (outcome === 'failed' || outcome === 'unreachable') {
        setLoadFailed((prev) => prev ?? outcome);
        return;
      }
      keepJoinLink();
      if (outcome === 'signed_out') {
        forgetFace();
        router.replace(`/start?next=${encodeURIComponent(pathname)}` as never);
        return;
      }
      // Whether a login can be without a page isn't known until what is switched on is: this runs again then.
      if (!known) return;
      const found = await loadAccountOnly(flags);
      if (!live) return;
      if (!found) {
        router.replace('/sign-up' as never);
        return;
      }
      setAccountOnly(found.account);
      // The account has an address here that the website doesn't: without it there is no way to sign out.
      const elsewhere =
        pathname === '/dashboard/more'
          ? null
          : accountOnlyRoute(pathname, {
              manages: found.roles.manages.length > 0,
            });
      if (elsewhere) router.replace(elsewhere as never);
    });
    return () => {
      live = false;
    };
  }, [router, pathname, accountRead, flags, known]);

  const [business, setBusiness] = useState({ business: false, work: false });
  const [roles, setRoles] = useState<MyBusinessRoles | null>(null);
  const [giving, setGiving] = useState<MyGivingRoles | null>(null);
  useEffect(() => {
    const refresh = () => void loadGivingRoles().then(setGiving);
    refresh();
    window.addEventListener(GIVING_ROLES_CHANGED, refresh);
    return () => window.removeEventListener(GIVING_ROLES_CHANGED, refresh);
  }, []);
  useEffect(() => {
    const refresh = () =>
      void loadBusinessRoles().then((next) => {
        setRoles(next);
        const its = businessLinks(next);
        setBusiness(next && takeJoinCode() ? { ...its, work: true } : its);
      });
    refresh();
    window.addEventListener(BUSINESS_ROLES_CHANGED, refresh);
    window.addEventListener(WORK_CHANGED, refresh);
    return () => {
      window.removeEventListener(BUSINESS_ROLES_CHANGED, refresh);
      window.removeEventListener(WORK_CHANGED, refresh);
    };
  }, []);

  const account = useMemo<MyAccount | null>(
    () =>
      profile
        ? {
            userId: '',
            email: profile.email ?? null,
            emailVerified: profile.emailVerified,
            hasProfile: true,
            handle: profile.handle,
          }
        : accountOnly,
    [profile, accountOnly],
  );
  const signedIn = Boolean(profile || accountOnly);

  const [payments, setPayments] = useState<
    BachsPaymentAccountStatus | null | undefined
  >(undefined);
  const [visitsToday, setVisitsToday] = useState<number | null>(null);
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
        // Only a 404 means direct; a failed re-read keeps the last answer.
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
          const status = result.ok ? result.data : null;
          setPayments(status);
          if (
            status?.enabled &&
            !(status.status === 'ACTIVE' && status.chargesEnabled)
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
  const hasProfile = Boolean(profile);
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
        (result) => setNeedsRecoveryEmail(result.ok && !result.data.confirmed),
      );
    refresh();
    window.addEventListener(RECOVERY_EMAIL_CHANGED, refresh);
    return () => window.removeEventListener(RECOVERY_EMAIL_CHANGED, refresh);
  }, [pathname, accountRound]);
  const readProfile = useCallback(async () => {
    const result = await apiFetch<MyProfile>('/v1/me/profile');
    if (result.ok) setProfile(result.data);
  }, []);

  const attention = useMemo(
    () =>
      profile && payments !== undefined
        ? ownerAttention({
            profile,
            payments,
            needsRecoveryEmail,
            visitsToday,
            collect: payments ? (payments.collecting ?? null) : null,
            bankSaved:
              payments?.bank !== undefined
                ? payments.bank
                : collectRead.collect
                  ? collectBankSaved(collectRead.collect)
                  : null,
            collectPaused:
              payments?.paused ?? collectRead.collect?.paused ?? false,
            tipsStartSoon: payments?.tipsStartSoon ?? false,
            pausesOn: collectRead.collect?.pauseOn ?? null,
          })
        : null,
    [profile, payments, needsRecoveryEmail, visitsToday, collectRead],
  );
  const whatsNew = useWhatsNewLoader(
    profile?.handle ?? accountOnly?.userId ?? null,
  );

  const signOut = useCallback(
    async (gone = false) => {
      signingOut.current = true;
      const result = await apiFetch('/v1/auth/sign-out', {
        method: 'POST',
        body: {},
      });
      // Only the server's answer ends the visit: without it, whoever holds the phone next would be let in.
      if (!result.ok && result.status !== 401 && !gone) {
        signingOut.current = false;
        return false;
      }
      forgetAllPendingInvites();
      forgetVisit();
      forgetFace();
      // An invitation link they never answered was theirs, not the next person's.
      location.hash = '';
      router.replace('/start' as never);
      return true;
    },
    [router],
  );
  // Signed out from another device: the same as a signed-out load.
  const signedOutElsewhere = useCallback(() => {
    if (signingOut.current) return;
    forgetAllPendingInvites();
    forgetVisit();
    forgetFace();
    router.replace(`/start?next=${encodeURIComponent(pathname)}` as never);
  }, [router, pathname]);

  const shell = useMemo<Shell>(() => {
    const nav =
      accountOnly && !profile
        ? accountOnlyLinks({ ...business, referrals })
        : links(profile?.handle ?? null, {
            ...business,
            giving: (giving?.organisations.length ?? 0) > 0,
            referrals,
          });
    return {
      profile,
      hats: account ? hatsOf(account, roles, giving) : [],
      roles,
      giving,
      more: moreLinks(nav, { developers }),
      needsFix: new Set(attention?.map((item) => item.navHref)),
      shown: attentionHere(attention, pathname),
      newUpdates: hasNewUpdates(whatsNew.status),
      canAddBusiness: flags?.businessSignup === true,
      test: copy.dashboardBadge
        ? { label: copy.dashboardBadge, sentence: copy.withdrawNotice }
        : null,
      signOut,
    };
  }, [
    accountOnly,
    profile,
    business,
    referrals,
    giving,
    account,
    roles,
    developers,
    attention,
    pathname,
    whatsNew.status,
    flags,
    copy,
    signOut,
  ]);

  if (!signedIn)
    return loadFailed ? (
      <Waiting>
        <LoadFailed
          title="We couldn’t load your dashboard"
          body={dashboardLoadFailedBody(loadFailed)}
          onRetry={() =>
            new Promise<void>((resolve) => {
              settleRetry.current = resolve;
              setAccountRead((n) => n + 1);
            })
          }
        />
      </Waiting>
    ) : (
      <Waiting label="Loading your dashboard" />
    );

  return (
    <LiveProvider
      stream="me"
      enabled={liveProviderEnabled({ profile, liveUpdates })}
      onSignedOut={signedOutElsewhere}
    >
      <LiveSync
        onProfile={readProfile}
        onPayments={readPayments}
        onCollect={readCollect}
        home={shouldReadCollect({ pathname })}
        onAccount={() => setAccountRound((n) => n + 1)}
      />
      <ShellContext value={shell}>
        <AccountContext
          value={{
            account,
            roles,
            flags,
            accountOnly: !profile && Boolean(accountOnly),
            refreshAccount: () => setAccountRead((n) => n + 1),
          }}
        >
          <PhoneAlerts />
          <WhatsNewContext value={whatsNew}>
            {profile ? (
              <RecipientContext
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
                <Purchases />
                {children}
              </RecipientContext>
            ) : (
              children
            )}
          </WhatsNewContext>
        </AccountContext>
      </ShellContext>
    </LiveProvider>
  );
}

const PROFILE_CHANGED: readonly LiveEventType[] = ['profile.changed'];
const PAYMENTS_CHANGED: readonly LiveEventType[] = ['payments.changed'];
const COLLECT_CHANGED: readonly LiveEventType[] = [
  'tips.changed',
  'payments.changed',
  'notifications.changed',
  'withdrawals.changed',
];
const ACCOUNT_CHANGED: readonly LiveEventType[] = ['account.changed'];

/** The shell's own reads on the live signals (LiveShellSync on the web). */
function LiveSync({
  onProfile,
  onPayments,
  onCollect,
  home,
  onAccount,
}: {
  onProfile: () => Promise<void>;
  onPayments: () => Promise<void>;
  onCollect: () => Promise<void>;
  home: boolean;
  onAccount: () => void;
}) {
  useLiveEvents(PROFILE_CHANGED, onProfile);
  useLiveEvents(PAYMENTS_CHANGED, onPayments, { resync: false });
  useLiveEvents(COLLECT_CHANGED, onCollect, { resync: home });
  useLiveEvents(ACCOUNT_CHANGED, async () => onAccount(), { resync: false });
  return null;
}
