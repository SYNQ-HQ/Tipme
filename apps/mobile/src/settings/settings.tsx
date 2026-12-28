import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import type {
  MyProfile,
  OwnPayoutDestinationState,
  RecoveryEmailStatus,
} from '@tipme/contracts';
import { useProPlan } from '@/app/dashboard/settings/sections/plan';
import {
  useEmailMove,
  useNumberMove,
  useRecoveryEmail,
} from '@/app/dashboard/settings/sections/use-security';
import { useThanks } from '@/app/dashboard/settings/sections/use-thanks';
import {
  RecipientContext,
  useRecipient,
} from '@/components/account/recipient-context';
import { useCollectStatus } from '@/components/dashboard/collect-status';
import { usePanel } from '@/components/dashboard/use-panel';
import { useAlerts } from '@/components/dashboard-redesign/settings-alerts';
import { useLook } from '@/components/dashboard-redesign/use-look';
import { useLiveEvents } from '@/components/live/live-provider';
import { LOOK_LABEL } from '@/lib/dashboard-redesign';
import { dateOf } from '@/lib/lagos-time';
import { accountOnlyEmailPrefKeys } from '@/lib/notification-prefs';
import {
  placeOf,
  SETTINGS,
  titleOf,
  type SettingsId,
  type SettingsSheet,
} from '@/lib/redesign-settings';
import { whenAt } from '@/lib/redesign-withdraw';
import { apiFetch } from '@/lib/session-client';
import { useShell } from '~/shell/session';
import { Notice, Panel } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { PhoneAlertChoicesPanel } from '~/alerts/choices';
import { EmailsPanel, SettingsAlerts } from './alerts';
import { SettingsBank } from './bank';
import { SettingsData } from './data';
import { SettingsDevice } from './device';
import { NeedDot } from './need-dot';
import { OwnPageSheet } from './own-page-sheet';
import { Me, SettingsPage } from './page';
import { SetRow } from './parts';
import { SettingsPlan } from './plan';
import { SettingsSecurity } from './security';
import { SettingsThanks } from './thanks';

const PATH = '/dashboard/settings';
const PLAN_SIGNALS = ['pro.changed', 'profile.changed'] as const;

/**
 * Settings: a list that says what is set now, and a screen for each part, each setting in one place.
 * Small jobs open in a sheet. Every read, rule and request is the website's own hook.
 */
export function Settings() {
  return useContext(RecipientContext) ? <List /> : <Pageless sheet={null} />;
}

/** One part, by the id the website's address has after its `#`: some ids mean a sheet in a part. */
export function SettingsPart({ id }: { id: string }) {
  const hasPage = useContext(RecipientContext) !== null;
  const place = placeOf(`#${id}`);
  if (!hasPage) return <Pageless sheet={place.sheet} own={id === 'own-page'} />;
  if (!place.part) return <Redirect href={PATH as never} />;
  return <Part id={id} part={place.part} first={place.sheet} />;
}

/** The profile again: most of Settings is drawn from it. */
function useProfileRead() {
  const { setProfile } = useRecipient();
  return useCallback(async () => {
    const fresh = await apiFetch<MyProfile>('/v1/me/profile');
    if (fresh.ok) setProfile(fresh.data);
  }, [setProfile]);
}
function usePlanLive() {
  const plan = useProPlan();
  useLiveEvents(PLAN_SIGNALS, plan.load, { resync: false });
  return plan;
}

function List() {
  const { profile } = useRecipient();
  const readProfile = useProfileRead();
  const plan = usePlanLive();
  const recovery = usePanel<RecoveryEmailStatus>('/v1/me/recovery-email', {
    live: ['account.changed'],
  });
  const alerts = useAlerts(say);
  const bank = useBankLine();
  const [look] = useLook();
  const readAll = async () => {
    await Promise.all([
      readProfile(),
      plan.load(),
      recovery.reload(),
      alerts.reload(),
      bank.reload(),
    ]);
  };
  // Back from a part: what it changed shows here. Not on the first look, which has just read it.
  const again = useRef(readAll);
  useEffect(() => {
    again.current = readAll;
  });
  const left = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (left.current) void again.current();
      return () => {
        left.current = true;
      };
    }, []),
  );

  const { pro } = plan;
  const noWayBack = recovery.data?.confirmed === false;
  const now: Record<SettingsId, string> = {
    page: `${profile.displayName}. ${profile.pageState === 'live' ? 'Live' : 'Not live'}`,
    yours: profile.thanks?.line || 'Not written yet',
    paid: bank.line,
    notifications: alerts.line,
    security: noWayBack ? 'Add a recovery email' : (profile.email ?? ''),
    plan: !pro
      ? ''
      : !plan.onPro
        ? 'Free'
        : pro.next
          ? `Pro until ${dateOf(pro.next.endsAt)}`
          : plan.grace && pro.current
            ? `Pro ended. Free after ${dateOf(pro.current.graceEndsAt)}`
            : pro.source === 'staff' || !pro.current
              ? 'Pro, from the TipMe team'
              : plan.inStore?.paymentFailed
                ? 'Pro. Your last payment failed'
                : plan.inStore?.renews
                  ? `Pro. Renews on ${dateOf(plan.inStore.paidUntil)}`
                  : `Pro until ${dateOf(pro.current.endsAt)}`,
    device: `${LOOK_LABEL[look]} dashboard`,
    data: 'Download, or close your account',
  };
  const needs = (id: SettingsId) =>
    (id === 'security' && noWayBack) ||
    (id === 'plan' &&
      (plan.grace ||
        Boolean(plan.retrying) ||
        plan.inStore?.paymentFailed === true));

  return (
    <Screen title="Settings" testID="settings" reads={[{ reload: readAll }]}>
      <Moves />
      <Panel>
        <Me size={56} />
      </Panel>
      <Panel style={styles.list}>
        {SETTINGS.map(({ id, title }, i) => (
          <SetRow
            key={id}
            first={i === 0}
            title={title}
            now={now[id]}
            after={needs(id) && <NeedDot />}
            href={`${PATH}/${id}`}
          />
        ))}
      </Panel>
    </Screen>
  );
}

