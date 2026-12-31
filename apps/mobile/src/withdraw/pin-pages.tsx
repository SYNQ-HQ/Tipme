import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Keyboard,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import { Ask } from '~/ui/ask';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import type { WithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { arrivesLine, whenAt } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { CodeBoxes } from '~/account/code-boxes';
import { UnderCode, Wait } from '~/account/pieces';
import type { FlowPage } from '~/shell/flow';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { Sent } from './confirm';
import { useFacePin } from './face-pin';
import type { AmountModel } from './model';
import { Arrives, AWAY, Lead, MIDDLE, One, Wrong } from './page';
import { useNairaWords } from './parts';
import { PinDots } from './pin-dots';
import { useConfirm } from './use-confirm';
import { usePinSteps, WAIT_HOURS } from './use-pin-steps';

const HELP = '/dashboard/help';
const ANDROID = Platform.OS === 'android';
/** Longer than a number pad takes to go. */
const PAD_OUT_MS = 400;
/** Under the phone's box the page would keep the pad's room until the box is gone. */
const padGone = () =>
  new Promise<void>((done) => {
    if (!ANDROID || !Keyboard.isVisible()) return done();
    const end = () => {
      heard.remove();
      clearTimeout(late);
      done();
    };
    const heard = Keyboard.addListener('keyboardDidHide', end);
    const late = setTimeout(end, PAD_OUT_MS);
    Keyboard.dismiss();
  });
/** An iPhone's: the page has slid in and what will arrive can be read before the phone looks. */
const PAGE_IN_MS = 600;

/**
 * Setting the withdrawal PIN: the emailed code, the PIN, the PIN again, each a page that goes on
 * by itself once it is full; then whether the phone may look instead. Also what stands in the amount's place while withdrawals are closed.
 */
export function usePinPages(pin: WithdrawalPin) {
  const face = useFacePin();
  /** On Android a finger or the PIN is chosen on our own page: not every phone's box offers the PIN. */
  const [typing, setTyping] = useState(false);
  const how = {
    /** The page is for typing the PIN. */
    typed: (needsPin: boolean) =>
      needsPin && !(ANDROID && face.ready && !typing),
    type: setTyping,
  };
  /** The PIN just saved, while the phone's own way is offered in its place. */
  const [offered, setOffered] = useState<string | null>(null);
  const steps = usePinSteps({
    pin,
    onSaved: (_open, saved) => {
      buzz.done();
      AccessibilityInfo.announceForAccessibility('PIN saved');
      // One they already use goes on with the new PIN.
      if (face.on) void face.took(saved);
      else if (face.name) setOffered(saved);
    },
    onNewCode: () => undefined,
  });
  const { step, gate, held, state } = pin;
  const { busy, problem } = steps;
  const at = step === 'forgot' ? null : step;
  // Under a page, nothing is wrong and nothing is on its way.
  const on = (page: typeof at) => (at === page ? problem : '');
  const pages: FlowPage[] = [];
  if (at)
    pages.push({
      key: 'pin-code',
      title: 'Check your email',
      small: true,
      held: busy,
      body: (
        <Screen offline={AWAY}>
          <Lead>Enter the code, then choose your PIN.</Lead>
          <CodeBoxes
            value={steps.code}
            busy={busy && at === 'code'}
            onChange={(digits) => {
              steps.setCode(digits);
              if (digits.length === 6) steps.codeGiven(digits);
            }}
          />
          <UnderCode
            problem={on('code')}
            busy={busy && at === 'code'}
            onAgain={() => void steps.sendCode()}
          />
        </Screen>
      ),
    });
  if (at === 'choose' || at === 'again')
    pages.push({
      key: 'pin-new',
      title: 'Choose a PIN',
      small: true,
      body: (
        <Screen offline={AWAY}>
          <Lead>You’ll enter it each time you withdraw.</Lead>
          <PinDots
            label="New PIN"
            value={steps.chosen}
            onChange={steps.setChosen}
            onFull={(digits) => {
              if (!steps.pinChosen(digits)) steps.clearChosen();
            }}
            problem={on('choose')}
            refused={false}
          />
        </Screen>
      ),
    });
  if (at === 'again')
    pages.push({
      key: 'pin-again',
      title: 'Enter it again',
      small: true,
      held: busy,
      body: (
        <Screen offline={AWAY}>
          <Lead>To be sure you typed the one you meant.</Lead>
          <PinDots
            label="Repeat your PIN"
            value={steps.again}
            onChange={steps.setAgain}
            onFull={steps.pinRepeated}
            problem={problem}
            busy={busy}
          />
          {busy && <Wait label="Saving your PIN" />}
        </Screen>
      ),
    });

  if (offered !== null && face.name)
    pages.push({
      key: 'pin-face',
      title: 'Withdrawal PIN',
      small: true,
      // The PIN is saved: there is nothing to go back to.
      held: true,
      body: (
        <One
          icon={face.icon}
          title={`Use ${face.name} to withdraw?`}
          body={`Your PIN still works if ${face.name} doesn’t.`}
          foot={
            <View style={styles.foot}>
              <Button
                full
                kind="purple"
                label={`Use ${face.name}`}
                onPress={() =>
                  void face.turnOn(offered).then((on) => {
                    if (!on) return;
                    buzz.done();
                    setOffered(null);
                  })
                }
              />
              <Button
                full
                kind="plain"
                label="Use PIN only"
                onPress={() => setOffered(null)}
              />
            </View>
          }
        />
      ),
    });

  const email = held ? undefined : (
    <Button
      full
      kind="purple"
      label="Email me a code"
      busy={busy}
      onPress={() => void steps.sendCode()}
    />
  );
  const notMe = <Button full kind="plain" label="This wasn’t me" href={HELP} />;
  /** From where the PIN is asked for: what a new one costs is said first. */
  const forgot = () =>
    held
      ? Ask.alert('You can’t change your PIN yet', held)
      : Ask.alert(
          'Set a new PIN?',
          `We’ll email you a code. After that, withdrawals wait ${WAIT_HOURS} hours.`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Email me a code',
              isPreferred: true,
              onPress: () => void steps.sendCode(),
            },
          ],
        );
  const closed =
    gate === 'open'
      ? null
      : (
          leave: () => void,
          /** In Security: a new one can be changed again. */ again = false,
        ) =>
          gate === 'wait' ? (
            <One
              icon="clock"
              title={`Withdrawals open ${whenAt(state?.withdrawalsFrom ?? new Date().toISOString()).replaceAll(' ', '\u00a0')}`}
              body={`We wait ${WAIT_HOURS} hours after a new PIN, to keep your money safe.`}
              foot={
                <View style={styles.foot}>
                  <Button full kind="purple" label="Done" onPress={leave} />
                  {again && !held && (
                    <Button
                      full
                      kind="plain"
                      label="Change it again"
                      busy={busy}
                      onPress={forgot}
                    />
                  )}
                  {notMe}
                </View>
              }
            >
              <Wrong quiet={held}>{at ? '' : problem}</Wrong>
            </One>
          ) : (
            <One
              icon="lock"
              title={
                gate === 'lock'
                  ? 'Withdrawals are locked'
                  : 'Set a withdrawal PIN'
              }
              body={
                gate === 'lock'
                  ? 'Too many wrong PINs. Set a new one with a code from your email.'
                  : 'You’ll enter it each time you withdraw. A code goes to your email first.'
              }
              foot={
                <View style={styles.foot}>
                  {email}
                  {gate === 'lock' && notMe}
                </View>
              }
            >
              <Wrong quiet={held}>{at ? '' : problem}</Wrong>
            </One>
          );

  return {
    pages,
    how,
    busy,
    /** What stands where the amount would be; null while withdrawals are open. */
    closed,
    /** Asking for the code failed, said where it was asked for. */
    problem: at ? '' : problem,
    back: () => {
      if (offered !== null) return setOffered(null);
      // Back at a full row of boxes or dots there would be nothing to do.
      if (at === 'again') return steps.chooseAgain();
      steps.setCode('');
      steps.clearChosen();
      steps.go(at === 'choose' ? 'code' : null);
    },
    forgot,
  };
}

