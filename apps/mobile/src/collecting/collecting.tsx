import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import type {
  CollectBankState,
  CollectMoveView,
  CollectStatusView,
} from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import {
  moveBlockedWords,
  moveLimitLine,
  moveReasons,
  moveScreen,
} from '@/lib/collect-move';
import { apiFetch } from '@/lib/session-client';
import { usePayoutBanks } from '@/lib/use-payout-banks';
import { followHref } from '~/native/links';
import { Flow, type FlowPage } from '~/shell/flow';
import { useSheetLeave } from '~/shell/sheet-leave';
import { Icon } from '~/ui/icon';
import { Bones, LoadFailed } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { OnSheet, RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { BankList } from '~/withdraw/bank-list';
import { Ended, One } from '~/withdraw/page';
import { useCollectBank } from '~/withdraw/use-bank-steps';
import { AnotherName, BankDetails, CodePage, IsThisYou } from './bank-steps';
import { markFinished } from './finished';

const TITLE = 'How your tips are collected';
const AWAY = 'Offline. You can set this up when you’re back.';
type Offer = Extract<CollectMoveView, { state: 'offered' }>;

/** Where the bank stands on You collect: null with none, or nothing to read. */
const bankOf = (collect: CollectStatusView | null): CollectBankState | null =>
  collect?.verified ? 'verified' : (collect?.bank?.state ?? null);

/**
 * Moving an older account to You collect, on both phones (the board, batch 51): one sheet from what they gain to
 * how it ended. Adding the bank is what takes the offer up; until then nothing changes.
 */
export const Collecting = () => (
  <OnSheet value>
    <Steps />
  </OnSheet>
);

function Steps() {
  const router = useRouter();
  // Neither is read again by itself: it would change under someone typing.
  const move = usePanel<CollectMoveView>('/v1/me/collect/move', {
    resync: false,
  });
  const collect = usePanel<CollectStatusView>('/v1/me/collect', {
    resync: false,
  });
  const banks = usePayoutBanks();
  const [opened, setOpened] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [words, setWords] = useState('');
  // What the add answered, over whatever was read before it.
  const [added, setAdded] = useState<CollectBankState | null>(null);
  const finish = (bank: CollectBankState) => {
    buzz.done();
    markFinished();
    setAdded(bank);
  };
  // No answer came. The form keeps its words, and a bank that was saved all the same ends it.
  const look = async () => {
    const read = await apiFetch<CollectStatusView>('/v1/me/collect');
    const bank = read.ok ? bankOf(read.data) : null;
    if (bank) finish(bank);
  };
  const offer = move.data?.state === 'offered' ? move.data : null;
  const given = useCollectBank({
    bank: null,
    read: move.data,
    onAdded: (bank) => (bank ? finish(bank) : void look()),
    onNewCode: () => undefined,
    move: offer
      ? { id: offer.id, onRefused: () => void move.reload() }
      : undefined,
  });
  const { step } = given;
  const busy =
    step.kind === 'looking' ||
    step.kind === 'sending' ||
    step.kind === 'adding';
  const leave = useSheetLeave(busy, '/dashboard');

  const at = move.error === 'load' ? 'failed' : moveScreen(move.data, opened);
  const bank =
    added ?? (at === 'moved' && collect.data ? bankOf(collect.data) : null);
  /** They moved on an earlier visit, and the bank was refused since: another, with no offer to take up. */
  const again = at === 'moved' && collect.data !== null && !bank;
  const home = <Button full kind="purple" label="Go to Home" onPress={leave} />;

  // Nothing more to do here: the one way on is at the foot.
  const end: FlowPage | null = bank
    ? {
        key: 'end',
        title: TITLE,
        small: true,
        body: <Done bank={bank} foot={home} />,
      }
    : at === 'ended' || at === 'none'
      ? {
          key: 'over',
          title: TITLE,
          small: true,
          body: (
            <One
              icon="clock"
              title={
                at === 'ended' ? 'This offer has ended' : 'Nothing to set up'
              }
              body={
                at === 'ended'
                  ? 'Your page works as it did. Nothing changed.'
                  : 'Your page works as it is.'
              }
              foot={home}
              offline={false}
            />
          ),
        }
      : null;
  if (end) return <Flow pages={[end]} onBack={leave} />;

  const main: FlowPage = {
    key: 'main',
    title: TITLE,
    small: true,
    body:
      at === 'failed' || (at === 'moved' && collect.error === 'load') ? (
        <Screen offline={AWAY}>
          <LoadFailed
            onRetry={at === 'failed' ? move.reload : collect.reload}
          />
        </Screen>
      ) : at === 'blocked' ? (
        <NotYet
          code={offer?.blocked ?? ''}
          onGo={(href) =>
            href === '/dashboard'
              ? leave()
              : followHref(router, href, 'replace')
          }
        />
      ) : offer ? (
        <What offer={offer} onSetUp={() => setOpened(true)} />
      ) : (
        <Screen>
          <Bones label="Loading" heights={[28, 54, 54, 54]} />
        </Screen>
      ),
  };
  const bankName =
    banks.state.banks?.find((one) => one.code === given.bankCode)?.name ?? '';
  const form: FlowPage = {
    key: 'form',
    title: 'Your bank',
    small: true,
    held: step.kind === 'looking',
    body: (
      <BankDetails
        given={given}
        bankName={bankName}
        onBank={() => {
          setWords('');
          setChoosing(true);
        }}
      />
    ),
  };
  const pages = again ? [form] : at === 'form' ? [main, form] : [main];
  if (at === 'form' || again) {
    if (choosing)
      pages.push({
        key: 'banks',
        title: 'Choose bank',
        small: true,
        search: { placeholder: 'Bank name', onChange: setWords },
        body: (
          <BankList
            list={banks.state}
            onRetry={banks.retry}
            words={words}
            value={given.bankCode}
            onPick={(one) => {
              given.setBankCode(one.code);
              setChoosing(false);
            }}
          />
        ),
      });
    else if (step.kind === 'another_name')
      pages.push({
        key: 'another',
        title: 'Your bank',
        small: true,
        body: <AnotherName name={step.bankName} onAgain={given.toDetails} />,
      });
    else if (step.kind !== 'details' && step.kind !== 'looking') {
      const coding =
        step.kind === 'code' ||
        step.kind === 'adding' ||
        (step.kind === 'sending' && step.again);
      pages.push({
        key: 'who',
        title: 'Your bank',
        small: true,
        held: step.kind === 'sending',
        body: (
          <IsThisYou
            given={given}
            name={step.bankName}
            account={`${bankName} ••${given.accountNumber.slice(-4)}`}
            busy={step.kind === 'sending' && !step.again}
          />
        ),
      });
      if (coding)
        pages.push({
          key: 'code',
          title: 'Your bank',
          small: true,
          held: busy,
          body: (
            <CodePage
              given={given}
              name={step.bankName}
              moves={offer !== null}
              busy={busy}
            />
          ),
        });
    }
  }
  return (
    <Flow
      pages={pages}
      onBack={() => {
        if (choosing) setChoosing(false);
        else if (step.kind === 'code') given.toConfirm();
        else if (step.kind !== 'details') given.toDetails();
        else setOpened(false);
      }}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
    />
  );
}

/** What gets better, then what waits and how much can go, before they decide. */
function What({ offer, onSetUp }: { offer: Offer; onSetUp: () => void }) {
  const t = useTheme();
  return (
    <Screen
      offline={AWAY}
      foot={<Button full kind="purple" label="Set it up" onPress={onSetUp} />}
    >
      <View style={styles.top}>
        <View style={[styles.tag, { backgroundColor: t.face }]}>
          <Txt kind="small" weight={600} color={t.link}>
            Recommended
          </Txt>
        </View>
        <Txt
          kind={Platform.OS === 'ios' ? 'figure' : 'title'}
          color={t.ink}
          accessibilityRole="header"
        >
          Let supporters pay right on your page
        </Txt>
      </View>
      <View style={styles.why}>
        {moveReasons(offer.takingTips).map(({ title, body }) => (
          <View key={title} style={styles.reason} accessible>
            <Icon name="check" color={t.link} size={22} width={2.6} />
            <View style={styles.grow}>
              <Txt kind="strong" color={t.ink}>
                {title}
              </Txt>
              <Txt kind="small" color={t.cardQuiet}>
                {body}
              </Txt>
            </View>
          </View>
        ))}
      </View>
      {/* The rules, not their money: they stay when amounts are hidden. */}
      <Txt kind="small" color={t.cardQuiet}>
        {moveLimitLine(offer.limits)}
      </Txt>
    </Screen>
  );
}

/** What stops it for now is said at once, in place of a form that can't be sent. */
function NotYet({
  code,
  onGo,
}: {
  code: string;
  onGo: (href: string) => void;
}) {
  const { body, action } = moveBlockedWords(code);
  // Their list is a page of its own here.
  const href =
    action.href === '/dashboard/withdraw'
      ? '/dashboard/withdrawals'
      : action.href;
  return (
    <One
      icon="clock"
      title="Not just yet"
      body={body}
      offline={false}
      foot={
        <Button
          full
          kind="purple"
          label={action.label}
          onPress={() => onGo(href)}
        />
      }
    />
  );
}

/** They have moved, and their bank is ready or being checked. */
const Done = ({
  bank,
  foot,
}: {
  bank: CollectBankState;
  foot: React.ReactNode;
}) => (
  <Screen foot={foot} offline={false}>
    {bank === 'verified' ? (
      <Ended
        icon="check"
        tone="good"
        title="You’re all set"
        body="New tips are collected by TipMe."
      />
    ) : (
      <Ended
        icon="clock"
        tone="wait"
        title="We’re checking your details"
        body="New tips are collected by TipMe already. We’ll email you once your bank is ready."
      />
    )}
  </Screen>
);

const styles = StyleSheet.create({
  top: { gap: 10, marginTop: 8, marginBottom: 14, alignItems: 'flex-start' },
  tag: {
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
  },
  why: { gap: 18, marginBottom: 14 },
  reason: { flexDirection: 'row', gap: 12 },
  grow: { flex: 1, minWidth: 0 },
});
