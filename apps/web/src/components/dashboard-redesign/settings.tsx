'use client';
import { usePathname } from 'next/navigation';
import {
  Fragment,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { CampaignList, OwnPayoutDestinationState } from '@tipme/contracts';
import { useProPlan } from '@/app/dashboard/settings/sections/plan';
import {
  useNumberMove,
  useRecoveryEmail,
} from '@/app/dashboard/settings/sections/use-security';
import { useThanks } from '@/app/dashboard/settings/sections/use-thanks';
import { useAccount } from '@/components/account/account-context';
import {
  RecipientContext,
  useRecipient,
} from '@/components/account/recipient-context';
import { useCollectStatus } from '@/components/dashboard/collect-status';
import { usePanel } from '@/components/dashboard/use-panel';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useStudioOn } from '@/components/dashboard-poster/lower/use-studio-on';
import { useLiveEvents } from '@/components/live/live-provider';
import { LOOK_LABEL } from '@/lib/dashboard-redesign';
import { dateOf } from '@/lib/lagos-time';
import { accountOnlyEmailPrefKeys } from '@/lib/notification-prefs';
import { campaignsLine } from '@/lib/redesign-campaigns';
import {
  placeOf,
  SETTINGS,
  titleOf,
  type SettingsId,
  type SettingsSheet,
} from '@/lib/redesign-settings';
import { whenAt } from '@/lib/redesign-withdraw';
import { OwnPageSheet } from './own-page-sheet';
import { EmailsPanel, SettingsAlerts, useAlerts } from './settings-alerts';
import { SettingsBank } from './settings-bank';
import { SettingsData } from './settings-data';
import { SettingsDevice } from './settings-device';
import { SettingsPage } from './settings-page';
import { SettingsPlan } from './settings-plan';
import { SettingsSecurity } from './settings-security';
import { SettingsThanks } from './settings-thanks';
import { Face, SetRow } from './settings-parts';
import { Toast, useToast } from './toast';
import { useLook } from './use-look';
import { useWide } from './use-wide';

const PATH = '/dashboard/settings';
const PLAN_SIGNALS = ['pro.changed', 'profile.changed'] as const;

function onHash(tell: () => void) {
  window.addEventListener('hashchange', tell);
  window.addEventListener('popstate', tell);
  return () => {
    window.removeEventListener('hashchange', tell);
    window.removeEventListener('popstate', tell);
  };
}

/**
 * The redesigned Settings (approved on the review board, 24 Dec 2026): eight parts, each setting in
 * one place. A phone opens a list that says what is set now; a computer keeps the list beside the
 * part. Small jobs open in a sheet. Every read, rule and request is today's own, shared as hooks
 * (settings/sections/use-*.ts).
 */
export function SettingsRedesign() {
  const hasPage = useContext(RecipientContext) !== null;
  // Next keeps a page you left hidden in the document: draw nothing behind another screen.
  const here = usePathname() === PATH;
  return !here ? null : hasPage ? <Settings /> : <PagelessSettings />;
}

/** The part and the sheet the address asks for, and the sheet that is open. */
function usePlace() {
  const hash = useSyncExternalStore(
    onHash,
    () => location.hash,
    () => '',
  );
  const place = placeOf(hash);
  const [sheet, setSheet] = useState<SettingsSheet | null>(place.sheet);
  // A new address opens its own sheet, or none: a sheet never stays over another part.
  const [seen, setSeen] = useState(hash);
  if (seen !== hash) {
    setSeen(hash);
    setSheet(place.sheet);
  }
  return { hash, part: place.part, sheet, setSheet };
}

/**
 * A login with a business and no page (approved 25 Dec 2026): what belongs to the login, on one
 * screen, and the offer of a page. Its email choices are TipMe's updates and, while referrals are on,
 * the daily summary.
 */
function PagelessSettings() {
  const { hash, sheet, setSheet } = usePlace();
  const { text, say } = useToast();
  const recovery = useRecoveryEmail();
  const alerts = useAlerts(say, accountOnlyEmailPrefKeys);
  // Someone who left their business, or works at one, isn't told they run it.
  const runs = (useAccount().roles?.manages.length ?? 0) > 0;
  const [starting, setStarting] = useState(false);
  const own = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hash === '#own-page') own.current?.focus();
  }, [hash]);
  return (
    <>
      <div className="dr-title">
        <h1>Settings</h1>
      </div>
      <Moves />
      <div
        ref={own}
        id="own-page"
        tabIndex={-1}
        role="group"
        aria-labelledby="own-page-title"
        className="dr-notice dr-notice--own"
      >
        <span>
          <b id="own-page-title">Your own page</b>
          {runs
            ? 'You run a business here. You can have a page of your own too, with your own link.'
            : 'You can have a page of your own, with your own link.'}
        </span>
        <button
          type="button"
          className="dr-btn dr-btn--black dr-btn--small"
          onClick={() => setStarting(true)}
        >
          Start my page
        </button>
      </div>
      <div className="dr-setpart">
        <SettingsSecurity
          sheet={sheet}
          open={setSheet}
          say={say}
          recovery={recovery}
        />
        {alerts.keys.length > 0 && (
          <div className="dr-setbelow">
            <EmailsPanel alerts={alerts}>
              Sign-in codes, security and changes to your account are always
              emailed.
            </EmailsPanel>
          </div>
        )}
      </div>
      {starting && <OwnPageSheet onClose={() => setStarting(false)} />}
      <Toast text={text} />
    </>
  );
}

