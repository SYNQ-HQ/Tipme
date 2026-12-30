import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useGivingGiftReceipt } from '@/app/dashboard/giving/gifts/[giftId]/receipt/use-giving-gift-receipt';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { Alone, Bone, LoadFailed } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { inGiving, type InGiving } from './place';
import { Paper, print } from './receipt';

/** A gift's receipt, to print or keep: the server's own, with no way to reach whoever gave. */
export const GiftReceipt = inGiving('Receipt', Drawn, { part: 'gifts' });

function Drawn({ organisation }: InGiving) {
  const { giftId } = useLocalSearchParams<{ giftId: string }>();
  const { receipt, error, failedStatus, reload } = useGivingGiftReceipt(
    organisation,
    giftId,
  );
  const hidden = useAmountsHidden();
  const [shown, setShown] = useState(false);
  const covered = hidden && !shown;
  const lost = !receipt && (failedStatus === 404 || failedStatus === 400);
  return (
    <Screen
      title="Receipt"
      small
      testID="gift-receipt"
      middle={lost || (Boolean(receipt) && covered)}
      act={
        receipt && !covered
          ? {
              label: 'Print or save',
              icon: 'print',
              onPress: () => void print(receipt),
            }
          : null
      }
    >
      {receipt ? (
        covered ? (
          <Alone
            icon="eyeOff"
            title="A receipt shows its amount"
            body="Your amounts are hidden on this phone."
          >
            <View style={styles.wide}>
              <Button label="Show the receipt" onPress={() => setShown(true)} />
            </View>
          </Alone>
        ) : (
          <Paper receipt={receipt} />
        )
      ) : lost ? (
        <Alone
          icon="search"
          title="We couldn’t find that gift"
          body="The link may be old, or it belongs to another organisation."
        />
      ) : error ? (
        <LoadFailed onRetry={reload} />
      ) : (
        <Bone height={420} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ wide: { alignItems: 'center' } });
