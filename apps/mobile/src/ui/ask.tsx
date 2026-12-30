import {
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
} from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type Alert,
  type AlertButton,
} from 'react-native';
import {
  KeyboardAvoidingView,
  KeyboardProvider,
} from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  FadeIn,
  Keyframe,
  useReducedMotion,
} from 'react-native-reanimated';
import { Press } from './press';
import { RADIUS, TAP, useTheme } from './theme';
import { FONT, Txt } from './type';

type Said = Parameters<typeof Alert.alert>;
type Prompted = Parameters<typeof Alert.prompt>;
interface Question {
  key: number;
  title: string;
  words?: string;
  buttons: readonly AlertButton[];
  /** Going back, or a touch outside, leaves it. */
  leaves: boolean;
  /** Something is typed into it; what is there to begin with. */
  typed?: string;
}

/** The ones that wait to be answered, one after the other. */
let asked: readonly Question[] = [];
let count = 0;
const listeners = new Set<() => void>();
const tell = (next: readonly Question[]) => {
  asked = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const put = (question: Omit<Question, 'key'>) => {
  count += 1;
  tell([...asked, { ...question, key: count }]);
};
const OK: readonly AlertButton[] = [{ text: 'OK' }];
const some = (buttons: readonly AlertButton[] | null | undefined) =>
  buttons?.length ? buttons : OK;

/**
 * A question in the middle of the screen, as Google draws one, in TipMe's colours: Android's own would come up
 * in the phone's. Asked the way React Native asks (Alert), so both phones' screens say it once.
 */
export const Ask = {
  alert: (...[title, words, buttons, options]: Said): void =>
    put({
      title: title ?? '',
      words: words ?? undefined,
      buttons: some(buttons),
      leaves: options?.cancelable ?? true,
    }),
  prompt: (...[title, words, then, , typed = '']: Prompted): void =>
    put({
      title: title ?? '',
      words: words ?? undefined,
      buttons:
        typeof then === 'function'
          ? [
              { text: 'Cancel', style: 'cancel' },
              { text: 'OK', onPress: then },
            ]
          : some(then),
      leaves: true,
      typed,
    }),
  /** Something that can't be taken back. An iPhone asks by its row; here it is a question like any other. */
  sure: (
    _row: ComponentRef<typeof View> | null,
    { words, yes }: { words: string; yes: string },
    then: () => void,
  ): void =>
    Ask.alert(`${yes}?`, words, [
      { text: 'Cancel', style: 'cancel' },
      { text: yes, style: 'destructive', onPress: then },
    ]),
};

/** Where they are asked: once, around the whole app. */
export function Asks() {
  const now = useSyncExternalStore(subscribe, () => asked)[0];
  return now ? <Asked key={now.key} question={now} /> : null;
}

const ARRIVES = new Keyframe({
  from: { opacity: 0, transform: [{ scale: 0.92 }] },
  to: {
    opacity: 1,
    transform: [{ scale: 1 }],
    easing: Easing.bezier(0.05, 0.7, 0.1, 1),
  },
}).duration(240);

function Asked({ question }: { question: Question }) {
  const { key, title, words, buttons, leaves } = question;
  const t = useTheme();
  const still = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const [typed, setTyped] = useState(question.typed ?? '');
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const answer = (button?: AlertButton) => {
    // Away first: the answer may ask the next one.
    tell(asked.filter((one) => one.key !== key));
    const said = button?.onPress as ((typed?: string) => void) | undefined;
    said?.(question.typed === undefined ? undefined : typed);
  };
  const no = buttons.find((one) => one.style === 'cancel');
  const leave = () => {
    if (leaves) answer(no ?? (buttons.length === 1 ? buttons[0] : undefined));
  };
  // The way out first, as Android has it.
  const order = no ? [no, ...buttons.filter((one) => one !== no)] : buttons;
  return (
    <Modal
      transparent
      visible
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      supportedOrientations={['portrait', 'landscape']}
      onShow={() => {
        if (question.typed !== undefined) field.current?.focus();
      }}
      onRequestClose={leave}
    >
      <KeyboardProvider>
        <KeyboardAvoidingView behavior="padding" style={styles.all}>
          <Animated.View
            entering={FadeIn.duration(150)}
            style={[StyleSheet.absoluteFill, styles.dim]}
          >
            <Pressable
              style={styles.fill}
              onPress={leave}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
          </Animated.View>
          <Animated.View
            testID="question"
            accessibilityViewIsModal
            entering={still ? FadeIn.duration(150) : ARRIVES}
            style={[
              styles.box,
              {
                backgroundColor: t.high,
                width: Math.min(312, width - 48),
                maxHeight: height * 0.8,
              },
            ]}
          >
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              style={styles.scroll}
            >
              <Txt
                kind="lead"
                accessibilityRole="header"
                maxFontSizeMultiplier={1.25}
              >
                {title}
              </Txt>
              {words ? (
                <Txt
                  kind="small"
                  color={t.cardQuiet}
                  maxFontSizeMultiplier={1.5}
                  style={styles.words}
                >
                  {words}
                </Txt>
              ) : null}
              {question.typed !== undefined && (
                <TextInput
                  ref={field}
                  accessibilityLabel={title}
                  value={typed}
                  onChangeText={setTyped}
                  selectionColor={`${t.link}66`}
                  cursorColor={t.link}
                  maxFontSizeMultiplier={1.5}
                  autoCorrect={false}
                  style={[styles.typed, { color: t.ink, borderColor: t.link }]}
                />
              )}
            </ScrollView>
            <View style={styles.acts}>
              {order.map((button) => {
                const ink = button.style === 'destructive' ? t.bad : t.link;
                return (
                  <Press
                    key={button.text}
                    accessibilityLabel={button.text}
                    ripple={ink}
                    onPress={() => answer(button)}
                    style={styles.act}
                  >
                    <Txt
                      kind="card"
                      color={ink}
                      maxFontSizeMultiplier={1.4}
                      center
                    >
                      {button.text}
                    </Txt>
                  </Press>
                );
              })}
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </KeyboardProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  all: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dim: { backgroundColor: '#00000052' },
  box: {
    borderRadius: RADIUS.sheet,
    paddingTop: 24,
    paddingHorizontal: 24,
    paddingBottom: 16,
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  words: { marginTop: 16 },
  typed: {
    marginTop: 16,
    minHeight: 56,
    borderWidth: 2,
    borderRadius: RADIUS.field,
    paddingHorizontal: 14,
    fontFamily: FONT[600],
    fontSize: 16,
  },
  acts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    columnGap: 8,
    marginTop: 20,
    marginRight: -8,
  },
  act: {
    minHeight: TAP,
    minWidth: TAP,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
  },
});
