import { Section } from '~/ui/list';
import { PickRow } from '~/ui/pick-row';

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
  return (
    <Section>
      <PickRow
        title="From"
        testID="from"
        mode="date"
        value={shown(from)}
        most={shown(to)}
        onPick={(at) => onChange({ from: dayOf(at), to })}
      />
      <PickRow
        title="To"
        testID="to"
        mode="date"
        value={shown(to)}
        least={shown(from)}
        most={shown(today)}
        onPick={(at) => onChange({ from, to: dayOf(at) })}
      />
    </Section>
  );
}