function Part({
  id,
  part,
  first,
}: {
  id: string;
  part: SettingsId;
  first: SettingsSheet | null;
}) {
  const [sheet, setSheet] = useState(first);
  const [round, setRound] = useState(0);
  const readProfile = useProfileRead();
  const reload = async () => {
    await readProfile();
    // Read afresh, but a thank-you being written stays as it is.
    if (part !== 'yours') setRound((n) => n + 1);
  };
  const shared = { sheet, open: setSheet };
  return (
    <Screen
      title={titleOf(part)}
      testID={`settings-${part}`}
      reads={[{ reload }]}
    >
      <Moves />
      {part === 'page' ? (
        <SettingsPage key={round} {...shared} />
      ) : part === 'yours' ? (
        <Thanks />
      ) : part === 'paid' ? (
        <SettingsBank key={round} linked={id === 'get-paid'} />
      ) : part === 'notifications' ? (
        <Alerts key={round} />
      ) : part === 'security' ? (
        <Security key={round} {...shared} />
      ) : part === 'plan' ? (
        <Plan key={round} />
      ) : part === 'device' ? (
        <SettingsDevice />
      ) : (
        <SettingsData key={round} />
      )}
    </Screen>
  );
}
const Thanks = () => <SettingsThanks thanks={useThanks()} />;
const Alerts = () => <SettingsAlerts alerts={useAlerts(say)} />;
const Plan = () => <SettingsPlan plan={usePlanLive()} />;
const Security = (props: {
  sheet: SettingsSheet | null;
  open: (sheet: SettingsSheet | null) => void;
}) => <SettingsSecurity {...props} recovery={useRecoveryEmail()} />;

/**
 * A login with a business and no page: what belongs to the login, on one screen, and the offer of a page.
 * Its email choices are TipMe's updates and, while referrals are on, the daily summary.
 */
function Pageless({
  sheet: first,
  own = false,
}: {
  sheet: SettingsSheet | null;
  own?: boolean;
}) {
  const [sheet, setSheet] = useState(first);
  const [starting, setStarting] = useState(own);
  const recovery = useRecoveryEmail();
  const alerts = useAlerts(say, accountOnlyEmailPrefKeys);
  // Someone who left their business, or works at one, isn't told they run it.
  const runs = (useShell().roles?.manages.length ?? 0) > 0;
  return (
    <Screen title="Settings" testID="settings">
      <Moves />
      <Notice
        title="Your own page"
        body={
          runs
            ? 'You run a business here. You can have a page of your own too, with your own link.'
            : 'You can have a page of your own, with your own link.'
        }
        action={{ label: 'Start my page', onPress: () => setStarting(true) }}
      />
      <SettingsSecurity sheet={sheet} open={setSheet} recovery={recovery} />
      <PhoneAlertChoicesPanel />
      {alerts.keys.length > 0 && (
        <EmailsPanel alerts={alerts}>
          Sign-in codes, security and changes to your account are always
          emailed.
        </EmailsPanel>
      )}
      <OwnPageSheet open={starting} onClose={() => setStarting(false)} />
    </Screen>
  );
}

/** The bank in one line; empty until it is known, so nothing wrong is said for a moment. */
function useBankLine() {
  const status = useCollectStatus();
  const own = usePanel<OwnPayoutDestinationState>('/v1/me/payout-destination', {
    resync: false,
  });
  const { collect, known, failed } = status;
  const reload = async () => {
    await Promise.all([status.reload(), own.reload()]);
  };
  if (failed || !known || (!collect && !own.data)) return { line: '', reload };
  const bank = collect
    ? collect.readdBank
      ? null
      : collect.bank
    : own.data?.destination;
  return {
    line: bank ? `${bank.bankName} ••${bank.last4}` : 'Not added yet',
    reload,
  };
}

/** Someone asked to move this account: said above every part, until it is stopped. */
function Moves() {
  const email = useEmailMove();
  const number = useNumberMove();
  const other = number.pending[0];
  return (
    <>
      {email.first && (
        <Notice
          title="Your account is being moved"
          body={`It moves to ${email.first.newEmailHint} on ${whenAt(email.first.effectiveAt)}. If this wasn’t you, stop it now.${email.failed ? ' That didn’t go through. Try again now.' : ''}`}
          action={{ label: 'Stop it', onPress: () => void email.cancel() }}
        />
      )}
      {other && (
        <Notice
          title="Your number is about to change"
          body={`Someone asked to move this account to a number ending ${other.newPhoneHint} on ${whenAt(other.effectiveAt)}. If this wasn’t you, stop it now.`}
          action={{ label: 'Stop it', onPress: () => void number.cancel() }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({ list: { paddingVertical: 8 } });
