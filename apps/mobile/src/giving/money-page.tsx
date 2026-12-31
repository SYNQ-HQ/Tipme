import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import type { OrganisationWithdrawalRow } from '@tipme/contracts';
import { formatNaira } from '@/lib/demo-amount';
import { bankCardState } from '@/lib/giving/settlement-bank';
import { bankNote, stillToCome, wentWords } from '@/lib/redesign-giving-money';
import { whenAt } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Columns } from '~/pad/columns';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Money, useSpoken } from '~/ui/money';
import { Alone, LoadFailed, Notice, RowBones, Tag } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { StyleSheet } from 'react-native';
import { inGiving, type InGiving } from './place';

const AT = '/dashboard/giving';
const NAME = 'Money so far';

/** Everything since the first gift, and each withdrawal. */
export const MoneySoFar = inGiving(NAME, Drawn, { part: 'money' });

function Drawn({ organisation, page, money, withdrawals }: InGiving) {
  const data = money?.data;
  if (money === null)
    return (
      <Screen title={NAME} small middle>
        <Alone
          icon="bank"
          title="No money yet"
          body="It shows here once TipMe has checked your details."
        />
      </Screen>
    );
  return (
    <Screen
      title={NAME}
      small
      columns
      testID="giving-money"
      reads={money && data ? [money] : undefined}
    >
      {!data ? (
        money?.error ? (
          <LoadFailed onRetry={money.reload} />
        ) : (
          <Section>
            <RowBones rows={5} label="Loading your money" />
          </Section>
        )
      ) : data.scope === 'branch' ? (
        <Section foot="Withdrawals are for the owner, HQ admins and Finance.">
          <Sum label="Given" minor={data.givenMinor} />
          <Sum label="Gift fees" minor={data.giftFeesMinor} less />
        </Section>
      ) : (
        <>
          {data.differences.length > 0 && (
            <Notice
              title="We’re checking a difference in our records"
              body="We’ll tell you when it’s sorted. You don’t need to do anything."
            />
          )}
          <Columns
            gap={0}
            aside={
              <>
                <Withdrawals withdrawals={withdrawals} />
                {organisation.status === 'verified' && (
                  <Bank bank={page.bank} may={organisation.role === 'owner'} />
                )}
              </>
            }
          >
            <Section>
              <Sum label="Given" minor={data.totals.givenMinor} />
              <Sum label="Gift fees" minor={data.totals.giftFeesMinor} less />
              <Sum
                label="Withdrawal fees"
                minor={data.totals.withdrawalFeesMinor}
                less
              />
              <Sum
                label="Reached your bank"
                minor={data.totals.paidOutMinor}
                less
              />
              <Sum
                label="Still to come"
                minor={stillToCome(data.totals).toString()}
                strong
              />
            </Section>
          </Columns>
        </>
      )}
    </Screen>
  );
}

/** One line of money. `less`: it is taken away from what was given. */
function Sum({
  label,
  minor,
  less = false,
  strong,
}: {
  label: string;
  minor: string;
  less?: boolean;
  strong?: boolean;
}) {
  const spoken = useSpoken();
  return (
    <ListRow
      title={label}
      value={<Money minor={minor} />}
      strong={strong}
      label={spoken(
        `${label}, ${less && minor !== '0' ? 'minus ' : ''}${formatNaira(minor)}`,
      )}
    />
  );
}

function Withdrawals({
  withdrawals,
}: {
  withdrawals: InGiving['withdrawals'];
}) {
  const [busy, setBusy] = useState(false);
  if (!withdrawals)
    return (
      <Section name="Withdrawals">
        <RowBones rows={2} label="Loading withdrawals" />
      </Section>
    );
  const { rows, next, failed, moreFailed, load, more } = withdrawals;
  if (!rows)
    return failed ? (
      <Notice
        body="Your withdrawals didn’t load."
        action={{ label: 'Try again', onPress: () => void load() }}
      />
    ) : (
      <Section name="Withdrawals">
        <RowBones rows={2} label="Loading withdrawals" />
      </Section>
    );
  if (rows.length === 0) return null;
  return (
    <Section
      name="Withdrawals"
      foot={moreFailed ? 'The rest didn’t load.' : undefined}
      bad
    >
      {[
        ...rows.map((row) => <Went key={row.groupId} row={row} />),
        next && (
          <ListRow
            key="more"
            title={moreFailed ? 'Try again' : 'Show more'}
            ink="link"
            busy={busy}
            onPress={() => {
              setBusy(true);
              void more().finally(() => setBusy(false));
            }}
          />
        ),
      ].filter(Boolean)}
    </Section>
  );
}

