import { StyleSheet, View } from 'react-native';
import { Soft } from '~/settings/parts';
import { Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useOffer } from './use-offer';

export function OfferAlerts() {
  const offer = useOffer();
  if (!offer.show) return null;
  return (
    <Panel title="Know when a tip arrives" testID="offer-alerts">
      <Soft>
        Even when TipMe is closed. Names and amounts stay off your lock screen.
      </Soft>
      <View style={styles.acts}>
        <Button label="Turn on" busy={offer.busy} onPress={offer.accept} />
        <Button label="Not now" kind="quiet" onPress={offer.notNow} />
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  // Side by side, and one under the other when large text needs the room.
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
});
