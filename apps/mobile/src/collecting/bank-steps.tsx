import { useEffect, useEffectEvent, useRef } from 'react';
import { Keyboard, Platform } from 'react-native';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { CodeBoxes } from '~/account/code-boxes';
import { UnderCode } from '~/account/pieces';
import { usePad } from '~/pad/room';
import { ListField, ListRow, Section, type InputHandle } from '~/ui/list';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { NUMBER } from '~/withdraw/bank-pages';
import { Ended, Lead, MIDDLE, One } from '~/withdraw/page';
import { useReadOut } from '~/withdraw/parts';
import { digitsOf, type useCollectBank } from '~/withdraw/use-bank-steps';

// The bank they move with, a page at a time (the board, batch 51). What is asked, sent and refused is
// withdraw/use-bank-steps.ts's.

type Given = ReturnType<typeof useCollectBank>;
const NAME = {
  autoCapitalize: 'words',
  autoCorrect: false,
  maxLength: 60,
} as const;

/** Their name as their bank has it, which bank, and the number. */
export function BankDetails({
  given,
  bankName,
  onBank,
}: {
  given: Given;
  bankName: string;
  onBank: () => void;
}) {
  const { wrong, error, refused } = given;
  const busy = given.step.kind === 'looking';
  const first = useRef<InputHandle>(null);
  const last = useRef<InputHandle>(null);
  const number = useRef<InputHandle>(null);
  // The first one marked takes the keyboard.
  const marked = useEffectEvent(() => {
    const field = wrong.first
      ? first
      : wrong.last
        ? last
        : wrong.number && !wrong.bank
          ? number
          : null;
    field?.current?.focus();
  });
  useEffect(() => {
    if (refused > 0) marked();
  }, [refused]);
  const at = wrong.bank ?? wrong.number ?? (error || undefined);
  return (
    <Screen
      foot={
        <Button
          full
          kind="purple"
          label="Continue"
          busy={busy}
          onPress={() => void given.lookUp()}
        />
      }
    >
      <Section
        foot={wrong.first ?? wrong.last ?? COLLECT_COPY.nameHint}
        bad={Boolean(wrong.first ?? wrong.last)}
      >
        <ListField
          {...NAME}
          ref={first}
          label="First name"
          wrong={Boolean(wrong.first)}
          autoComplete="given-name"
          textContentType="givenName"
          value={given.first}
          editable={!busy}
          onChangeText={given.setFirst}
        />
        <ListField
          {...NAME}
          ref={last}
          label="Last name"
          wrong={Boolean(wrong.last)}
          autoComplete="family-name"
          textContentType="familyName"
          value={given.last}
          editable={!busy}
          onChangeText={given.setLast}
        />
      </Section>
      <Section foot={at ?? COLLECT_COPY.withdrawOwnName} bad={Boolean(at)}>
        <ListRow
          title="Bank"
          value={bankName || 'Choose'}
          role="button"
          disabled={busy}
          onPress={onBank}
        />
        <ListField
          {...NUMBER}
          right
          ref={number}
          wrong={Boolean(wrong.number)}
          value={given.accountNumber}
          editable={!busy}
          onChangeText={(text) =>
            given.setAccountNumber(digitsOf(text).slice(0, 10))
          }
        />
      </Section>
    </Screen>
  );
}

/** The name the bank has for that number: theirs, or not. */
export function IsThisYou({
  given,
  name,
  account,
  busy,
}: {
  given: Given;
  name: string;
  /** "Kuda ••6789" */
  account: string;
  busy: boolean;
}) {
  const question = COLLECT_COPY.nameConfirm(name);
  const t = useTheme();
  useReadOut(question);
  return (
    <One
      icon="bank"
      title={question}
      body={account}
      offline={false}
      foot={
        <>
          <Button
            full
            kind="purple"
            label="Confirm"
            busy={busy}
            onPress={() => void given.sendCode(name)}
          />
          <Button
            full
            kind="plain"
            label="Change"
            disabled={busy}
            onPress={given.toDetails}
          />
        </>
      }
    >
      {given.error ? (
        <Txt
          kind="small"
          color={t.bad}
          center={MIDDLE}
          accessibilityLiveRegion="assertive"
        >
          {given.error}
        </Txt>
      ) : null}
    </One>
  );
}

export const AnotherName = ({
  name,
  onAgain,
}: {
  name: string;
  onAgain: () => void;
}) => (
  <Screen
    offline={false}
    foot={
      <Button
        full
        kind="purple"
        label="Try another account"
        onPress={onAgain}
      />
    }
  >
    <Ended
      icon="x"
      tone="bad"
      title="This account is in another name"
      body={`It says ${name}. Use a bank account in your own name.`}
    />
  </Screen>
);

/** The code from their email. What it does can't be undone, so the last digit sends nothing: they press. */
export function CodePage({
  given,
  name,
  moves,
  busy,
}: {
  given: Given;
  name: string;
  /** This takes up the offer, and isn't only another bank. */
  moves: boolean;
  busy: boolean;
}) {
  const t = useTheme();
  const bubble = usePad() && Platform.OS === 'ios';
  return (
    <Screen
      foot={
        <>
          {moves && (
            <Txt kind="small" color={t.cardQuiet}>
              From then on, TipMe collects your new tips. It’s a one-way change.
            </Txt>
          )}
          <Button
            full
            kind="purple"
            label={moves ? 'Add bank and finish' : 'Add bank account'}
            busy={given.step.kind === 'adding'}
            disabled={given.step.kind === 'sending'}
            onPress={() => void given.add(name)}
          />
        </>
      }
    >
      <Lead>
        We’ve sent a code to your email. Enter it to add your bank details.
      </Lead>
      <CodeBoxes
        value={given.code}
        busy={busy}
        onChange={(digits) => {
          given.setCode(digits);
          // An iPad's number pad is a bubble, and the first press outside it only closes it.
          if (bubble && digits.length === 6) Keyboard.dismiss();
        }}
      />
      <UnderCode
        problem={given.wrong.code ?? ''}
        busy={busy}
        onAgain={() => void given.sendCode(name)}
      />
    </Screen>
  );
}
