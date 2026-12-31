import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { CampaignResults } from '@tipme/contracts';
import { cells } from '@/lib/redesign-campaigns';
import { Money } from '~/ui/money';
import { Notice } from '~/ui/parts';
import { useBigWords, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

export const LIST = '/dashboard/campaigns';

/** The last answer stays on screen when a newer one couldn't be read. */
export const Stale = ({ onRetry }: { onRetry: () => Promise<unknown> }) => (
  <Notice
    quiet
    body="We couldn’t refresh this. Showing what we last had."
    action={{ label: 'Try again', onPress: () => void onRetry() }}
  />
);

/** A place's three figures. One the server doesn't send is said in words, never shown as 0. */
export function Figures({
  of,
  large = false,
}: {
  of: CampaignResults;
  large?: boolean;
}) {
  const t = useTheme();
  const under = useBigWords();
  const shown = cells(of);
  const figure = (label: string, value: ReactNode, none: string) => (
    <View accessible style={under ? undefined : styles.one}>
      <Txt kind="tiny" color={t.cardQuiet}>
        {label}
      </Txt>
      {value === null ? (
        <Txt kind="small" color={t.cardQuiet}>
          {none}
        </Txt>
      ) : (
        <Txt kind={large ? 'lead' : 'strong'} color={t.cardInk}>
          {value}
        </Txt>
      )}
    </View>
  );
  return (
    <View style={under ? styles.stack : styles.row}>
      {figure('Visits', shown.visits, 'Not counted yet')}
      {figure('Tips', shown.tips, 'Fewer than 3')}
      {figure(
        'You kept',
        shown.keptMinor === null ? null : <Money minor={shown.keptMinor} />,
        'Not shown',
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  stack: { gap: 8 },
  one: { flex: 1, minWidth: 0 },
});
