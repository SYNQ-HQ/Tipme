import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useWhatsNewList } from '@/app/dashboard/whats-new/use-whats-new-list';
import { newsDay } from '@/lib/redesign-extras';
import { groupByDay } from '@/lib/whats-new';
import { Heart } from '~/ui/heart';
import { Bones, Card, Empty } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** What's new: TipMe's updates by day. Opening it marks them seen, on every device. */
export function WhatsNew() {
  const t = useTheme();
  const { list, reload } = useWhatsNewList();
  const [now] = useState(() => new Date());
  return (
    <Screen
      title="What’s new"
      reads={[{ reload: () => Promise.resolve(reload()) }]}
    >
      {list === null ? (
        <Card>
          <Bones label="Loading updates" heights={[20, 44, 20, 44]} />
        </Card>
      ) : list === 'error' ? (
        <Empty
          title="Updates didn’t load."
          body="Check your connection and try again."
          action={{ label: 'Try again', onPress: reload }}
        />
      ) : list.entries.length === 0 ? (
        <Card style={styles.none}>
          <Heart mood="glad" size={132} />
          <Txt kind="lead" color={t.cardInk} center>
            Nothing new yet
          </Txt>
          <Txt color={t.cardQuiet} center>
            Updates to TipMe show here.
          </Txt>
        </Card>
      ) : (
        <Card>
          {groupByDay(list.entries).map((day, i) => (
            <View
              key={day.liveOn}
              style={[
                styles.day,
                i === 0
                  ? styles.first
                  : { borderTopWidth: 1, borderTopColor: t.cardLine },
              ]}
            >
              <Txt
                kind="small"
                weight={600}
                color={t.cardQuiet}
                accessibilityRole="header"
              >
                {newsDay(day.liveOn, now)}
              </Txt>
              {day.entries.map((entry) => (
                <View key={entry.number} accessible style={styles.line}>
                  <Txt weight={600} color={t.cardInk} style={styles.words}>
                    {entry.line}
                  </Txt>
                  {entry.pro && (
                    <View style={styles.pro}>
                      <Txt kind="label" weight={700} color="#dccbff">
                        Pro
                      </Txt>
                    </View>
                  )}
                </View>
              ))}
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  none: { alignItems: 'center', gap: 6, paddingVertical: 28 },
  day: { gap: 8, paddingVertical: 16 },
  first: { paddingTop: 2 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  words: { flex: 1, minWidth: 0 },
  pro: {
    marginTop: 2,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    backgroundColor: '#3a2a63',
  },
});
