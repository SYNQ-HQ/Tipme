import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import type { useAlerts } from '@/components/dashboard-redesign/settings-alerts';
import { useMomentsOn } from '@/components/dashboard-poster/device-prefs';
import type { EmailPrefKey } from '@/lib/notification-prefs';
import { PhoneAlertChoicesPanel } from '~/alerts/choices';
import { Bones, Columns, Panel, Problem, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Acts, Soft } from './parts';

type Alerts = ReturnType<typeof useAlerts>;

// The website's own (settings-alerts.tsx keeps them to itself).
const EMAILS: Record<EmailPrefKey, string> = {
  tipEmails: 'Each tip',
  weeklyReports: 'My weekly report',
  milestones: 'Milestones and rewards',
  referralSummaryEmails: 'Daily referral summary',
  guideEmails: 'Guides for getting started',
  updateEmails: 'Greetings, tips and updates',
  newsEmails: 'News from TipMe',
};

/** The emails that can be switched off, under a line on those that can't. */
export function EmailsPanel({
  alerts: { prefs, keys, problem, failed, reload, change },
  children,
}: {
  alerts: Alerts;
  children: ReactNode;
}) {
  return (
    <Panel title="Emails" style={styles.list}>
      <Soft>{children}</Soft>
      {prefs ? (
        keys.map((key, i) => (
          <SwitchRow
            key={key}
            on="sheet"
            first={i === 0}
            label={EMAILS[key]}
            value={prefs[key]}
            onChange={(on) => void change(key, on)}
          />
        ))
      ) : failed ? (
        <>
          <Soft>We couldn’t load your choices.</Soft>
          <Acts>
            <Button label="Try again" full onPress={() => void reload()} />
          </Acts>
        </>
      ) : (
        <Bones on="sheet" heights={[52]} label="Loading your choices" />
      )}
      <Problem>{problem}</Problem>
    </Panel>
  );
}

export function SettingsAlerts({ alerts }: { alerts: Alerts }) {
  const { prefs, change } = alerts;
  const [moments, setMoments] = useMomentsOn();
  if (!prefs && !alerts.failed)
    return (
      <Panel title="Emails">
        <Bones
          on="sheet"
          heights={[52, 52, 52]}
          label="Loading your notifications"
        />
      </Panel>
    );
  return (
    <Columns>
      <PhoneAlertChoicesPanel />
      <EmailsPanel alerts={alerts}>
        Sign-in codes, security, bank changes and withdrawals are always
        emailed.
      </EmailsPanel>
      <Panel title="When a tip arrives" style={styles.list}>
        {prefs && (
          <>
            <SwitchRow
              on="sheet"
              first
              label="Play a sound"
              // The app itself plays none: the choice is the account's, and the website's to follow.
              small="On the website: once, softly, when TipMe is open in a tab you’re not looking at."
              value={prefs.tipSound}
              onChange={(on) => void change('tipSound', on)}
            />
            <SwitchRow
              on="sheet"
              label="Hide the name, note and amount"
              small="For shared screens and shop counters. Tips still shows everything."
              value={prefs.hideTipDetailsInPopups}
              onChange={(on) => void change('hideTipDetailsInPopups', on)}
            />
          </>
        )}
        <SwitchRow
          on="sheet"
          first={!prefs}
          label="Show the full-screen moment"
          small="On this device only."
          value={moments}
          onChange={setMoments}
        />
      </Panel>
    </Columns>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 20, paddingBottom: 8 },
});
