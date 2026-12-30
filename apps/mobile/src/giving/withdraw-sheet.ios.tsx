import { useNavigation, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { useWithdrawSheet } from '@/app/dashboard/giving/settlement/use-giving-settlement';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import { bankCardState } from '@/lib/giving/settlement-bank';
import {
  amountProblem,
  bankNote,
  cantWithdraw,
  whyLess,
} from '@/lib/redesign-giving-money';
import { withdrawSummary } from '@/lib/withdraw-state';
import { CodeBoxes } from '~/account/code-boxes';
import { PRESSED } from '~/account/form';
import { UnderCode } from '~/account/pieces';
import { Flow, type FlowPage } from '~/shell/flow';
import { useSheetLeave } from '~/shell/sheet-leave';
import { Money, Sentence } from '~/ui/money';
import { Alone, LoadFailed, Notice } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { OnSheet, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Amount, AmountWait } from '~/withdraw/amount';
import { Gone } from '~/withdraw/gone';
import type { AmountModel, Out } from '~/withdraw/model';
import { Lead, Mark, One } from '~/withdraw/page';
import { useGivingBankPages } from './bank-page';
import { Nothing, useAskingRef, useGivingHere, type InGiving } from './place';
import { codeWords, neverAnswered } from './withdraw-words';

const HOME = '/dashboard/giving';
const WORDS = GIVING_SETTLEMENT_COPY.withdraw;

/**
 * What an organisation withdraws to its bank (the board, batch 25): one sheet, with a person's own amount and
 * the code from an email in the PIN's place. Every check, limit and request is the website's hook.
 */
export function GivingWithdraw() {
  const { here, without, retry } = useGivingHere();
  // The bank was changed, or nothing could be read: it all starts again on what there is now.
  const [round, setRound] = useState(0);
  const money = here?.money;
  const known = money === null || money?.mayWithdrawKnown;
  return (
    <OnSheet value>
      {here && money?.mayWithdraw ? (
        <Steps
          key={`${here.organisation.id} ${round}`}
          here={here}
          onAsked={money.onAsked}
          again={() => setRound(round + 1)}
        />
      ) : (
        <Before>
          {here ? (
            known && (
              <Alone
                icon="lock"
                title="Only the owner, and HQ admins they choose, can withdraw"
              />
            )
          ) : without === 'failed' ? (
            <LoadFailed onRetry={retry} />
          ) : (
            without !== 'loading' && <Nothing />
          )}
        </Before>
      )}
    </OnSheet>
  );
}

/** The sheet while there is nothing to withdraw from. */
function Before({ children }: { children: React.ReactNode }) {
  const leave = useSheetLeave(false, HOME);
  return (
    <Flow
      onBack={leave}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
      pages={[
        {
          key: 'main',
          title: 'Withdraw',
          small: true,
          body: children ? <Screen middle>{children}</Screen> : <AmountWait />,
        },
      ]}
    />
  );
}

type Model = ReturnType<typeof useWithdrawSheet>;

/** The website's withdraw steps as Withdraw's own amount page reads them. */
function useAmountOf(model: Model): Omit<AmountModel, 'send'> {
  const { quote, raw, busy, chosen, typeAmount, step } = model;
  const [checked, setChecked] = useState(false);
  const ready = quote?.state === 'ready' ? quote : null;
  const most = model.state.withdrawableMinor;
  const wrong = ready
    ? amountProblem(chosen, {
        most,
        ready: BigInt(ready.ledgerMinor),
        fee: ready.feePaidBy === 'user' ? BigInt(ready.feeMinor) : 0n,
      })
    : '';
  const over = chosen !== null && chosen > most;
  const type = (text: string) => {
    setChecked(false);
    typeAmount(text);
  };
  return {
    raw,
    busy,
    checked,
    // Too little is said once typing has paused: every amount starts out too small.
    error: codeWords(model.error) || (over || checked ? wrong : ''),
    check: () => setChecked(true),
    type,
    choose: (minor) => type(formatNaira(minor)),
    done: step.kind === 'done',
    derived: ready && {
      ready,
      available: BigInt(ready.ledgerMinor),
      withdrawable: most,
      chosen,
      tooSmall: false,
      figures:
        chosen !== null && wrong === '' ? withdrawSummary(ready, chosen) : null,
      firstNote: null,
      state: { canWithdraw: model.state.canWithdraw, partsFor: () => 1 },
    },
  };
}

function Steps({
  here: { organisation, page },
  onAsked,
  again,
}: {
  here: InGiving;
  onAsked: () => void;
  again: () => void;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  const online = useOnline();
  const model = useWithdrawSheet({
    organisationId: organisation.id,
    onAsked,
    askingRef: useAskingRef(),
  });
  const amount = useAmountOf(model);
  const { quote, step, busy, code, chosen } = model;
  const [now] = useState(() => Date.now());
  const owner = organisation.role === 'owner';
  const noBank = quote?.state === 'no_destination';
  const steps = useGivingBankPages({
    organisation,
    bank: page.bank,
    wanted: owner && noBank,
    onSaved: again,
  });
  const leave = useSheetLeave(busy || steps.busy, HOME);

  // What is asked for: the hook empties its own as soon as it has gone.
  const [asked, setAsked] = useState<Omit<Out, 'parts'> | null>(null);
  const toCode = () => {
    const figures =
      quote?.state === 'ready' && chosen !== null
        ? withdrawSummary(quote, chosen)
        : null;
    if (quote?.state !== 'ready' || chosen === null || !figures) return;
    setAsked({
      receiveMinor: figures.receiveMinor,
      takenMinor: chosen,
      bank: quote.destination,
    });
    void model.toCode(PRESSED);
  };
  // The code's last digit sends it, once it can be sent; the same six never go twice by themselves.
  const tried = useRef('');
  const send = useEffectEvent(() => {
    if (tried.current === code) return;
    tried.current = code;
    void model.withdraw(PRESSED);
  });
  useEffect(() => {
    if (code.length < 6) tried.current = '';
    else if (online) send();
  }, [code, online]);

  const unsure = step.kind === 'code' && neverAnswered(model);
  const end =
    step.kind === 'done' ? 'done' : step.kind === 'refused' ? 'no' : null;
  useEffect(() => {
    if (end === 'done') buzz.done();
    if (end === 'no' || unsure) buzz.refused();
  }, [end, unsure]);

  const main = () => {
    if (quote === undefined) return <AmountWait />;
    if (noBank)
      return (
        <One
          icon="bank"
          title={owner ? 'Where should gifts go?' : 'No bank account yet'}
          body={
            owner
              ? 'Add a bank account in your registered name. We check that they match.'
              : GIVING_SETTLEMENT_COPY.bank.readOnly.ownerOnly
          }
          foot={
            owner && (
              <Button
                full
                kind="purple"
                label="Choose bank"
                onPress={() => steps.open('banks')}
              />
            )
          }
        />
      );
    const { read } = page.bank;
    const stop =
      // The bank knows from when; the quote only that it waits.
      (quote?.state === 'destination_pending' && read.kind === 'ready'
        ? bankNote(bankCardState(read.bank, now), now)
        : null) ?? cantWithdraw(quote);
    if (stop || quote?.state !== 'ready') {
      const unread = !quote || quote.state === 'provider_unavailable';
      return (
        <One
          icon={unread ? 'warn' : 'clock'}
          title={stop?.title ?? 'Withdraw'}
          body={<Sentence text={stop?.words ?? ''} />}
          foot={
            unread && (
              <Button full kind="purple" label="Try again" onPress={again} />
            )
          }
        />
      );
    }
    const less = whyLess(quote);
    return (
      <Amount
        model={amount}
        online={online}
        sending={step.kind !== 'amount'}
        note=""
        onBank={owner ? () => steps.open('account') : undefined}
        onContinue={toCode}
      >
        {less !== '' && <Notice quiet icon="info" body={less} />}
      </Amount>
    );
  };

  const pages: FlowPage[] = [
    {
      key: 'main',
      title: 'Withdraw',
      small: true,
      held: busy && step.kind === 'amount',
      body: main(),
    },
    ...steps.pages,
  ];
  if (step.kind === 'code')
    pages.push({
      key: 'code',
      title: 'Check your email',
      small: true,
      held: busy,
      body: (
        <Screen testID="giving-code">
          <Lead>
            Enter the code to send <Money minor={asked?.receiveMinor ?? 0n} />.
            You can’t cancel it once it’s sent.
          </Lead>
          <CodeBoxes
            value={code}
            busy={busy}
            refused={model.codeError !== ''}
            onChange={model.typeCode}
          />
          <UnderCode
            problem={
              online
                ? codeWords(model.codeError)
                : 'Offline. You can withdraw when you’re back.'
            }
            busy={busy}
            sent={model.note !== ''}
            onAgain={() => void model.newCode()}
          />
        </Screen>
      ),
    });
  if (step.kind === 'done' && asked)
    pages.push({
      key: 'out',
      title: 'Withdrawal',
      small: true,
      // It has been sent: there is no way back to sending it.
      held: true,
      done: leave,
      body: <Gone out={{ ...asked, parts: step.parts?.length ?? 1 }} />,
    });
  if (unsure || step.kind === 'refused')
    pages.push({
      key: 'end',
      title: 'Withdrawal',
      small: true,
      held: true,
      done: leave,
      body:
        step.kind === 'refused' ? (
          <End
            icon="x"
            title={WORDS.refusedTitle}
            body={codeWords(step.words)}
          />
        ) : (
          <End
            icon="clock"
            title="We’re not sure it went through"
            body="Look at your withdrawals before you try again, so you don’t send it twice."
          >
            <Button
              kind="purple"
              label="See withdrawals"
              onPress={() => {
                if (!navigation.isFocused()) return;
                router.dismissTo(`${HOME}/money` as never);
              }}
            />
          </End>
        ),
    });
  return (
    <Flow
      pages={pages}
      onBack={() => {
        if (step.kind === 'code') model.back();
        else if (steps.pages.length > 0) steps.back();
      }}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
    />
  );
}

/** It ended some other way than on its way. */
function End({
  icon,
  title,
  body,
  children,
}: {
  icon: 'x' | 'clock';
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  const t = useTheme();
  return (
    <Screen testID="withdrawal">
      <View style={styles.end} accessibilityLiveRegion="polite">
        <Mark icon={icon} tone={icon === 'x' ? 'bad' : 'wait'} />
        <Txt kind="lead" color={t.ink} center accessibilityRole="header">
          {title}
        </Txt>
        <Txt color={t.cardQuiet} center style={styles.words}>
          {body}
        </Txt>
        {children}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  end: { alignItems: 'center', gap: 6, marginTop: 24 },
  words: { maxWidth: 320, marginBottom: 14 },
});
