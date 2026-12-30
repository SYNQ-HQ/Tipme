import DateTimePicker from '@expo/ui/community/datetime-picker';
import { ListRow, Section } from '~/ui/list';
import { BRAND, useTheme } from '~/ui/theme';

const two = (n: number) => String(n).padStart(2, '0');
/** The day a picker shows, wherever the phone is: its own noon. */
const shown = (day: string) => new Date(`${day}T12:00:00`);
const dayOf = (at: Date) =>
  `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;

/** From one day to another, each with the phone's own picker. What is picked is in force at once. */
export function DateRows({
  from,
  to,
  today,
  onChange,
}: {
  from: string;
  to: string;
  /** The last day there is. */
  today: string;
  onChange: (dates: { from: string; to: string }) => void;
}) {
  const t = useTheme();
  const look = {
    display: 'compact',
    accentColor: t.dark ? t.link : BRAND.purple,
  } as const;
  return (
    <Section>
      <ListRow
        title="From"
        end={
          <DateTimePicker
            {...look}
            testID="from"
            mode="date"
            value={shown(from)}
            maximumDate={shown(to)}
            onValueChange={(_, at) => onChange({ from: dayOf(at), to })}
          />
        }
      />
      <ListRow
        title="To"
        end={
          <DateTimePicker
            {...look}
            testID="to"
            mode="date"
            value={shown(to)}
            minimumDate={shown(from)}
            maximumDate={shown(today)}
            onValueChange={(_, at) => onChange({ from, to: dayOf(at) })}
          />
        }
      />
    </Section>
  );
}
