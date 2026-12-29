import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  ScreenStack,
  ScreenStackHeaderCenterView,
  ScreenStackItem,
} from 'react-native-screens';
import { useReducedMotion } from 'react-native-reanimated';
import { InFlow } from '~/ui/bar';
import { useTheme } from '~/ui/theme';
import { GLASS } from './bars';

export interface FlowPage {
  key: string;
  /** Large on the page, and small in the bar once it has scrolled away. */
  title?: string;
  /** In the middle of the bar: how far along they are. */
  middle?: ReactNode;
  /** Something is on its way that this page must stay for: no way back. */
  held?: boolean;
  /** It is a flow itself, with its own bars. */
  own?: boolean;
  body: ReactNode;
}

/**
 * Steps that lead to one another without an address each: signing up, getting back in, a withdrawal. The
 * steps so far are given as a list, and the phone opens and closes them as it does any page: sliding, with its
 * own back button and the finger from the edge. Shorten the list in `onBack`.
 */
export function Flow({
  pages,
  onBack,
  leave,
}: {
  pages: readonly FlowPage[];
  onBack: () => void;
  /** Out of the first step, to where the flow was opened from. None: there is nowhere to go back to. */
  leave?: {
    label: string;
    icon: 'chevron.left' | 'xmark';
    onPress: () => void;
  };
}) {
  const t = useTheme();
  const still = useReducedMotion();
  // Whether the open step's name has scrolled away.
  const [gone, away] = useState(false);
  const open = pages.at(-1)?.key;
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    away(false);
  }
  const now = useRef(pages);
  useEffect(() => {
    now.current = pages;
  });
  return (
    <ScreenStack
      style={styles.fill}
      nativeContainerStyle={{ backgroundColor: t.ground }}
    >
      {pages.map((page, i) => {
        const last = i === pages.length - 1;
        return (
          <ScreenStackItem
            key={page.key}
            screenId={page.key}
            testID={page.own ? undefined : `page:${page.key}`}
            style={StyleSheet.absoluteFill}
            aria-hidden={!last}
            activityState={2}
            stackPresentation="push"
            stackAnimation={still ? 'fade' : 'default'}
            gestureEnabled={i > 0 && !page.held}
            // The button is answered here, a finger from the edge by the phone, which then says so.
            nativeBackButtonDismissalEnabled={false}
            onHeaderBackButtonClicked={onBack}
            // One taken off the list goes too, and nobody went back from that.
            onDismissed={() => {
              if (now.current.at(-1)?.key === page.key) onBack();
            }}
            freezeOnBlur={false}
            contentStyle={{ backgroundColor: t.ground }}
            headerConfig={{
              hidden: page.own ?? false,
              title: last && gone ? page.title : '',
              translucent: true,
              backgroundColor: 'transparent',
              blurEffect: GLASS ? undefined : 'systemChromeMaterial',
              hideShadow: true,
              color: t.ink,
              titleColor: t.ink,
              backButtonDisplayMode: 'minimal',
              hideBackButton: i === 0 || page.held,
              headerLeftBarButtonItems:
                i === 0 && leave && !page.held
                  ? [
                      {
                        type: 'button',
                        title: '',
                        accessibilityLabel: leave.label,
                        icon: { type: 'sfSymbol', name: leave.icon },
                        onPress: leave.onPress,
                      },
                    ]
                  : undefined,
              children: page.middle ? (
                <ScreenStackHeaderCenterView>
                  {page.middle}
                </ScreenStackHeaderCenterView>
              ) : undefined,
            }}
          >
            <Step title={page.title} away={away}>
              <View style={styles.fill}>{page.body}</View>
            </Step>
          </ScreenStackItem>
        );
      })}
    </ScreenStack>
  );
}

/** What a step's page (ui/screen.ios.tsx) is told; a flow inside this one is told by its own steps. */
function Step({
  title,
  away,
  children,
}: {
  title?: string;
  away: (gone: boolean) => void;
  children: ReactNode;
}) {
  const said = useMemo(() => ({ title, away }), [title, away]);
  return <InFlow value={said}>{children}</InFlow>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
