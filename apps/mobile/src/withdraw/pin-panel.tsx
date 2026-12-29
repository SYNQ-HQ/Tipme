import { useEffect, useRef } from 'react';
import { WITHDRAWAL_PIN_TRIES } from '@tipme/contracts';
import type { WithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { whenAt } from '@/lib/redesign-withdraw';
import type { InputHandle } from '~/ui/field';
import { Problem, Slip } from '~/ui/parts';
import { Button } from '~/ui/press';
import { say } from '~/ui/toast';
import { readFrom, type TextHandle } from '~/ui/type';
import { DigitsField } from './digits-field';
import { Acts, GoButton, Heading, Quiet } from './parts';
import { usePinSteps, WAIT_HOURS } from './use-pin-steps';

const HELP = '/dashboard/help';

/**
 * Setting the withdrawal PIN, where the amount would be: why, the emailed code, the PIN, the PIN again.
 * Also the lock after five wrong tries, and the wait after a new one (withdraw-pin.tsx on the website).
 */
export function PinPanel({
  pin,
  onSaved,
}: {
  pin: WithdrawalPin;
  /** Saved; `true` when withdrawals are open now. */
  onSaved: (open: boolean) => void;
}) {
  const { step, gate, state } = pin;
  const input = useRef<InputHandle>(null);
  const given = usePinSteps({
    pin,
    onSaved,
    onNewCode: () => say('We’ve sent a new code.'),
    onRefused: () => input.current?.focus(),
  });
  const { problem, busy, go, sendCode } = given;
  const heading = useRef<TextHandle>(null);
  const view = step ?? gate;
  // Each step's own field takes the keyboard as it appears; a step without one is read from its heading.
  // Not on the first draw: the page has only just opened.
  const seen = useRef(step === null ? view : '');
  useEffect(() => {
    if (seen.current !== view) {
      if (input.current) input.current.focus();
      else readFrom(heading.current);
    }
    seen.current = view;
  }, [view]);

  const email = pin.held ? (
    <Slip>{pin.held}</Slip>
  ) : (
    <>
      <Problem>{problem}</Problem>
      <Button
        full
        label="Email me a code"
        busy={busy}
        onPress={() => void sendCode()}
      />
    </>
  );
  const notMe = <GoButton label="This wasn’t me" href={HELP} />;

  if (view === 'intro')
    return (
      <>
        <Heading ref={heading}>Set a withdrawal PIN</Heading>
        <Quiet>
          You’ll enter this 4-digit PIN each time you withdraw. First we’ll
          email you a code to check it’s you.
        </Quiet>
        <Acts>{email}</Acts>
      </>
    );
  if (view === 'forgot')
    return (
      <>
        <Heading ref={heading}>Set a new PIN</Heading>
        <Quiet>
          {`We’ll email you a code to check it’s you. After you set a new PIN, withdrawals wait ${WAIT_HOURS} hours.`}
        </Quiet>
        <Acts>
          {email}
          <Button
            full
            kind="quiet"
            label="Keep my PIN"
            onPress={() => go(null)}
          />
        </Acts>
      </>
    );
  if (view === 'lock')
    return (
      <>
        <Heading ref={heading}>Withdrawals are locked</Heading>
        <Quiet>
          {`The wrong PIN was entered ${WITHDRAWAL_PIN_TRIES} times. Your balance is safe. Set a new PIN to withdraw again.`}
        </Quiet>
        <Acts>
          {email}
          {notMe}
        </Acts>
      </>
    );
  if (view === 'wait')
    return (
      <>
        <Heading ref={heading}>
          {`Withdrawals open ${whenAt(state?.withdrawalsFrom ?? new Date().toISOString())}`}
        </Heading>
        <Quiet>
          {`You set a new PIN, so withdrawals wait ${WAIT_HOURS} hours. This protects your money if someone else changed it.`}
        </Quiet>
        <Acts>{notMe}</Acts>
      </>
    );
  if (view === 'code')
    return (
      <>
        <Heading ref={heading}>Check your email</Heading>
        <Quiet>
          We’ve sent a code to your email. Enter it to set your PIN.
        </Quiet>
        <DigitsField
          key="code"
          ref={input}
          label="6-digit code"
          length={6}
          value={given.code}
          onChange={given.setCode}
          onSubmit={() => given.codeGiven()}
          problem={problem}
        />
        <Acts>
          <Button
            full
            label="Continue"
            busy={busy}
            onPress={() => given.codeGiven()}
          />
          <Button
            full
            kind="quiet"
            label="New code"
            disabled={busy}
            onPress={() => void sendCode()}
          />
        </Acts>
      </>
    );
  if (view === 'choose')
    return (
      <>
        <Heading ref={heading}>Choose your PIN</Heading>
        <Quiet>
          Pick 4 digits that are hard to guess. Don’t use your bank card PIN.
        </Quiet>
        <DigitsField
          key="choose"
          ref={input}
          label="New PIN"
          length={4}
          secret
          value={given.chosen}
          onChange={given.setChosen}
          onSubmit={() => given.pinChosen()}
          problem={problem}
        />
        <Acts>
          <Button full label="Continue" onPress={() => given.pinChosen()} />
        </Acts>
      </>
    );
  return (
    <>
      <Heading ref={heading}>Enter it again</Heading>
      <Quiet>This makes sure you typed the PIN you meant.</Quiet>
      <DigitsField
        key="again"
        ref={input}
        label="Repeat your PIN"
        length={4}
        secret
        value={given.again}
        onChange={given.setAgain}
        onSubmit={() => given.pinRepeated()}
        problem={problem}
      />
      <Acts>
        <Button
          full
          label="Save PIN"
          busy={busy}
          onPress={() => given.pinRepeated()}
        />
        <Button
          full
          kind="quiet"
          label="Choose a different PIN"
          disabled={busy}
          onPress={given.chooseAgain}
        />
      </Acts>
    </>
  );
}
