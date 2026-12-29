import { AccessibilityInfo, Alert, StyleSheet, View } from 'react-native';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import type { WithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { arrivesLine, whenAt } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { CodeBoxes } from '~/account/code-boxes';
import { UnderCode, Wait } from '~/account/pieces';
import type { FlowPage } from '~/shell/flow';
import { Money } from '~/ui/money';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { moneyFace, Txt } from '~/ui/type';
import type { Sent } from './confirm';
import { AWAY, Lead, One, Wrong } from './page';
import { useNairaWords } from './parts';
import { PinDots } from './pin-dots';
import { useConfirm } from './use-confirm';
import { usePinSteps, WAIT_HOURS } from './use-pin-steps';

const HELP = '/dashboard/help';

/**
 * Setting the withdrawal PIN on the iPhone: the emailed code, the PIN, the PIN again, each a page that goes on
 * by itself once it is full. Also what stands in the amount's place while withdrawals are closed.
 */
export function usePinPages(pin: WithdrawalPin) {
  const steps = usePinSteps({
    pin,
    onSaved: () => {
      buzz.done();
      AccessibilityInfo.announceForAccessibility('PIN saved');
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
  const closed =
    gate === 'open'
      ? null
      : (leave: () => void) =>
          gate === 'wait' ? (
            <One
              icon="clock"
              title={`Withdrawals open ${whenAt(state?.withdrawalsFrom ?? new Date().toISOString()).replaceAll(' ', '\u00a0')}`}
              body={`We wait ${WAIT_HOURS} hours after a new PIN, to keep your money safe.`}
              foot={
                <View style={styles.foot}>
                  <Button full kind="purple" label="Done" onPress={leave} />
                  {notMe}
                </View>
              }
            />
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
    busy,
    /** What stands where the amount would be; null while withdrawals are open. */
    closed,
    /** Asking for the code failed, said where it was asked for. */
    problem: at ? '' : problem,
    back: () => {
      // Back at a full row of boxes or dots there would be nothing to do.
      if (at === 'again') return steps.chooseAgain();
      steps.setCode('');
      steps.clearChosen();
      steps.go(at === 'choose' ? 'code' : null);
    },
    /** From where the PIN is asked for: what a new one costs is said first. */
    forgot: () =>
      held
        ? Alert.alert('You can’t change your PIN yet', held)
        : Alert.alert(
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
          ),
  };
}

/** The last step before money moves: what arrives, where, and the PIN, whose fourth digit sends it. */
export function ConfirmPage({
  model,
  holder,
  needsPin,
  online,
  asking,
  problem,
  onClose,
  onSent,
  onPinRefused,
  onForgot,
}: {
  model: WithdrawModel;
  holder: string | null;
  needsPin: boolean;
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
  const send = useConfirm({
    model,
    needsPin,
    online,
    onClose,
    onSent,
    onPinRefused,
  });
  const { derived, busy } = model;
  if (!derived?.figures || derived.chosen === null) return null;
  const { figures, ready, chosen, state, firstNote } = derived;
  const parts = state.partsFor(chosen);
  const amount = naira(figures.receiveMinor);
  const wrong = send.problem || model.error || problem;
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
          ) : (
            <Button
              full
              kind="plain"
              label="Forgot PIN?"
              busy={asking}
              onPress={onForgot}
            />
          )}
        </View>
      }
    >
      <View style={styles.what}>
        <Txt
          color={t.ink}
          center
          maxFontSizeMultiplier={1.2}
          adjustsFontSizeToFit
          numberOfLines={1}
          style={[styles.figure, moneyFace(700)]}
        >
          <Money minor={figures.receiveMinor} weight={700} />
        </Txt>
        {ready && (
          <Txt kind="small" color={t.cardQuiet} center>
            {`to ${bankLabel(ready.destination)}`}
          </Txt>
        )}
        {holder && (
          <Txt kind="small" color={t.cardQuiet} center>
            {holder}
          </Txt>
        )}
      </View>
      {needsPin ? (
        <PinDots
          label="Withdrawal PIN"
          value={send.pin}
          onChange={send.setPin}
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
        {firstNote !== null && (
          <Txt kind="small" color={t.cardQuiet} center>
            {`${arrivesLine(true)}.`}
          </Txt>
        )}
        {parts > 1 && (
          <Txt kind="small" color={t.cardQuiet} center>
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
  what: { alignItems: 'center', gap: 1, marginTop: 24, marginBottom: 12 },
  notes: { gap: 1, marginTop: 6 },
  figure: { fontSize: 52, lineHeight: 62 },
});
