import { StyleSheet, View } from 'react-native';
import type { MyTipDetail } from '@tipme/contracts';
import { noteWhen } from '@/lib/poster-home';
import { Acts } from '~/ui/acts';
import type { BarMenu, MenuItem } from '~/ui/menu';
import { Money, Sentence } from '~/ui/money';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { SENT } from './sent';

/** Its name in the bar. */
export const TIP = 'Tip';
/** What it keeps and where it came from are one list. */
export const ONE_LIST = true;
/** What can be done with its note stands under the note. */
export const tipMenu = (_: [MenuItem[], MenuItem[]] | null): BarMenu | null =>
  null;

/** How much, from whom and when; then what was written, and what can be done with that. */
export function TipHead({
  tip,
  acts,
}: {
  tip: MyTipDetail;
  acts: [MenuItem[], MenuItem[]] | null;
}) {
  const t = useTheme();
  const who = (
    <Txt weight={700} color={t.ink}>
      {tip.supporterLabel ?? 'Anonymous'}
    </Txt>
  );
  const came = tip.state === 'paid' || tip.state === 'confirming';
  const when = noteWhen(tip.at, new Date()).replace(
    /^(Today|Yesterday|Just)/,
    (word) => word.toLowerCase(),
  );
  return (
    <>
      <View style={styles.sum}>
        <Txt
          kind="big"
          color={t.ink}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.5}
          accessibilityRole="header"
        >
          <Money minor={tip.grossMinor} />
        </Txt>
        <Txt color={t.cardQuiet}>
          {came ? (
            <>from {who}</>
          ) : (
            <>
              {who} {SENT[tip.state]}
            </>
          )}
          , {when}
        </Txt>
      </View>
      {!tip.messageHidden && tip.message && (
        <View style={[styles.note, { backgroundColor: t.lilac }]}>
          <Txt kind="note" color={t.lilacInk}>
            <Sentence text={tip.message} />
          </Txt>
        </View>
      )}
      {acts && (
        <Acts
          items={acts.flat().map(({ label, icon, onPress }) => ({
            // Under the note, "note" needn't be said; it is, to someone who can't see where it stands.
            words: label.replace(/ note$/, ''),
            label,
            icon: icon!,
            onPress,
          }))}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  sum: { marginBottom: 14 },
  note: { padding: 16, borderRadius: RADIUS.card, marginBottom: 14 },
});
