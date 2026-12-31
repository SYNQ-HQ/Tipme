import { Redirect, useIsFocused, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRecipient } from '@/components/account/recipient-context';
import { parseSeen, SEEN_KEY } from '@/lib/tip-arrival';
import { ownDevice } from '~/pad/room';
import { useNewest } from '~/shell/arrivals';
import { Flow } from '~/shell/flow';
import { useSheetLeave } from '~/shell/sheet-leave';
import { Button } from '~/ui/press';
import { OnSheet } from '~/ui/theme';
import { sheetIsOpen } from '~/ui/toast';
import { One } from '~/withdraw/page';
import { faceWay } from './face-way';
import { mayOffer, offered, useLock } from './lock';
import { useLockPages } from './lock-pages';

/** Home is read first. */
const AFTER_MS = 1500;

/** On Home, once there has been a tip to look after: whether to lock TipMe, asked once on this phone. */
export function LockOffer() {
  const router = useRouter();
  const { handle } = useRecipient().profile;
  // From before this visit: the tip that just came has Home to itself.
  const [tipped] = useState(
    () =>
      (parseSeen(localStorage.getItem(SEEN_KEY), handle)?.ids.length ?? 0) > 0,
  );
  const front = useIsFocused();
  const { is } = useLock();
  const newest = useNewest();
  const quiet = front && !newest && is === 'open';
  useEffect(() => {
    if (!quiet || !mayOffer(tipped)) return;
    const timer = setTimeout(() => {
      if (sheetIsOpen()) return;
      offered();
      router.push('/dashboard/lock' as never);
    }, AFTER_MS);
    return () => clearTimeout(timer);
  }, [quiet, tipped, router]);
  return null;
}

/** The question, and the PIN after it (the board, batch 48). */
export function LockAsked() {
  // As it was opened: the lock they set here goes on while they are still on it.
  const [on] = useState(useLock().on);
  // A link can lead here. Whoever has a PIN changes it where the old one is asked for.
  if (on) return <Redirect href="/dashboard/settings/security" />;
  return (
    <OnSheet value>
      <Asked />
    </OnSheet>
  );
}
function Asked() {
  const way = faceWay();
  const locks = useLockPages();
  const leave = useSheetLeave(locks.busy, '/dashboard');
  return (
    <Flow
      pages={[
        {
          key: 'lock-ask',
          small: true,
          body: (
            <One
              icon="lock"
              title={`Lock TipMe on this ${ownDevice()}?`}
              body={
                way
                  ? `Choose a PIN. You can add ${way.name} too.`
                  : 'Choose a PIN.'
              }
              offline={false}
              foot={
                <View style={styles.foot}>
                  <Button
                    full
                    kind="purple"
                    label="Choose a PIN"
                    onPress={() => locks.start('set', leave)}
                  />
                  <Button full kind="plain" label="Not now" onPress={leave} />
                </View>
              }
            />
          ),
        },
        ...locks.pages,
      ]}
      onBack={locks.back}
    />
  );
}

const styles = StyleSheet.create({ foot: { gap: 8 } });
