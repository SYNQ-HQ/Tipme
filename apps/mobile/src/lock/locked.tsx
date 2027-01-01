import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AppState,
  BackHandler,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Keys, KeysContext, type KeyField } from '~/pad/keys';
import { usePad } from '~/pad/room';
import { endVisit } from '~/shell/end-visit';
import { Wordmark } from '~/ui/avatar';
import { InFlow } from '~/ui/bar';
import { Alone } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { afterPad, padGone } from '~/ui/pad-gone';
import { Wrong } from '~/withdraw/page';
import { PinDots } from '~/withdraw/pin-dots';
import { useKeysAsked } from './ask-keys';
import { keptCode, LockedCode } from './code';
import { Cover } from './cover';
import { faceWay, LOOKS_BY_ITSELF } from './face-way';
import { openUp, TRIES, tryFace, tryPin, useLock, wrongWords } from './lock';

const WHY = 'Unlock TipMe';
/** The locked page can be seen before the phone looks. */
const SEEN_MS = 350;

/**
 * TipMe locked (the board, batch 48): their face or finger, or the PIN, which always works. While another app is
 * in front, only the logo.
 */
export function Locked({ onOut }: { onOut: () => void }) {
  const lock = useLock();
  const [code] = useState(keptCode);
  const [showing, setShowing] = useState(false);
  const [forgot, setForgot] = useState(false);
  /** The phone can't tell a right PIN from a wrong one any more. */
  const [lost, setLost] = useState(false);
  const [typing, setTyping] = useState(false);
  // It can be set up, or taken away, while TipMe stays open.
  const way = faceWay();
  const either = lock.face === 'on' && way !== null;
  const looking = useRef(false);
  const look = async () => {
    if (looking.current) return;
    looking.current = true;
    await padGone();
    const read = await tryFace(WHY);
    looking.current = false;
    if (read === 'right') openUp();
    else if (read === 'type') setTyping(true);
  };
  const [front, setFront] = useState(false);
  const locked = lock.is === 'locked';
  const many = lock.wrong >= TRIES;
  const first = useEffectEvent(() => {
    if (either && !many && AppState.currentState !== 'background') void look();
  });
  useEffect(() => {
    if (!LOOKS_BY_ITSELF || !locked) return;
    const timer = setTimeout(() => first(), SEEN_MS);
    return () => clearTimeout(timer);
  }, [locked]);
  const back = () => {
    if (showing) setShowing(false);
    else if (forgot) setForgot(false);
    else if (typing && either) setTyping(false);
    else BackHandler.exitApp();
  };
  // Its number pad comes once the phone has put the page in front.
  const step = useMemo(() => ({ open: front, away: () => undefined }), [front]);
  const show = code && (
    <Button
      full
      kind="plain"
      label="Show my QR"
      onPress={() => setShowing(true)}
    />
  );
  const face = way && (
    <Button
      full
      kind={typing ? 'plain' : 'purple'}
      icon={typing ? undefined : way.icon}
      label={`Use ${way.name}`}
      onPress={() => void look()}
    />
  );
  return (
    <Cover
      onBack={back}
      onShown={() => setFront(true)}
      white={locked && showing && code !== null}
    >
      <InFlow value={step}>
        {!locked ? (
          <Page testID="app-shade" middle />
        ) : showing && code ? (
          <View testID="app-locked" style={styles.fill}>
            <LockedCode code={code} onClose={() => setShowing(false)} />
          </View>
        ) : many || forgot || lost ? (
          <Again
            many={many}
            onBack={many || lost ? undefined : () => setForgot(false)}
            onOut={onOut}
          />
        ) : either && !typing ? (
          <Page
            testID="app-locked"
            middle
            title="TipMe is locked"
            foot={
              <>
                {face}
                <Button
                  full
                  kind="quiet"
                  label="Use PIN"
                  onPress={() => setTyping(true)}
                />
                {show}
              </>
            }
          />
        ) : (
          <Type
            front={front}
            waits={lock.face === 'waits' ? (way?.Name ?? null) : null}
            onLost={() => setLost(true)}
          >
            {either && <Beside>{face}</Beside>}
            <Beside>
              <Button
                full
                kind="plain"
                label="Forgot PIN?"
                onPress={() => setForgot(true)}
              />
            </Beside>
            {!either && show && <Beside>{show}</Beside>}
          </Type>
        )}
      </InFlow>
    </Cover>
  );
}

