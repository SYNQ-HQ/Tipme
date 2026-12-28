import { useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import type { PhoneAlertChoices } from '@tipme/contracts';
import { useAccount } from '@/components/account/account-context';
import { Acts, Soft } from '~/settings/parts';
import { Panel, Problem, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import {
  choose,
  FAILED,
  offerNoMore,
  REFUSED,
  turnOff,
  turnOn,
  useAlertsHere,
} from './alerts';

const CHOICES: readonly {
  key: keyof PhoneAlertChoices;
  label: string;
  small: string;
}[] = [
  { key: 'tips', label: 'Tips', small: 'When one arrives.' },
  {
    key: 'withdrawals',
    label: 'Withdrawals',
    small: 'When one lands, or doesn’t go through.',
  },
  {
    key: 'account',
    label: 'Problems with your account',
    small: 'When something stops your tips or withdrawals.',
  },
  {
    key: 'details',
    label: 'Show names and amounts',
    small:
      'On your lock screen, where anyone holding this phone can read them.',
  },
];

/** Settings: what this phone tells them. Nothing at all while TipMe sends none. */
export function PhoneAlertChoicesPanel() {
  const { account, accountOnly } = useAccount();
  const { mine, may, busy } = useAlertsHere();
  const [problem, setProblem] = useState<string | null>(null);
  if (!mine?.available || !may) return null;
  const { phone } = mine;
  const all = async (on: boolean) => {
    setProblem(null);
    if (!on) {
      // They know where it is now, so Home doesn't offer it again.
      if (account?.handle) offerNoMore(account.handle);
      if (!(await turnOff()))
        setProblem('We couldn’t turn them off. Please try again.');
      return;
    }
    const result = await turnOn();
    if (result !== 'on') setProblem(result === 'refused' ? REFUSED : FAILED);
  };
  return (
    <Panel title="On this phone" style={styles.list}>
      {may === 'no' ? (
        <>
          <Soft>
            Notifications from TipMe are off in your phone’s settings.
          </Soft>
          <Acts>
            <Button
              label="Open phone settings"
              full
              onPress={() => void Linking.openSettings()}
            />
          </Acts>
        </>
      ) : (
        <>
          <SwitchRow
            on="sheet"
            first
            label="Notifications on this phone"
            small="Even when TipMe is closed."
            value={phone !== null && may === 'yes'}
            busy={busy === 'all'}
            onChange={(on) => void all(on)}
          />
          {phone &&
            may === 'yes' &&
            CHOICES.filter(({ key }) => key !== 'tips' || !accountOnly).map(
              ({ key, label, small }) => (
                <SwitchRow
                  key={key}
                  on="sheet"
                  label={label}
                  small={small}
                  value={phone[key]}
                  busy={busy === key}
                  onChange={(on) => {
                    setProblem(null);
                    void choose(key, on).then((done) => {
                      if (!done)
                        setProblem('We couldn’t save that. Please try again.');
                    });
                  }}
                />
              ),
            )}
        </>
      )}
      <Problem>{problem}</Problem>
    </Panel>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 20, paddingBottom: 8 },
});
