import { StyleSheet, View } from 'react-native';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import { arrivesLine } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { Out } from './model';
import { Mark } from './page';

/** On its way: how much arrives, where, and what it took. */
export function Gone({ out }: { out: Out }) {
  const t = useTheme();
  return (
    <Screen testID="withdrawal">
      <View style={styles.top} accessibilityLiveRegion="polite">
        <Mark icon="check" tone="good" />
        <Txt kind="lead" color={t.ink} center accessibilityRole="header">
          <Money minor={out.receiveMinor} /> is on its way
        </Txt>
        <Txt color={t.cardQuiet} center style={styles.body}>
          {out.parts > 1
            ? WITHDRAW_SPLIT_COPY.mayArrive(out.parts)
            : `${arrivesLine(false)}.`}
        </Txt>
      </View>
      <Section>
        {[
          <ValueRow key="to" label="To">
            {bankLabel(out.bank)}
          </ValueRow>,
          <ValueRow key="from" label="From the balance">
            <Money minor={out.takenMinor} />
          </ValueRow>,
          out.takenMinor > out.receiveMinor && (
            <ValueRow key="fee" label="Transfer fee">
              <Money minor={out.takenMinor - out.receiveMinor} />
            </ValueRow>
          ),
        ].filter(Boolean)}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 4, marginTop: 24, marginBottom: 20 },
  body: { maxWidth: 320 },
});
