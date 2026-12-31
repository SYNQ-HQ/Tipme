import { useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import type { FlowPage } from '~/shell/flow';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Lead, One } from '~/withdraw/page';
import { PinDots } from '~/withdraw/pin-dots';
import { faceWay } from './face-way';
import {
  faceOn,
  isEasyAppPin,
  lockOff,
  lockWith,
  tryPin,
  useLock,
  wrongWords,
} from './lock';

type Doing = 'set' | 'change' | 'off';
type Step = 'now' | 'new' | 'again' | 'face';

/**
 * Setting the app's own PIN, another one, or none (the board, batch 48): each a page that goes on by itself once it
 * is full. Whoever changes it or takes it off has to know the one there is.
 */
export function useLockPages() {
  const lock = useLock();
  const [doing, setDoing] = useState<Doing | null>(null);
  const [step, setStep] = useState<Step>('new');
  const [digits, setDigits] = useState('');
  const [chosen, setChosen] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  /** Once there is a PIN. */
  const [then, setThen] = useState<(() => void) | undefined>();
  const way = faceWay();

  const to = (next: Step) => {
    setDigits('');
    setProblem('');
    setStep(next);
  };
  const wrong = (words: string) => {
    setDigits('');
    setProblem(words);
  };
  const end = () => setDoing(null);
  const set = () => {
    end();
    then?.();
  };
  const now = async (pin: string) => {
    setBusy(true);
    const said = await tryPin(pin);
    setBusy(false);
    if (said === 'right') {
      if (doing !== 'off') return to('new');
      lockOff();
      return end();
    }
    // None left: the locked page is over this one, and says what helps.
    if (said === 'gone' || said === 0) return end();
    wrong(wrongWords(said));
  };
  const again = async (pin: string) => {
    if (pin !== chosen)
      return wrong('That’s not the same PIN. Enter it again.');
    setBusy(true);
    const kept = await lockWith(pin);
    setBusy(false);
    if (!kept) return wrong('We couldn’t save it. Please try again.');
    buzz.done();
    AccessibilityInfo.announceForAccessibility('App PIN saved');
    if (way && lock.face === 'off' && doing === 'set') to('face');
    else set();
  };
  const dots = (label: string, onFull: (pin: string) => void, bad: boolean) => (
    <PinDots
      label={label}
      length={6}
      value={digits}
      onChange={(typed) => {
        setDigits(typed);
        if (typed) setProblem('');
      }}
      onFull={onFull}
      problem={problem}
      refused={bad}
      busy={busy}
    />
  );

  const pages: FlowPage[] = [];
  if (doing && doing !== 'set')
    pages.push({
      key: 'lock-now',
      title: 'Enter your app PIN',
      small: true,
      held: busy,
      body: (
        <Screen offline={false}>
          <Lead>
            {doing === 'off'
              ? 'Then TipMe opens without it.'
              : 'Then choose a new one.'}
          </Lead>
          {step === 'now' &&
            dots('Current app PIN', (pin) => void now(pin), true)}
        </Screen>
      ),
    });
  if (doing && step !== 'now')
    pages.push({
      key: 'lock-new',
      title: 'Choose an app PIN',
      small: true,
      body: (
        <Screen offline={false}>
          <Lead>6 digits. Not your withdrawal PIN.</Lead>
          {step === 'new' &&
            dots(
              'New app PIN',
              (pin) => {
                if (isEasyAppPin(pin))
                  return wrong('That PIN is too easy to guess. Try another.');
                setChosen(pin);
                to('again');
              },
              false,
            )}
        </Screen>
      ),
    });
  if (doing && (step === 'again' || step === 'face'))
    pages.push({
      key: 'lock-again',
      title: 'Enter it again',
      small: true,
      held: busy,
      body: (
        <Screen offline={false}>
          <Lead>To be sure you typed the one you meant.</Lead>
          {step === 'again' &&
            dots('Repeat your app PIN', (pin) => void again(pin), true)}
        </Screen>
      ),
    });
  if (doing && step === 'face' && way)
    pages.push({
      key: 'lock-face',
      title: 'App lock',
      small: true,
      // The PIN is saved: there is nothing to go back to.
      held: true,
      body: (
        <One
          icon={way.icon}
          title={`Open TipMe with ${way.name} too?`}
          body="Your PIN always works as well."
          offline={false}
          foot={
            <View style={styles.foot}>
              <Button
                full
                kind="purple"
                label={`Use ${way.name}`}
                onPress={() =>
                  void faceOn('Unlock TipMe').then((on) => {
                    if (!on) return;
                    buzz.done();
                    set();
                  })
                }
              />
              <Button full kind="plain" label="Use PIN only" onPress={set} />
            </View>
          }
        />
      ),
    });

  return {
    pages,
    busy,
    start: (what: Doing, after?: () => void) => {
      setDoing(what);
      setThen(() => after);
      to(what === 'set' ? 'new' : 'now');
    },
    back: () => {
      if (step === 'face') return set();
      if (step === 'again') return to('new');
      end();
    },
  };
}

const styles = StyleSheet.create({ foot: { gap: 8 } });
