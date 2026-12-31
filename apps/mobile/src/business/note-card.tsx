import { StyleSheet, View } from 'react-native';
import { tagLabel } from '@/lib/business/insights-api';
import { RADIUS, useBigWords, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { noteDay } from './days';
import type { PlaceNote } from './use-week';

/** What a customer wrote about someone at the business, on lilac. */
export function CustomerNote({
  note,
  lines,
  onReport,
}: {
  note: PlaceNote;
  /** Only the first few of a long one. */
  lines?: number;
  onReport?: () => void;
}) {
  const t = useTheme();
  const under = useBigWords();
  const tags = note.tags.map(tagLabel).join(', ');
  const main = note.body ?? tags;
  const who = `About ${note.shownName}${note.body && tags ? `. ${tags}` : ''}`;
  const day = noteDay(note.date);
  const after = note.reported ? 'Reported. TipMe is looking at it.' : '';
  return (
    <View
      testID="customer-note"
      accessible
      accessibilityLabel={[`${main}`, who, day, after]
        .filter(Boolean)
        .join('. ')}
      accessibilityActions={
        onReport ? [{ name: 'report', label: 'Report note' }] : undefined
      }
      onAccessibilityAction={onReport && (() => onReport())}
      style={[styles.note, { backgroundColor: t.lilac }]}
    >
      <Txt
        kind={note.body ? 'note' : 'body'}
        color={t.lilacInk}
        numberOfLines={lines}
        style={note.body ? styles.wrote : null}
      >
        {main}
      </Txt>
      <View style={[styles.foot, under ? styles.under : null]}>
        <Txt
          kind="small"
          color={t.lilacQuiet}
          style={under ? null : styles.who}
        >
          {who}
        </Txt>
        <Txt kind="small" color={t.lilacQuiet}>
          {day}
        </Txt>
      </View>
      {after ? (
        <Txt kind="small" color={t.lilacQuiet}>
          {after}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  note: {
    padding: 16,
    gap: 8,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  wrote: { fontSize: 19, lineHeight: 25, letterSpacing: -0.38 },
  foot: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  under: { flexDirection: 'column', gap: 2 },
  who: { flex: 1 },
});
