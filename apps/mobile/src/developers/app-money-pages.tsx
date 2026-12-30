import { useCallback, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { AppEarningsView, AppFeeLine } from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import {
  earningsState,
  feeLineNet,
  feeLineWhen,
} from '@/lib/developers/app-earnings-words';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { Price } from '~/settings/parts';
import { ListRow, Section } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, Notice } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { notYet, type DevHere } from './open';
import { useRead } from './parts';
import { devPlace, devSheet } from './places';
import { OWES_BACK, useEveryFee } from './use-app-money';

// What an app's own fees have earned, apart from the person's tips (the board, batch 26).

/** A fee that isn't simply theirs says why. */
const WHY: Record<AppFeeLine['state'], string | null> = {
  ready: null,
  waiting: 'Waiting',
  held: 'Held',
  refunded: 'Refunded, fee kept',
  charged_back: 'Taken back by the bank',
};
const some = (minor: string) => BigInt(minor) > 0n;

/** Why none of it can go now. Null: it can. */
export function whyNot(
  view: AppEarningsView,
): { words: ReactNode; check?: boolean } | null {
  if (view.belowZero) return { words: OWES_BACK };
  if (!view.payout.ready || !view.payout.bank)
    return {
      words: 'Before your first withdrawal, we check who you are.',
      check: true,
    };
  if (BigInt(view.readyMinor) < BigInt(view.minimumMinor))
    return {
      words: (
        <>
          The smallest withdrawal is <Price minor={view.minimumMinor} />.
        </>
      ),
    };
  return null;
}

export function AppEarned({
  id,
  reads,
}: {
  id: string;
  reads: DevHere['reads'];
}) {
  const t = useTheme();
  const online = useOnline();
  const read = useRead(useCallback(() => developerAppsApi.earnings(id), [id]));
  if (read.value.kind !== 'ok')
    return (
      <Screen title="Earned" small middle={read.value.kind === 'failed'}>
        {notYet(read, 'Loading what the app earned', 3)}
      </Screen>
    );
  const view = read.value.data;
  const state = earningsState(view);
  if (state === 'closed' || state === 'empty')
    return (
      <Screen title="Earned" small middle reads={reads}>
        {state === 'closed' ? (
          <Alone
            icon="clock"
            title="App earnings aren’t open yet"
            body="You can’t add a fee to tips for now."
          />
        ) : (
          <Alone
            icon="earn"
            title="Nothing earned yet"
            body="Your fee on each tip shows here, from people who agree to it when they connect."
          />
        )}
      </Screen>
    );
  const not = whyNot(view);
  const waits = [
    some(view.waitingMinor) && (
      <Figure
        key="waiting"
        title="Not ready yet"
        small="Ready when its tip is"
        minor={view.waitingMinor}
      />
    ),
    some(view.heldMinor) && (
      <Figure
        key="held"
        title="Held"
        small={
          view.held
            ? `A bank is checking a tip to @${view.held.handle}`
            : 'A bank is checking a tip'
        }
        minor={view.heldMinor}
      />
    ),
    view.belowZero && (
      <Figure
        key="owed"
        title="Owed back"
        small={
          view.belowZeroCause ? (
            <>
              A bank took back a{' '}
              <Money minor={view.belowZeroCause.tipAmountMinor} />
              {` tip to @${view.belowZeroCause.handle}`}
            </>
          ) : (
            'A bank took back a tip'
          )
        }
        minor={view.balanceMinor.replace(/^-/, '')}
      />
    ),
  ].filter(Boolean);
  return (
    <Screen title="Earned" small reads={reads} testID="developers-app-earned">
      <View style={styles.top}>
        <Txt color={t.cardQuiet}>Ready to withdraw</Txt>
        <Txt kind="big" color={t.ink} adjustsFontSizeToFit numberOfLines={1}>
          <Money minor={view.readyMinor} weight={700} />
        </Txt>
        {not ? (
          <Txt kind="small" color={t.cardQuiet}>
            {not.words}
          </Txt>
        ) : null}
      </View>
      {!not && (
        <View style={styles.act}>
          <Button
            full
            kind="purple"
            label="Withdraw"
            disabled={!online}
            href={devSheet.withdraw(id)}
          />
        </View>
      )}
      {not?.check && (
        <View style={styles.act}>
          <Button
            full
            kind="purple"
            label="Check who I am"
            href="/dashboard/withdraw"
          />
        </View>
      )}
      {view.returned && (
        <Notice
          title={`Your bank sent ${formatNaira(view.returned.amountMinor)} back`}
          body="It’s here again, with the fee."
          action={{
            label: 'Check your bank',
            href: '/dashboard/settings#get-paid',
          }}
        />
      )}
      {waits.length > 0 && <Section>{waits}</Section>}
      {view.latest.length > 0 && (
        <Section name="Latest">
          {[
            ...view.latest.map((line) => (
              <Line key={line.tip || line.at} of={line} />
            )),
            <ListRow
              key="all"
              title="See every fee"
              ink="link"
              href={devPlace.fees(id)}
            />,
          ]}
        </Section>
      )}
    </Screen>
  );
}

