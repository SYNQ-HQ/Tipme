import { useEffect, useRef, useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { useWithdrawSheet } from '@/app/dashboard/giving/settlement/use-giving-settlement';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import {
  amountProblem,
  cantWithdraw,
  whyLess,
} from '@/lib/redesign-giving-money';
import { groupDigits } from '@/lib/redesign-withdraw';
import { withdrawSummary } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import { AmountField, type InputHandle } from '~/ui/field';
import { Money, Sentence } from '~/ui/money';
import { Bones, Chips, Pair } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { MONEY_FONT, Txt } from '~/ui/type';
import { DigitsField } from '~/withdraw/digits-field';
import type { Asking } from './money';
import { Big, Pairbtns, PRESSED, SheetActs, Soft } from './parts';

const REFUSALS = GIVING_SETTLEMENT_COPY.withdraw.refusals;
/** What the shared words say when no answer came; about a code, that would be untrue. */
const codeWords = (words: string) =>
  words === REFUSALS.fallback
    ? 'We couldn’t send your code. Check your connection and try again.'
    : words;
const MASK = '••••';

type Props = {
  organisationId: string;
  online: boolean;
  /** A request with no answer yet: it outlives this sheet. */
  askingRef: RefObject<Asking>;
  onClose: () => void;
  /** To the withdrawals, read again. */
  onSee: () => void;
  /** Asked for, or it may have been: the page reads its money again. */
  onAsked: () => void;
};

/** Withdrawing starts afresh each time it is opened; what must outlive it is in `askingRef`. */
export function GivingWithdraw({ open, ...rest }: Props & { open: boolean }) {
  const [times, setTimes] = useState(0);
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    if (open) setTimes(times + 1);
  }
  return times > 0 || open ? <Steps key={times} open={open} {...rest} /> : null;
}

/**
 * How much, the emailed code, on its way. Every step, check, limit and request is the website's hook,
 * with its one key for one request.
 */
function Steps({
  open,
  organisationId,
  online,
  askingRef,
  onClose,
  onAsked,
  onSee,
}: Props & { open: boolean }) {
  const model = useWithdrawSheet({ organisationId, onAsked, askingRef });
  const { quote, step, busy, unsure, codeError, error } = model;
  const stop = quote === undefined ? null : cantWithdraw(quote);
  const done = step.kind === 'done';
  useEffect(() => {
    if (done) buzz.done();
  }, [done]);

  let title = 'Withdraw';
  let body: React.ReactNode;
  if (step.kind === 'done') {
    title = 'On its way';
    body = (
      <Told onPress={onClose}>
        <Big on="sheet">
          <Sentence text={step.amount} />
        </Big>
        <Soft>
          To {step.account}.{' '}
          {step.parts &&
            step.parts.length > 1 &&
            `It may arrive as ${step.parts.length} payments. `}
          We’ll tell you when it lands.
        </Soft>
      </Told>
    );
  } else if (step.kind === 'refused') {
    title = GIVING_SETTLEMENT_COPY.withdraw.refusedTitle;
    body = (
      <Told onPress={onClose}>
        <Soft>{step.words}</Soft>
      </Told>
    );
  } else if (
    unsure &&
    (codeError === REFUSALS.fallback ||
      codeError === REFUSALS.IDEMPOTENCY_CONFLICT)
  ) {
    title = 'We’re not sure it went through';
    body = (
      <Told button="See withdrawals" onPress={onSee}>
        <Soft>
          Look at your withdrawals before you try again, so you don’t send it
          twice.
        </Soft>
      </Told>
    );
  } else if (step.kind === 'code') {
    title = 'Check your email';
    body = <Code model={model} online={online} />;
  } else if (quote === undefined) {
    body = (
      <Bones
        heights={[54, 24, 56]}
        label="Checking what you can withdraw"
        on="sheet"
      />
    );
  } else if (stop || quote?.state !== 'ready') {
    title = stop?.title ?? 'Withdraw';
    body = (
      <Told onPress={onClose}>
        <Soft>
          <Sentence text={error || (stop?.words ?? '')} />
        </Soft>
      </Told>
    );
  } else {
    body = <Amount model={model} quote={quote} online={online} />;
  }
  return (
    <Sheet
      open={open}
      title={title}
      busy={busy}
      onClose={onClose}
      testID="giving-withdraw"
    >
      {body}
    </Sheet>
  );
}

function Told({
  children,
  button = 'Done',
  onPress,
}: {
  children: React.ReactNode;
  button?: string;
  onPress: () => void;
}) {
  return (
    <View accessibilityLiveRegion="polite">
      {children}
      <SheetActs>
        <Button label={button} full onPress={onPress} />
      </SheetActs>
    </View>
  );
}

type Model = ReturnType<typeof useWithdrawSheet>;

