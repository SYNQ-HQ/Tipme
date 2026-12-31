import { useBusinessOuts } from '@/lib/business/use-business-outs';
import { ListRow, Section } from '~/ui/list';
import { LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { OutRow } from '~/withdraw/all';
import { useReturn } from '~/withdraw/parts';
import { inBusiness, type InBusiness } from './place';

/** What the business has withdrawn, for its owners: when, and how each one went. */
export const Outs = inBusiness('Withdrawals', (here) =>
  here.owner ? (
    <Listed {...here} />
  ) : (
    <Screen title="Withdrawals" small>
      <Section>
        <ListRow title="Only owners see these" ink="quiet" />
      </Section>
    </Screen>
  ),
);

function Listed({ business }: InBusiness) {
  const { rows, failed, reload, more } = useBusinessOuts(business.id);
  useReturn(() => void reload());
  return (
    <Screen
      title="Withdrawals"
      small
      testID="business-withdrawals"
      reads={rows ? [{ reload }] : undefined}
    >
      {!rows && failed && <LoadFailed onRetry={reload} />}
      {rows && failed && (
        <Notice quiet icon="info" body="This list didn’t refresh." />
      )}
      {!(failed && !rows) && (
        <Section>
          {!rows ? (
            <RowBones rows={4} label="Loading withdrawals" />
          ) : rows.length > 0 ? (
            rows.map((row) => (
              <OutRow
                key={row.payoutId}
                row={row}
                href={`/dashboard/business/withdrawals/${row.payoutId}`}
              />
            ))
          ) : (
            <ListRow title="Withdrawals show here" ink="quiet" />
          )}
        </Section>
      )}
      {more && <Button full kind="quiet" label="Show more" onPress={more} />}
    </Screen>
  );
}