const Figure = ({
  title,
  small,
  minor,
}: {
  title: string;
  small: ReactNode;
  minor: string;
}) => (
  <ListRow title={title} small={small} strong value={<Money minor={minor} />} />
);

/** One fee. `dated`: with when, where there are many. */
function Line({
  of: line,
  dated = false,
}: {
  of: AppFeeLine;
  dated?: boolean;
}) {
  const t = useTheme();
  const why = WHY[line.state];
  const net = feeLineNet(line);
  const tip = (
    <>
      On a <Money minor={line.tipMinor} /> tip
    </>
  );
  return (
    <ListRow
      title={`@${line.handle}`}
      small={
        dated ? (
          <>
            {`${feeLineWhen(line.at)}. `}
            {tip}
            {why ? `. ${why}` : ''}
          </>
        ) : (
          (why ?? tip)
        )
      }
      end={
        <Txt color={net.minus ? t.bad : t.cardInk}>
          {net.minus && '−'}
          <Money minor={net.minus ? net.minor : line.feeMinor} />
        </Txt>
      }
    />
  );
}

/** Every fee the app earned, tip by tip. */
export function EveryFee({
  id,
  reads,
}: {
  id: string;
  reads: DevHere['reads'];
}) {
  const of = useEveryFee(id);
  const { value, more, file } = of;
  const page = value.kind === 'ok' ? value.data : null;
  const none = page?.lines.length === 0;
  return (
    <Screen
      title="Every fee"
      small
      reads={reads}
      middle={value.kind === 'failed' || none}
      testID="developers-app-fees"
      act={
        page && !none
          ? {
              label: 'Download',
              icon: 'down',
              disabled: file === 'busy',
              onPress: () => void of.download(),
            }
          : null
      }
    >
      {notYet(of, 'Loading your fees', 6)}
      {none && (
        <Alone
          icon="earn"
          title="Nothing earned yet"
          body="Your fee on each tip shows here."
        />
      )}
      {file === 'failed' && (
        <Notice title="The file didn’t download" body="Try again." />
      )}
      {page && !none && (
        <Section foot="The cost of the payment comes out of each fee.">
          {page.lines.map((line) => (
            <Line key={line.tip || line.at} of={line} dated />
          ))}
        </Section>
      )}
      {page?.nextCursor && (
        <Section
          foot={more === 'failed' ? 'Older ones didn’t load. Try again.' : ''}
          bad
        >
          <ListRow
            title="Show older"
            ink="link"
            busy={more === 'busy'}
            onPress={() => void of.older()}
          />
        </Section>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { gap: 2, marginBottom: 14, paddingHorizontal: 4 },
  act: { marginBottom: 24 },
});