function Went({ row }: { row: OrganisationWithdrawalRow }) {
  const { tag } = wentWords(row.status);
  const spoken = useSpoken();
  return (
    <ListRow
      title={<Money minor={row.amountMinor} />}
      small={whenAt(row.createdAt)}
      value={
        tag && tag.tone === 'bad' ? (
          <Tag tone="bad">{tag.text}</Tag>
        ) : (
          (tag?.text ?? 'Sent')
        )
      }
      href={`${AT}/money/${row.groupId}`}
      label={spoken(
        `${formatNaira(row.amountMinor)}, ${whenAt(row.createdAt)}, ${tag?.text ?? 'Sent'}`,
      )}
    />
  );
}

/** The bank it goes to: a page of its own, which says why it waits. */
function Bank({ bank, may }: { bank: InGiving['page']['bank']; may: boolean }) {
  const t = useTheme();
  const [now] = useState(() => Date.now());
  const { read, reload } = bank;
  if (read.kind === 'loading') return null;
  if (read.kind === 'failed')
    return (
      <Notice
        body="Your bank account didn’t load."
        action={{ label: 'Try again', onPress: () => void reload() }}
      />
    );
  const state = bankCardState(read.bank, now);
  if (state.kind === 'none' && !may) return null;
  return (
    <Section>
      <ListRow
        title="Bank account"
        small={bankNote(state, now)?.title}
        value={
          state.kind === 'none' ? (
            <Txt color={t.cardQuiet}>Not added</Txt>
          ) : (
            bankLabel(state)
          )
        }
        href={`${AT}/page/bank`}
      />
    </Section>
  );
}

const PART: Record<
  OrganisationWithdrawalRow['parts'][number]['status'],
  string
> = {
  requested: 'On its way',
  processing: 'On its way',
  paid: 'Paid',
  failed: 'Came back',
};

/** One withdrawal: where it is, and each payment when it went as more than one. */
export const OneWithdrawal = inGiving('Withdrawal', Opened, { part: 'money' });

function Opened({ withdrawals }: InGiving) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const row = withdrawals?.rows?.find((one) => one.groupId === id);
  if (!row)
    return (
      <Screen title="Withdrawal" small middle={Boolean(withdrawals?.rows)}>
        {withdrawals?.rows ? (
          <Alone
            icon="search"
            title="We couldn’t find that withdrawal"
            body="It may be further back in the list."
          />
        ) : withdrawals?.failed ? (
          <LoadFailed onRetry={withdrawals.load} />
        ) : (
          <Section>
            <RowBones rows={4} label="Loading this withdrawal" />
          </Section>
        )}
      </Screen>
    );
  const { title, words } = wentWords(row.status);
  return (
    <Screen title="Withdrawal" small testID="giving-withdrawal">
      <Lead minor={row.amountMinor} title={title} words={words} />
      {row.parts.length > 1 && (
        <Section name="Payments">
          {row.parts.map((part, i) => (
            <ListRow
              key={i}
              title={<Money minor={part.amountMinor} />}
              value={PART[part.status]}
            />
          ))}
        </Section>
      )}
      <Section>
        {[
          <ValueRow key="when" label="Asked for">
            {whenAt(row.createdAt)}
          </ValueRow>,
          row.feeMinor !== '0' && (
            <ValueRow key="fee" label="Bank transfer fee">
              <Money minor={row.feeMinor} />
            </ValueRow>
          ),
          <ValueRow key="reference" label="Reference">
            {row.reference}
          </ValueRow>,
        ].filter(Boolean)}
      </Section>
    </Screen>
  );
}
function Lead({
  minor,
  title,
  words,
}: {
  minor: string;
  title: string;
  words: string;
}) {
  const t = useTheme();
  return (
    <>
      <Txt kind="title" color={t.ink}>
        <Money minor={minor} />
      </Txt>
      <Txt color={t.cardQuiet} style={styles.lead}>
        {words ? `${title}. ${words}` : title}
      </Txt>
    </>
  );
}

const styles = StyleSheet.create({ lead: { marginBottom: 10 } });