function Code({ model, online }: { model: Model; online: boolean }) {
  const hidden = useAmountsHidden();
  const { busy, amount } = model;
  const input = useRef<InputHandle>(null);
  useEffect(() => input.current?.focus(), []);
  const send = () => void model.withdraw(PRESSED);
  return (
    <>
      <Soft>
        Enter the 6 digits we sent you to withdraw <Money minor={amount ?? 0} />
        .
      </Soft>
      <DigitsField
        ref={input}
        label="6-digit code"
        length={6}
        value={model.code}
        onChange={model.typeCode}
        onSubmit={() => undefined}
        problem={codeWords(model.codeError)}
      />
      <SheetActs>
        <Button
          label={
            !online
              ? 'Withdraw when you’re back online'
              : hidden
                ? 'Withdraw'
                : `Withdraw ${formatNaira(amount ?? 0)}`
          }
          full
          busy={busy}
          disabled={!online}
          onPress={send}
        />
      </SheetActs>
      {model.note !== '' && <Soft>{model.note}</Soft>}
      <Soft>Once sent, a withdrawal can’t be cancelled.</Soft>
      <Pairbtns>
        <Button
          label="Change amount"
          kind="quiet"
          small
          disabled={busy}
          onPress={model.back}
        />
        <Button
          label="New code"
          kind="quiet"
          small
          disabled={busy || !online}
          onPress={() => void model.newCode()}
        />
      </Pairbtns>
    </>
  );
}

function Amount({
  model,
  quote,
  online,
}: {
  model: Model;
  quote: Extract<NonNullable<Model['quote']>, { state: 'ready' }>;
  online: boolean;
}) {
  const t = useTheme();
  const hidden = useAmountsHidden();
  const { chosen, raw, busy, error, everything } = model;
  // Filled in here, not typed: dots, not digits, while amounts are hidden.
  const [masked, setMasked] = useState(true);
  const dots = masked && hidden && raw !== '';
  // All of it, until they type another amount; never while amounts are hidden.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!hidden && raw === '') everything();
  }, [hidden, raw, everything]);
  const most = model.state.withdrawableMinor;
  const summary =
    chosen !== null && chosen > 0n ? withdrawSummary(quote, chosen) : null;
  const wrong = amountProblem(chosen, {
    most,
    ready: BigInt(quote.ledgerMinor),
    fee: quote.feePaidBy === 'user' ? BigInt(quote.feeMinor) : 0n,
  });
  const problem = error
    ? codeWords(error)
    : hidden && chosen !== null && chosen > most
      ? 'That’s more than you can withdraw now.'
      : wrong;
  const shown = raw.replace(/^₦\s*/, '');
  const go = () => {
    if (online && !busy && wrong === '') void model.toCode(PRESSED);
  };
  return (
    <>
      <AmountField
        label="Amount to withdraw, in naira"
        testID="giving-amount"
        problem={problem}
        keyboardType="decimal-pad"
        inputMode="decimal"
        editable={!busy}
        value={dots ? MASK : shown}
        accessibilityValue={dots ? { text: 'Amount hidden' } : undefined}
        onChangeText={(text) => {
          setMasked(false);
          const value = dots ? text.replaceAll('•', '') : text;
          // Commas go in only while typing at the end, so the caret never jumps.
          const atEnd =
            dots || value.startsWith(shown) || shown.startsWith(value);
          model.typeAmount(atEnd ? groupDigits(value) : value);
        }}
        onSubmitEditing={go}
      />
      <Chips
        label="Quick amount"
        on="sheet"
        options={[
          {
            id: 'all',
            label: `Everything, ${formatNaira(most)}`,
            disabled: busy,
          },
        ]}
        value={chosen === most ? 'all' : null}
        onChange={() => {
          setMasked(true);
          everything();
        }}
      />
      <View style={styles.facts}>
        <Pair label="To" first>
          {bankLabel(quote.destination)}
        </Pair>
        <Pair label="Bank transfer fee">
          {(summary ?? quote).feePaidBy === 'tipme' ? (
            'TipMe pays it'
          ) : (
            // The same for everyone, so it stays in sight while amounts are hidden.
            <Txt
              weight={700}
              color={t.sheetInk}
              style={{ fontFamily: MONEY_FONT[700] }}
            >
              {formatNaira(summary?.feeMinor ?? quote.feeMinor)}
            </Txt>
          )}
        </Pair>
        {summary && !wrong && (
          <Pair label="You get">
            <Money minor={summary.receiveMinor} />
          </Pair>
        )}
      </View>
      <SheetActs>
        <Button
          label={online ? 'Continue' : 'Continue when you’re back online'}
          full
          busy={busy}
          disabled={!online || wrong !== ''}
          onPress={go}
        />
      </SheetActs>
      <Soft>
        {`Next, we email you a code to confirm it’s you. ${whyLess(quote)}`}
      </Soft>
    </>
  );
}

const styles = StyleSheet.create({ facts: { marginTop: 14 } });