function Settings() {
  const wide = useWide();
  const { sheet, setSheet, ...place } = usePlace();
  const part = place.part ?? (wide ? 'page' : null);
  const { text, say } = useToast();
  // Kept here, not in the part, so a half-written thank-you survives a look at another part.
  const thanks = useThanks();
  const plan = useProPlan();
  useLiveEvents(PLAN_SIGNALS, plan.load, { resync: false });
  const recovery = useRecoveryEmail();
  const alerts = useAlerts(say);
  const collect = useCollectStatus();
  const bank = useBankLine(collect);
  const [look] = useLook();
  const { profile } = useRecipient();
  const studioOn = useStudioOn(profile.plan);

  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [part]);

  const { pro } = plan;
  const now: Record<SettingsId, string> = {
    page: `${profile.displayName}. ${profile.pageState === 'live' ? 'Live' : 'Not live'}`,
    yours: profile.thanks?.line || 'Not written yet',
    paid: bank,
    notifications: alerts.line,
    security:
      recovery.status?.confirmed === false
        ? 'Add a recovery email'
        : (profile.email ?? ''),
    plan: !pro
      ? ''
      : !plan.onPro
        ? 'Free'
        : pro.next
          ? `Pro until ${dateOf(pro.next.endsAt)}`
          : plan.grace && pro.current
            ? `Pro ended. Pay by ${dateOf(pro.current.graceEndsAt)}`
            : pro.source === 'staff' || !pro.current
              ? 'Pro, from the TipMe team'
              : plan.inStore?.renews
                ? `Pro, renews ${dateOf(plan.inStore.paidUntil)}`
                : `Pro until ${dateOf(pro.current.endsAt)}`,
    device: `${LOOK_LABEL[look]} dashboard`,
    data: 'Download, or close your account',
  };
  const dot = (id: SettingsId) =>
    ((id === 'security' && recovery.status?.confirmed === false) ||
      (id === 'plan' && plan.grace)) && (
      <i className="dr-need">
        <span className="sr-only">Needs your attention</span>
      </i>
    );

  const shared = { sheet, open: setSheet, say };
  const PART: Record<SettingsId, () => ReactNode> = {
    page: () => <SettingsPage {...shared} studioOn={studioOn} />,
    yours: () => <SettingsThanks thanks={thanks} say={say} />,
    paid: () => <SettingsBank status={collect} />,
    notifications: () => <SettingsAlerts alerts={alerts} />,
    security: () => <SettingsSecurity {...shared} recovery={recovery} />,
    plan: () => <SettingsPlan plan={plan} />,
    device: () => <SettingsDevice />,
    data: () => <SettingsData say={say} />,
  };

  return (
    <>
      {part && !wide && (
        <a className="dr-setback" href="#">
          <NavIcon name="chev" />
          Settings
        </a>
      )}
      <div className="dr-title">
        <h1 ref={heading} tabIndex={-1}>
          {part && !wide ? titleOf(part) : 'Settings'}
        </h1>
      </div>
      <Moves />
      <div className="dr-set">
        {wide && (
          <nav className="dr-setnav" aria-label="Settings">
            {SETTINGS.map(({ id, title }) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={part === id ? 'page' : undefined}
              >
                {title}
                {dot(id)}
              </a>
            ))}
          </nav>
        )}
        <div className="dr-setpart">
          {part ? (
            // A part starts afresh, but for what is kept above.
            <section key={part} aria-label={titleOf(part)}>
              {PART[part]()}
            </section>
          ) : (
            <>
              <div className="dr-panel dr-setme">
                <Face of={profile} size={56} />
                <span>
                  <b>{profile.displayName}</b>
                  <small>@{profile.handle}</small>
                </span>
              </div>
              <nav className="dr-panel dr-setlist" aria-label="Settings">
                {SETTINGS.map(({ id, title }) => (
                  <Fragment key={id}>
                    <SetRow
                      title={title}
                      now={now[id]}
                      after={dot(id)}
                      href={`#${id}`}
                    />
                    {id === 'yours' && <CampaignsRow />}
                  </Fragment>
                ))}
              </nav>
            </>
          )}
        </div>
      </div>
      <Toast text={text} />
    </>
  );
}

/**
 * Campaigns have a page of their own; people look for them here too (batch 45, approved 31 Dec
 * 2026). Only on a phone: on a computer they are always in the menu above.
 */
function CampaignsRow() {
  const { data } = usePanel<CampaignList>('/v1/me/campaigns');
  return (
    <SetRow
      title="Campaigns"
      now={data ? campaignsLine(data.campaigns) : ''}
      href="/dashboard/campaigns"
    />
  );
}

/** The bank in one line; empty until it is known, so nothing wrong is said for a moment. */
function useBankLine({
  collect,
  known,
  failed,
}: ReturnType<typeof useCollectStatus>): string {
  const own = usePanel<OwnPayoutDestinationState>('/v1/me/payout-destination', {
    resync: false,
  });
  if (failed || !known) return '';
  if (!collect && !own.data) return '';
  const bank = collect
    ? collect.readdBank
      ? null
      : collect.bank
    : own.data?.destination;
  return bank ? `${bank.bankName} ••${bank.last4}` : 'Not added yet';
}

/** Someone asked to move this account to a new number: said above every part, until it is stopped. */
function Moves() {
  const number = useNumberMove();
  const other = number.pending[0];
  return (
    <>
      {other && (
        <div className="dr-notice" role="alert">
          <span>
            <b>Your number is about to change</b>
            Someone asked to move this account to a number ending{' '}
            {other.newPhoneHint} on {whenAt(other.effectiveAt)}. If this wasn’t
            you, stop it now.
          </span>
          <button
            type="button"
            className="dr-btn dr-btn--black dr-btn--small"
            onClick={() => void number.cancel()}
          >
            Stop it
          </button>
        </div>
      )}
    </>
  );
}
