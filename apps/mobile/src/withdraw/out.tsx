import type { ReactNode } from 'react';
import type { WithdrawalRow } from '@tipme/contracts';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import {
  BACK,
  backMinor,
  outKind,
  outWords,
  type OutKind,
  type Whose,
} from '@/lib/redesign-withdraw';
import { firstWithdrawalRowNote, partsView } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import type { IconName } from '~/ui/icon';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import type { JustSent } from './history';
import { Ended } from './page';

const MARK: Record<OutKind, readonly [IconName, 'good' | 'bad' | 'wait']> = {
  leaving: ['check', 'good'],
  way: ['check', 'good'],
  paid: ['check', 'good'],
  review: ['clock', 'wait'],
  partly: ['clock', 'wait'],
  failed: ['x', 'bad'],
  reversed: ['undo', 'wait'],
};

/** One withdrawal: how it went, in a word and in figures. It follows the list live. */
export function Out({
  model,
  row,
  sent,
  holder,
  onBank,
}: {
  model: WithdrawModel;
  row: WithdrawalRow;
  sent: JustSent | null;
  /** The name on the bank account there is now. */
  holder: string | null;
  onBank: () => void;
}) {
  const { rows, next } = model.history;
  const mine = sent?.row.payoutId === row.payoutId ? sent : null;
  // A failed one may have gone to an earlier account, whose name isn't known here.
  const bank = model.derived?.ready?.destination;
  const same =
    bank?.last4 === row.bank?.last4 && bank?.bankName === row.bank?.bankName;
  return (
    <WithdrawalPage
      row={row}
      first={firstWithdrawalRowNote(row, rows, next) !== null}
      split={partsView(row.parts)}
      mine={mine}
      notice={model.copy.withdrawNotice}
      holder={same ? holder : null}
      failedFoot={
        <Button
          full
          kind="purple"
          label="Check bank details"
          onPress={onBank}
        />
      }
    />
  );
}

/** Drawn the same for a person's own and for a business's. */
export function WithdrawalPage({
  title: heading,
  row,
  whose = 'you',
  first,
  split,
  mine = null,
  notice,
  holder = null,
  failedFoot,
}: {
  /** Where it is a page of its own. */
  title?: string;
  row: WithdrawalRow;
  whose?: Whose;
  /** Their first, which can take longer. */
  first: boolean;
  split: ReturnType<typeof partsView>;
  /** It has just been asked for here: what it took is known. */
  mine?: JustSent | null;
  notice?: string | null;
  holder?: string | null;
  /** What can be done about one that failed. */
  failedFoot: ReactNode;
}) {
  const kind = outKind(row);
  const yours = whose === 'you';
  const { title, body } = outWords(row, { first, whose });
  const failed = kind === 'failed';
  const back = backMinor(row);
  const [icon, tone] = MARK[kind];
  return (
    <Screen
      title={heading}
      small
      testID="withdrawal"
      foot={failed && failedFoot}
    >
      <Ended
        icon={icon}
        tone={tone}
        title={
          failed ? (
            <>
              <Money minor={row.amountMinor} />
              {` didn’t reach ${yours ? 'your' : 'the'} bank`}
            </>
          ) : title.amount ? (
            <>
              <Money minor={row.amountMinor} />{' '}
              {kind === 'leaving' ? 'is on its way' : title.text}
            </>
          ) : (
            title.text.replace(/\.$/, '')
          )
        }
        body={
          !failed
            ? body
            : yours
              ? BACK
              : 'The money is back in the business’s balance.'
        }
      />
      <Section
        foot={
          failed ? 'Check the account number, then try again.' : mine && notice
        }
      >
        {row.bank && <ValueRow label="To">{bankLabel(row.bank)}</ValueRow>}
        {failed && holder && (
          <ValueRow label="Name on account">{holder}</ValueRow>
        )}
        {mine ? (
          <ValueRow label="From your balance">
            <Money minor={mine.takenMinor} />
          </ValueRow>
        ) : (
          !failed && (
            <ValueRow label="Amount">
              <Money minor={row.amountMinor} />
            </ValueRow>
          )
        )}
        {mine && mine.takenMinor > BigInt(row.amountMinor) && (
          <ValueRow label="Transfer fee">
            <Money minor={mine.takenMinor - BigInt(row.amountMinor)} />
          </ValueRow>
        )}
        {back !== null && (
          <ValueRow label={`Back in ${yours ? 'your' : 'the'} balance`}>
            <Money minor={back} />
          </ValueRow>
        )}
      </Section>
      {split && (
        <Section name="Payments">
          {split.parts.map((part, i) => (
            <ListRow
              key={i}
              title={<Money minor={part.amountMinor} />}
              value={part.words}
            />
          ))}
        </Section>
      )}
      {!mine && !failed && kind !== 'paid' && (
        <Section>
          <ListRow title="Get help with this" href="/dashboard/help" />
        </Section>
      )}
    </Screen>
  );
}