/**
 * The last step before money moves: what arrives, where, and the PIN, whose fourth digit sends it. On Android with a
 * finger to use, that or the PIN is chosen first, and no empty PIN stands behind the phone's box.
 */
export function ConfirmPage({
  model,
  holder,
  needsPin,
  how,
  online,
  asking,
  problem,
  onClose,
  onSent,
  onPinRefused,
  onForgot,
}: {
  model: AmountModel;
  holder: string | null;
  needsPin: boolean;
  how: ReturnType<typeof usePinPages>['how'];
  online: boolean;
  /** A code for a new PIN is being asked for. */
  asking: boolean;
  /** Why no code came. */
  problem: string;
  onClose: () => void;
  onSent: (result: Sent) => void;
  onPinRefused: () => void;
  onForgot: () => void;
}) {
  const t = useTheme();
  const naira = useNairaWords();
  const face = useFacePin();
  /** What the phone had kept is an old PIN. */
  const [changed, setChanged] = useState(false);
  /** The phone let go of the PIN it had: a finger was added, say. */
  const [gone, setGone] = useState(false);
  const typed = how.typed(needsPin);
  const send = useConfirm({
    model,
    needsPin,
    online,
    onClose,
    onSent,
    onPinRefused,
    onTaken: (pin) => void face.took(pin),
  });
  const { derived, busy } = model;
  const amount = derived?.figures ? naira(derived.figures.receiveMinor) : null;
  const here = useRef(true);
  const looking = useRef(false);
  const look = async () => {
    if (looking.current || !online || busy) return;
    looking.current = true;
    setChanged(false);
    if (ANDROID) {
      send.setPin('');
      how.type(false);
      await padGone();
    }
    const read = await face.read(
      amount ? `Withdraw ${amount}` : 'Withdraw',
      derived?.ready ? `to ${bankLabel(derived.ready.destination)}` : undefined,
    );
    looking.current = false;
    // Gone back meanwhile: they are not sending it.
    if (!here.current) return;
    if (read === 'gone') setGone(true);
    if (read === 'type') how.type(true);
    if (typeof read === 'string') return;
    await send.submit(read.pin, () => {
      void face.lost();
      setChanged(true);
    });
    send.empty();
  };
  const first = useEffectEvent(() => {
    if (needsPin && face.ready) void look();
  });
  useEffect(() => {
    here.current = true;
    const timer = ANDROID ? undefined : setTimeout(() => first(), PAGE_IN_MS);
    return () => {
      here.current = false;
      clearTimeout(timer);
    };
  }, []);
  if (!derived?.figures || derived.chosen === null) return null;
  const { figures, ready, chosen, state, firstNote } = derived;
  const parts = state.partsFor(chosen);
  const wrong =
    send.problem ||
    (changed ? 'Your PIN has changed. Enter the new one.' : '') ||
    model.error ||
    problem;
  return (
    <Screen
      testID="withdraw-confirm"
      offline={AWAY}
      foot={
        <View style={styles.foot}>
          <Txt kind="tiny" color={t.cardQuiet} center>
            You can’t cancel a withdrawal once it’s sent.
          </Txt>
          {!needsPin ? (
            <Button
              full
              kind="purple"
              label={amount ? `Withdraw ${amount}` : 'Withdraw'}
              busy={busy}
              disabled={!online}
              onPress={() => void send.submit()}
            />
          ) : busy ? (
            <View style={styles.sending}>
              <Wait label="Sending" />
            </View>
          ) : !typed ? (
            <>
              <Button
                full
                kind="purple"
                icon={face.icon}
                label={`Use ${face.name}`}
                disabled={!online}
                onPress={() => void look()}
              />
              <Button
                full
                kind="plain"
                label="Use PIN"
                onPress={() => how.type(true)}
              />
            </>
          ) : (
            <>
              {face.ready && (
                <Button
                  full
                  kind="plain"
                  label={`Use ${face.name}`}
                  onPress={() => void look()}
                />
              )}
              <Button
                full
                kind="plain"
                label="Forgot PIN?"
                busy={asking}
                onPress={onForgot}
              />
            </>
          )}
        </View>
      }
    >
      <Arrives
        minor={figures.receiveMinor}
        lines={[
          ...(ready ? [`to ${bankLabel(ready.destination)}`] : []),
          ...(holder ? [holder] : []),
        ]}
      />
      {typed ? (
        <PinDots
          label="Withdrawal PIN"
          value={send.pin}
          onChange={(digits) => {
            setChanged(false);
            send.setPin(digits);
          }}
          onFull={(digits) =>
            online ? void send.submit(digits).then(send.empty) : send.empty()
          }
          problem={wrong}
          busy={busy || asking}
        />
      ) : (
        <Wrong>{wrong}</Wrong>
      )}
      {/* Under the dots, which must be in sight over the number pad however large the words are. */}
      <View style={styles.notes}>
        {ANDROID && gone && face.Name && (
          <Txt kind="small" color={t.cardQuiet}>
            {`Enter your PIN this time. ${face.Name} works after that.`}
          </Txt>
        )}
        {firstNote !== null && (
          <Txt kind="small" color={t.cardQuiet} center={MIDDLE}>
            {`${arrivesLine(true)}.`}
          </Txt>
        )}
        {parts > 1 && (
          <Txt kind="small" color={t.cardQuiet} center={MIDDLE}>
            {WITHDRAW_SPLIT_COPY.mayArrive(parts)}
          </Txt>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  foot: { gap: 8 },
  sending: { minHeight: 50 },
  notes: { gap: 1, marginTop: 6 },
});
