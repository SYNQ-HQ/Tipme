import { StyleSheet, View } from 'react-native';
import type { SetupRow } from '@/lib/redesign-home';
import { Icon } from '~/ui/icon';
import { Group, ListRow } from '~/ui/list';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** What is left to do before a page earns, and how far they are: said, and as a line that fills. */
export function GetReady({
  heading,
  rows,
}: {
  heading: string;
  rows: readonly SetupRow[];
}) {
  const t = useTheme();
  const done = rows.filter((row) => row.done).length;
  return (
    <View testID="home-setup" style={styles.all}>
      <Txt kind="card" color={t.cardQuiet} accessibilityRole="header">
        {`${heading}, ${done} of ${rows.length} done`}
      </Txt>
      <View style={[styles.line, { backgroundColor: t.fill }]}>
        <View
          testID="setup-line"
          style={[
            styles.line,
            {
              width: `${Math.round((done / rows.length) * 100)}%`,
              backgroundColor: t.link,
            },
          ]}
        />
      </View>
      <Group>
        {rows.map((row) => (
          <ListRow
            key={row.id}
            before={
              row.done ? (
                <Icon name="done" color={t.good} size={24} />
              ) : (
                <View style={[styles.round, { borderColor: t.cardQuiet }]} />
              )
            }
            title={row.title}
            small={row.id === 'payments' && !row.done ? row.small : undefined}
            href={row.done ? undefined : row.href}
            label={row.done ? `${row.title}. Done` : undefined}
          />
        ))}
      </Group>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { marginBottom: 24, gap: 8 },
  line: { height: 4, borderRadius: RADIUS.full },
  round: { width: 20, height: 20, margin: 2, borderRadius: 10, borderWidth: 2 },
});
