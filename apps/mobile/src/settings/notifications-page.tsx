import { Linking } from 'react-native';
import { useMomentsOn } from '@/components/dashboard-poster/device-prefs';
import { useAlerts } from '@/components/dashboard-redesign/settings-alerts';
import {
  accountOnlyEmailPrefKeys,
  emailPrefKeys,
  type EmailPrefKey,
} from '@/lib/notification-prefs';
import { LOCK_SCREEN } from '~/alerts/lock-screen';
import { useChoices } from '~/alerts/use-choices';
import { ListRow, ListSwitch, Section } from '~/ui/list';
import { RowBones } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { Moves } from './moves';

const EMAILS: Record<EmailPrefKey, string> = {
  tipEmails: 'Each tip',
  weeklyReports: 'Weekly report',
  milestones: 'Milestones and rewards',
  referralSummaryEmails: 'Referrals, once a day',
  guideEmails: 'Getting started',
  updateEmails: 'Greetings and updates',
  newsEmails: 'News from TipMe',
};

/** What this phone tells them, what it does when a tip comes, and the emails (the board, batch 22). */
export function NotificationsPage({ hasPage }: { hasPage: boolean }) {
  const alerts = useAlerts(
    say,
    hasPage ? emailPrefKeys : accountOnlyEmailPrefKeys,
  );
  const { prefs, keys, problem, failed, reload, change } = alerts;
  return (
    <Screen
      title="Notifications"
      small
      testID="notifications"
      reads={[{ reload }]}
    >
      <Moves />
      <OnThisPhone />
      {hasPage && (
        <WhenATipComes
          hidden={prefs?.hideTipDetailsInPopups ?? null}
          onHidden={(on) => void change('hideTipDetailsInPopups', on)}
        />
      )}
      <Section
        name="Emails"
        foot={
          problem ||
          (hasPage
            ? 'Codes, security, bank changes and withdrawals are always sent.'
            : 'Codes and security are always sent.')
        }
        bad={problem !== ''}
      >
        {prefs ? (
          keys.map((key) => (
            <ListSwitch
              key={key}
              label={EMAILS[key]}
              value={prefs[key]}
              onChange={(on) => void change(key, on)}
            />
          ))
        ) : failed ? (
          [
            <ListRow
              key="failed"
              title="Your choices didn’t load"
              ink="quiet"
            />,
            <ListRow
              key="again"
              title="Try again"
              ink="link"
              onPress={() => void reload()}
            />,
          ]
        ) : (
          <RowBones rows={keys.length || 1} label="Loading your choices" />
        )}
      </Section>
      {hasPage && prefs && (
        <Section
          name="On the website"
          foot="When a tip arrives while TipMe is open in a browser."
        >
          <ListSwitch
            label="Play a sound"
            value={prefs.tipSound}
            onChange={(on) => void change('tipSound', on)}
          />
        </Section>
      )}
    </Screen>
  );
}

/** Nothing at all while TipMe sends none. */
function OnThisPhone() {
  const choices = useChoices();
  if (!choices) return null;
  const { blocked, on, all, allBusy, problem, kinds, details } = choices;
  if (blocked)
    return (
      <Section foot="Notifications from TipMe are off in your phone’s settings.">
        <ListRow
          title="Open phone settings"
          ink="link"
          onPress={() => void Linking.openSettings()}
        />
      </Section>
    );
  return (
    <Section
      foot={
        problem ??
        (on
          ? details
            ? `Anyone holding this phone can read names and amounts on the ${LOCK_SCREEN}.`
            : `Names and amounts stay off the ${LOCK_SCREEN}.`
          : undefined)
      }
      bad={problem !== null}
    >
      {[
        <ListSwitch
          key="all"
          label="Notifications on this phone"
          value={on}
          busy={allBusy}
          onChange={(next) => void all(next)}
        />,
        ...kinds.map(({ key, label, value, busy, onChange }) => (
          <ListSwitch
            key={key}
            label={label}
            value={value}
            busy={busy}
            onChange={onChange}
          />
        )),
      ]}
    </Section>
  );
}

/**
 * The first is kept on this phone, the second with the account, so the website follows it too. The app makes no
 * sound of its own: its notifications have the phone's.
 */
function WhenATipComes({
  hidden,
  onHidden,
}: {
  /** Null until it is read. */
  hidden: boolean | null;
  onHidden: (on: boolean) => void;
}) {
  const [moments, setMoments] = useMomentsOn();
  return (
    <Section
      name="When a tip arrives"
      foot={
        hidden === null ? undefined : 'Hiding them works on the website too.'
      }
    >
      <ListSwitch
        label="Show it on Home and vibrate"
        value={moments}
        onChange={setMoments}
      />
      {hidden !== null && (
        <ListSwitch
          label="Hide the name, note and amount"
          value={hidden}
          onChange={onHidden}
        />
      )}
    </Section>
  );
}
