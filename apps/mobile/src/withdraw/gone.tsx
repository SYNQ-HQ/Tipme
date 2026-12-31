import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import { arrivesLine } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Screen } from '~/ui/screen';
import type { Out } from './model';
import { Ended } from './page';

/** On its way: how much arrives, where, and what it took. */
export function Gone({ out }: { out: Out }) {
  return (
    <Screen testID="withdrawal">
      <Ended
        icon="check"
        tone="good"
        title={
          <>
            <Money minor={out.receiveMinor} /> is on its way
          </>
        }
        body={
          out.parts > 1
            ? WITHDRAW_SPLIT_COPY.mayArrive(out.parts)
            : `${arrivesLine(false)}.`
        }
      />
      <Section>
        {[
          <ValueRow key="to" label="To">
            {bankLabel(out.bank)}
          </ValueRow>,
          <ValueRow key="from" label="From the balance">
            <Money minor={out.takenMinor} />
          </ValueRow>,
          out.takenMinor > out.receiveMinor && (
            <ValueRow key="fee" label="Transfer fee">
              <Money minor={out.takenMinor - out.receiveMinor} />
            </ValueRow>
          ),
        ].filter(Boolean)}
      </Section>
    </Screen>
  );
}
