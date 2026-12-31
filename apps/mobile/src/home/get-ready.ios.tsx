import type { SetupRow } from '@/lib/redesign-home';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { useTheme } from '~/ui/theme';

/** What is left to do before a page earns: the done ones ticked at the end of their rows. */
export function GetReady({
  heading,
  rows,
}: {
  heading: string;
  rows: readonly SetupRow[];
}) {
  const t = useTheme();
  return (
    <Section heading={heading} testID="home-setup">
      {rows.map((row) => (
        <ListRow
          key={row.id}
          title={row.title}
          small={row.id === 'payments' && !row.done ? row.small : undefined}
          href={row.done ? undefined : row.href}
          label={row.done ? `${row.title}. Done` : undefined}
          end={
            row.done ? <Icon name="done" color={t.good} size={22} /> : undefined
          }
        />
      ))}
    </Section>
  );
}
