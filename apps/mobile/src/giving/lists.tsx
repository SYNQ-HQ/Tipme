import { Section } from '~/ui/list';
import { LoadFailed, RowBones } from '~/ui/parts';
import { Screen } from '~/ui/screen';

/** A page of one of the organisation's lists, until that list is read. */
export function ListWait({
  title,
  list,
  rows = 4,
}: {
  title: string;
  /** Its rows are null when they couldn't be read. */
  list: { rows: unknown[] | null | undefined; retry: () => void } | null;
  rows?: number;
}) {
  return (
    <Screen title={title} small>
      {list?.rows === null ? (
        <LoadFailed onRetry={async () => list.retry()} />
      ) : (
        <Section>
          <RowBones rows={rows} label="Loading" />
        </Section>
      )}
    </Screen>
  );
}

/** Beside a list TipMe has paused. */
export const pausedLine = (name: string) =>
  `You can’t change this while TipMe has paused ${name}.`;
