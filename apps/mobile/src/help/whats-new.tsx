import { useState } from 'react';
import { useWhatsNewList } from '@/app/dashboard/whats-new/use-whats-new-list';
import { newsDay } from '@/lib/redesign-extras';
import { groupByDay } from '@/lib/whats-new';
import { ListRow, Section } from '~/ui/list';
import { Alone, LoadFailed, RowBones } from '~/ui/parts';
import { Screen } from '~/ui/screen';

/** TipMe's updates, a list for each day. Opening it marks them seen, on every device. */
export function WhatsNew() {
  const { list, reload } = useWhatsNewList();
  const [now] = useState(() => new Date());
  const again = () => Promise.resolve(reload());
  return (
    <Screen title="What’s new" small reads={[{ reload: again }]}>
      {list === null ? (
        <Section>
          <RowBones rows={3} label="Loading updates" />
        </Section>
      ) : list === 'error' ? (
        <LoadFailed
          title="Updates didn’t load"
          body="Check your connection and try again."
          onRetry={again}
        />
      ) : list.entries.length === 0 ? (
        <Alone
          icon="news"
          title="Nothing new yet"
          body="Updates to TipMe show here."
        />
      ) : (
        groupByDay(list.entries).map((day) => (
          <Section key={day.liveOn} name={newsDay(day.liveOn, now)}>
            {day.entries.map((entry) => (
              <ListRow
                key={entry.number}
                title={entry.line}
                value={entry.pro ? 'Pro' : undefined}
              />
            ))}
          </Section>
        ))
      )}
    </Screen>
  );
}
