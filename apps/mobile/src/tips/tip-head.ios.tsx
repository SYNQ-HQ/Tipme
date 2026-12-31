import { StyleSheet } from 'react-native';
import type { MyTipDetail } from '@tipme/contracts';
import type { BarMenu, MenuItem } from '~/ui/menu';
import { Money } from '~/ui/money';
import { useTheme } from '~/ui/theme';
import { FONT, Txt } from '~/ui/type';
import { SENT } from './sent';

/** Its name in the bar. */
export const TIP = 'One tip';
/** What it keeps and where it came from are two lists. */
export const ONE_LIST = false;
export const tipMenu = (
  acts: [MenuItem[], MenuItem[]] | null,
): BarMenu | null => acts && { label: 'More', icon: 'more', groups: acts };

/** What was written, then who sent it and how much. */
export function TipHead({
  tip,
}: {
  tip: MyTipDetail;
  acts: [MenuItem[], MenuItem[]] | null;
}) {
  const t = useTheme();
  return (
    <>
      {!tip.messageHidden && tip.message && (
        <Txt kind="note" color={t.ink} style={styles.note}>
          {tip.message}
        </Txt>
      )}
      <Txt color={t.cardQuiet} style={styles.who}>
        <Txt weight={600} color={t.ink}>
          {tip.supporterLabel ?? 'Anonymous'}
        </Txt>{' '}
        {SENT[tip.state]} <Money minor={tip.grossMinor} />
      </Txt>
    </>
  );
}

const styles = StyleSheet.create({
  note: {
    fontFamily: FONT[600],
    letterSpacing: -0.78,
    marginHorizontal: 4,
    marginBottom: 4,
  },
  who: { marginHorizontal: 4, marginBottom: 10 },
});
