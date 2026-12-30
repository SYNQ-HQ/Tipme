import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  ScreenStack,
  ScreenStackHeaderCenterView,
  ScreenStackHeaderSearchBarView,
  ScreenStackItem,
  SearchBar,
} from 'react-native-screens';
import { useReducedMotion } from 'react-native-reanimated';
import { InFlow, mainLook, type BarAct, type SearchField } from '~/ui/bar';
import { symbol } from '~/ui/icon';
import { BRAND, useTheme } from '~/ui/theme';
import { GLASS } from './bars';

export interface FlowPage {
  key: string;
  /** Large on the page, and small in the bar once it has scrolled away. */
  title?: string;
  /** Its name is only ever small, in the middle of the bar: there is one thing on the page. */
  small?: boolean;
  /** Nothing more to do here: a tick at the right that says so. */
  done?: () => void;
  /** What can be done, at the right of the bar, the last nearest the edge. */
  acts?: readonly BarAct[];
  /** Something on it isn't kept yet: a finger from the edge can't throw it away unasked. */
  asks?: boolean;
  /** What is on it stands under the bar, never behind it. */
  solid?: boolean;
  /** A field to search with, where this phone keeps it. */
  search?: SearchField;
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
  // Escape is the button at the left of the bar, whichever that is now.
  const last = pages.at(-1);
  const escape = last?.held
    ? undefined
    : (last?.done ?? (pages.length > 1 ? onBack : leave?.onPress));
  const now = useRef(pages);
  useEffect(() => {
    now.current = pages;
  });
  return (
    // It draws nothing: merged into what it is in, nobody would hear Escape.
    <View
      collapsable={false}
      style={styles.fill}
      onAccessibilityEscape={escape}
    >
      <ScreenStack
        style={styles.fill}
        nativeContainerStyle={{ backgroundColor: t.ground }}
      >
        {pages.map((page, i) => {
          const last = i === pages.length - 1;
          const { done, search } = page;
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
              // One that takes the place of the last comes in as any next step does.
              replaceAnimation="push"
              gestureEnabled={i > 0 && !page.held && !page.asks}
              // The button is answered here, a finger from the edge by the phone, which then says so.
              nativeBackButtonDismissalEnabled={false}
              // Pressed as the page began to wait, it is the wait that counts.
              onHeaderBackButtonClicked={() => {
                if (!now.current.find((one) => one.key === page.key)?.held)
                  onBack();
              }}
              // One taken off the list goes too, and nobody went back from that.
              onDismissed={() => {
                if (now.current.at(-1)?.key === page.key) onBack();
              }}
              freezeOnBlur={false}
              contentStyle={{ backgroundColor: t.ground }}
              headerConfig={{
                hidden: page.own ?? false,
                title: page.small || (last && gone) ? page.title : '',
                translucent: !page.solid,
                backgroundColor: page.solid ? t.ground : 'transparent',
                blurEffect: GLASS ? undefined : 'systemChromeMaterial',
                hideShadow: true,
                color: t.ink,
                titleColor: t.ink,
                backButtonDisplayMode: 'minimal',
                hideBackButton: i === 0 || page.held,
                headerLeftBarButtonItems:
                  i === 0 && leave && !page.held && !done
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
                headerRightBarButtonItems: done
                  ? [
                      {
                        type: 'button',
                        title: '',
                        accessibilityLabel: 'Done',
                        icon: { type: 'sfSymbol', name: 'checkmark' },
                        variant: GLASS ? 'prominent' : 'done',
                        tintColor: GLASS ? BRAND.purple : t.link,
                        onPress: done,
                      },
                    ]
                  : page.acts?.map((act) => ({
                      type: 'button' as const,
                      title: act.words ? act.label : '',
                      accessibilityLabel: act.label,
                      icon: act.words
                        ? undefined
                        : {
                            type: 'sfSymbol' as const,
                            name: symbol(act.icon ?? 'check'),
                          },
                      disabled: act.disabled,
                      onPress: act.onPress,
                      ...mainLook(act, t.link),
                    })),
                children: page.middle ? (
                  <ScreenStackHeaderCenterView>
                    {page.middle}
                  </ScreenStackHeaderCenterView>
                ) : search ? (
                  <ScreenStackHeaderSearchBarView>
                    <SearchBar
                      placeholder={search.placeholder}
                      autoCapitalize="none"
                      hideWhenScrolling={false}
                      onChangeText={({ nativeEvent }) =>
                        search.onChange(nativeEvent.text)
                      }
                      onCancelButtonPress={() => search.onChange('')}
                    />
                  </ScreenStackHeaderSearchBarView>
                ) : undefined,
              }}
            >
              <Step
                title={page.small ? undefined : page.title}
                away={away}
                open={last}
              >
                <View style={styles.fill}>{page.body}</View>
              </Step>
            </ScreenStackItem>
          );
        })}
      </ScreenStack>
    </View>
  );
}

/** What a step's page (ui/screen.ios.tsx) is told; a flow inside this one is told by its own steps. */
function Step({
  title,
  away,
  open,
  children,
}: {
  title?: string;
  away: (gone: boolean) => void;
  open: boolean;
  children: ReactNode;
}) {
  const said = useMemo(() => ({ title, away, open }), [title, away, open]);
  return <InFlow value={said}>{children}</InFlow>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
