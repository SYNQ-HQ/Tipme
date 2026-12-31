import { useIsFocused } from 'expo-router/react-navigation';
import {
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { ScreenStack, ScreenStackItem } from 'react-native-screens';
import { useReducedMotion } from 'react-native-reanimated';
import { useGutter } from '~/pad/width';
import {
  BarLook,
  GoesBack,
  InFlow,
  Rises,
  useHardwareBack,
  type BarAct,
  type SearchField,
} from '~/ui/bar';
import { useTheme } from '~/ui/theme';

export interface FlowPage {
  key: string;
  /** Tall on the page, and in the bar once it has scrolled away. */
  title?: string;
  /** Its name is only ever in the bar. */
  small?: boolean;
  /** Nothing more to do here: a wide button at the foot says so, or a cross where the foot has other things to do. */
  done?: () => void;
  /** What can be done, at the right of the bar, the last nearest the edge. */
  acts?: readonly BarAct[];
  /** Something on it isn't kept yet: it is asked about before it goes. */
  asks?: boolean;
  /** What is on it stands under the bar, never behind it: here always. */
  solid?: boolean;
  /** A field to search what is on it with. */
  search?: SearchField;
  /** In the bar: how far along they are. */
  middle?: ReactNode;
  /** Something is on its way that this page must stay for: no way back. */
  held?: boolean;
  /** It is a flow itself, with its own bars. */
  own?: boolean;
  body: ReactNode;
}
interface Leave {
  label: string;
  icon: 'chevron.left' | 'xmark';
  onPress: () => void;
}

/**
 * Steps that lead to one another without an address each: signing up, getting back in, a withdrawal. The steps
 * so far are given as a list, and the phone opens and closes them as it does any page; its own way back goes
 * through them first. Shorten the list in `onBack`.
 */
export function Flow({
  pages,
  onBack,
  leave,
}: {
  pages: readonly FlowPage[];
  onBack: () => void;
  /** Out of the first step, to where the flow was opened from. None: there is nowhere to go back to. */
  leave?: Leave;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const inSight = useIsFocused();
  const last = pages.at(-1);
  const now = useRef(pages);
  useEffect(() => {
    now.current = pages;
  });
  const back = () => {
    if (last?.held) return;
    if (last?.done) last.done();
    else if (pages.length > 1) onBack();
    else leave?.onPress();
  };
  // A flow inside this one answers for itself, and nothing to do is the phone's to answer.
  useHardwareBack(
    inSight &&
      !last?.own &&
      Boolean(last?.held || last?.done || pages.length > 1 || leave),
    back,
  );
  // On a tablet a touch beside its box does what going back does.
  const rises = useContext(Rises);
  const outside = useEffectEvent(back);
  const mine = inSight && !last?.own;
  useEffect(() => {
    if (!rises || !mine) return;
    rises(() => outside());
    return () => rises(null);
  }, [rises, mine]);
  return (
    <ScreenStack
      style={styles.fill}
      nativeContainerStyle={{ backgroundColor: t.ground }}
    >
      {pages.map((page, i) => (
        <ScreenStackItem
          key={page.key}
          screenId={page.key}
          testID={page.own ? undefined : `page:${page.key}`}
          style={StyleSheet.absoluteFill}
          aria-hidden={i < pages.length - 1}
          activityState={2}
          stackPresentation="push"
          stackAnimation={still ? 'fade' : 'default'}
          // One that takes the place of the last comes in as any next step does.
          replaceAnimation="push"
          gestureEnabled={false}
          nativeBackButtonDismissalEnabled={false}
          // One taken off the list goes too, and nobody went back from that.
          onDismissed={() => {
            if (now.current.at(-1)?.key === page.key) onBack();
          }}
          freezeOnBlur={false}
          contentStyle={{ backgroundColor: t.ground }}
          headerConfig={{ hidden: true }}
        >
          <Step
            page={page}
            open={i === pages.length - 1}
            first={i === 0}
            leave={leave}
            onBack={() => {
              // Pressed as the page began to wait, it is the wait that counts.
              if (!now.current.find((one) => one.key === page.key)?.held)
                onBack();
            }}
          />
        </ScreenStackItem>
      ))}
    </ScreenStack>
  );
}

/** One step: its bar, and what its page (ui/screen.tsx) is told. */
function Step({
  page,
  open,
  first,
  leave,
  onBack,
}: {
  page: FlowPage;
  open: boolean;
  first: boolean;
  leave?: Leave;
  onBack: () => void;
}) {
  const goesBack = useContext(GoesBack);
  const gutter = useGutter();
  // Whether the step's name has scrolled away, and whether anything has.
  const [gone, away] = useState(false);
  const [under, over] = useState(false);
  const [foots, setFoots] = useState(false);
  const { title, small, search, done, held, own } = page;
  const ends = useRef(done);
  useEffect(() => {
    ends.current = done;
  });
  const last = Boolean(done);
  const said = useMemo(
    () => ({
      title: small ? undefined : title,
      away,
      over,
      open,
      search,
      done: last ? () => ends.current?.() : undefined,
      foots: setFoots,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new object each time, with the same words in it
    [title, small, open, search?.placeholder, last],
  );
  const body = <InFlow value={said}>{page.body}</InFlow>;
  if (own) return body;
  const cross = first && leave?.icon === 'xmark' && !goesBack;
  const goes = first ? leave?.onPress : onBack;
  return (
    <View style={styles.fill}>
      <BarLook
        title={title}
        away={small || gone}
        over={under}
        middle={page.middle}
        gutter={gutter}
        way={
          done
            ? foots
              ? { icon: 'x', label: 'Close', onPress: done }
              : null
            : held || !goes
              ? null
              : {
                  icon: cross ? 'x' : 'back',
                  label: cross ? 'Close' : 'Back',
                  onPress: goes,
                }
        }
        acts={page.acts}
      />
      <View style={styles.fill}>{body}</View>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
