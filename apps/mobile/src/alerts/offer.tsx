import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRecipient } from '@/components/account/recipient-context';
import { Soft } from '~/settings/parts';
import { Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { say } from '~/ui/toast';
import {
  FAILED,
  offeredBefore,
  offerNoMore,
  REFUSED,
  turnOn,
  useAlertsHere,
} from './alerts';

/** On Home once tips have come: offered once, and the phone itself is asked only if they press Turn on. */
export function OfferAlerts() {
  const { handle } = useRecipient().profile;
  const { mine, may, busy } = useAlertsHere();
  const [gone, setGone] = useState(() => offeredBefore(handle));
  if (gone || !mine?.available || mine.phone || !may || may === 'no')
    return null;
  return (
    <Panel title="Know when a tip arrives" testID="offer-alerts">
      <Soft>
        Even when TipMe is closed. Names and amounts stay off your lock screen.
      </Soft>
      <View style={styles.acts}>
        <Button
          label="Turn on"
          busy={busy === 'all'}
          onPress={() =>
            void turnOn().then((result) =>
              say(
                result === 'on'
                  ? 'Notifications are on. Settings has the choices.'
                  : result === 'refused'
                    ? REFUSED
                    : FAILED,
              ),
            )
          }
        />
        <Button
          label="Not now"
          kind="quiet"
          onPress={() => {
            offerNoMore(handle);
            setGone(true);
          }}
        />
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  // Side by side, and one under the other when large text needs the room.
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
});