/** The logo and what it says; what can be done stands at the foot. */
function Page({
  testID,
  logo = true,
  title,
  middle = false,
  keys,
  foot,
  children,
}: {
  testID: string;
  logo?: boolean;
  title?: string;
  middle?: boolean;
  /** An iPad's, drawn on the page. */
  keys?: ReactNode;
  foot?: ReactNode;
  children?: ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID={testID}
      accessibilityViewIsModal
      style={[
        styles.fill,
        {
          backgroundColor: t.ground,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <StatusBar style="auto" />
      <ScrollView
        keyboardShouldPersistTaps="always"
        bounces={false}
        contentContainerStyle={[
          styles.page,
          { paddingTop: insets.top + (middle ? 24 : 44) },
          middle && styles.middle,
        ]}
      >
        {logo && <Wordmark height={41} />}
        {title && (
          <Txt kind="lead" color={t.ink} center accessibilityRole="header">
            {title}
          </Txt>
        )}
        {children}
      </ScrollView>
      {(foot || keys) && (
        <View style={[styles.foot, { paddingBottom: insets.bottom + 12 }]}>
          {foot}
          {keys}
        </View>
      )}
    </View>
  );
}

function Type({
  front,
  waits,
  onLost,
  children,
}: {
  /** The phone has put it in front. */
  front: boolean;
  /** What the phone calls the way in that needs the PIN once. */
  waits: string | null;
  onLost: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  const pad = usePad();
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState<KeyField | null>(null);
  useKeysAsked(front);
  return (
    <Page
      testID="app-locked"
      title="Enter your app PIN"
      keys={keys && <Keys field={keys} />}
    >
      {waits && !problem && (
        <Txt kind="small" color={t.cardQuiet} center>
          {`Enter your PIN this time. ${waits} works after that.`}
        </Txt>
      )}
      <KeysContext value={pad ? setKeys : null}>
        <View style={styles.dots}>
          <PinDots
            label="App PIN"
            length={6}
            middle
            value={value}
            onChange={(digits) => {
              setValue(digits);
              if (digits) setProblem('');
            }}
            busy={busy}
            problem={problem}
            onFull={(digits) => {
              setBusy(true);
              void tryPin(digits).then((said) => {
                if (said === 'right') return afterPad(openUp);
                setBusy(false);
                setValue('');
                if (said === 'gone') onLost();
                else setProblem(wrongWords(said));
              });
            }}
          />
        </View>
      </KeysContext>
      <View style={styles.beside}>{children}</View>
    </Page>
  );
}
/** One of two or three side by side, or under one another when the words are large. */
const Beside = ({ children }: { children: ReactNode }) => (
  <View style={styles.one}>{children}</View>
);

/** Only an emailed code helps now. What they earned and their page are as they were. */
function Again({
  many,
  onBack,
  onOut,
}: {
  many: boolean;
  onBack?: () => void;
  onOut: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const leave = async () => {
    setBusy(true);
    setFailed(false);
    if (await endVisit({ onHeard: onOut })) {
      router.replace('/start' as never);
      router.push('/sign-in' as never);
      return;
    }
    setBusy(false);
    setFailed(true);
  };
  return (
    <Page
      testID="app-locked"
      logo={false}
      middle
      foot={
        <>
          <Wrong middle>
            {failed ? 'That didn’t go through. Please try again.' : ''}
          </Wrong>
          <Button
            full
            kind="purple"
            label={many ? 'Sign in' : 'Sign in again'}
            busy={busy}
            onPress={() => void leave()}
          />
          {onBack && <Button full kind="plain" label="Back" onPress={onBack} />}
        </>
      }
    >
      <Alone
        top
        icon="lock"
        title={many ? 'Sign in again' : 'Forgot your app PIN?'}
        body={
          many
            ? 'That was 5 wrong PINs. Sign in with a code from your email, then choose a new PIN.'
            : 'Sign in with a code from your email, then choose a new one. Your money and page stay as they are.'
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: {
    flexGrow: 1,
    alignItems: 'center',
    gap: 20,
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  middle: { justifyContent: 'center' },
  // Six boxes need a width to share. No wider than on a phone.
  dots: { width: '100%', maxWidth: 348 },
  beside: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  one: { flexShrink: 1 },
  foot: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 480,
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
});
