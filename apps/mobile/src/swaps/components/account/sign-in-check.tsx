import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { BackHandler, Keyboard, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import * as WebBrowser from 'expo-web-browser';
import {
  createSignInCheck,
  type CheckOutcome,
  type TurnstileApi,
} from '@/lib/sign-in-check/turnstile';
import { CHECK_PAGE, checkBridge, checkSays } from '~/account/check-page';
import { WEB_ORIGIN } from '~/native/config';
import { TextButton } from '~/ui/press';
import { BRAND, RADIUS } from '~/ui/theme';
import { Txt } from '~/ui/type';

interface Check {
  getToken: () => Promise<CheckOutcome>;
  /** Drops a check in progress: its answer is `cancelled`. */
  cancel: () => void;
}
const SignInCheckContext = createContext<Check | null>(null);

/** How the email-code form gets a token; null while the check is off, and nothing is asked. */
export const useSignInCheck = (): Check | null =>
  useContext(SignInCheckContext);

/**
 * The check on sign-in codes, around a screen that asks for one. The website's own rules decide
 * (lib/sign-in-check/turnstile.ts); the widget runs in a small web page of its own, unseen unless it
 * wants a step from the person, and then in a card over the screen. No key: nothing is loaded.
 */
export function SignInCheckProvider({
  siteKey,
  children,
}: {
  siteKey: string | null;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const insets = useSafeAreaInsets();
  // The page is started again after its script could not be loaded.
  const [page, setPage] = useState(0);
  const [bridge] = useState(checkBridge);
  const script = useRef<{
    state: 'loading' | 'ready' | 'blocked';
    tell: ((api: TurnstileApi<null> | null) => void)[];
  }>({ state: 'loading', tell: [] });
  const check = useRef<ReturnType<typeof createSignInCheck> | null>(null);

  const settle = (state: 'ready' | 'blocked') => {
    script.current.state = state;
    const tell = script.current.tell.splice(0);
    tell.forEach((one) => one(state === 'ready' ? bridge.api : null));
  };

  useEffect(() => {
    if (!siteKey) return;
    const current = createSignInCheck<null>({
      siteKey,
      host: null,
      load: () =>
        new Promise((resolve) => {
          const now = script.current;
          if (now.state === 'ready') return resolve(bridge.api);
          if (now.state === 'blocked') {
            now.state = 'loading';
            setPage((n) => n + 1);
          }
          now.tell.push(resolve);
        }),
      onInteractive: (on) => {
        if (on) Keyboard.dismiss();
        setOpen(on);
      },
      onWaiting: setWaiting,
    });
    check.current = current;
    return () => current.cancel();
  }, [siteKey, bridge]);

  const value = useMemo<Check>(
    () => ({
      getToken: () =>
        check.current?.getToken() ?? Promise.resolve({ why: 'blocked' }),
      cancel: () => check.current?.cancel(),
    }),
    [],
  );
  useEffect(() => {
    if (!open) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      value.cancel();
      return true;
    });
    return () => back.remove();
  }, [open, value]);

  return (
    <SignInCheckContext value={siteKey ? value : null}>
      <View style={styles.fill}>
        {children}
        {siteKey && (
          <View
            style={open ? styles.shade : styles.unseen}
            pointerEvents={open ? 'auto' : 'none'}
            accessibilityViewIsModal={open}
            accessibilityElementsHidden={!open}
            importantForAccessibility={open ? 'yes' : 'no-hide-descendants'}
          >
            <View style={open ? styles.card : null}>
              {open && (
                <Txt weight={600} color={BRAND.black} center>
                  One quick check before we send your code.
                </Txt>
              )}
              <WebView<object>
                key={page}
                ref={(drawn) => bridge.attach(drawn)}
                source={{ html: CHECK_PAGE, baseUrl: WEB_ORIGIN }}
                originWhitelist={['https://*', 'about:*']}
                onMessage={(event) => {
                  const said = checkSays(event.nativeEvent.data);
                  if (said?.kind === 'event') bridge.heard(said);
                  else if (said) settle(said.kind);
                }}
                onError={() => settle('blocked')}
                onContentProcessDidTerminate={() => settle('blocked')}
                onRenderProcessGone={() => settle('blocked')}
                // Its own frames load here; a link in it (Cloudflare's terms) opens outside.
                onShouldStartLoadWithRequest={(request) => {
                  const own =
                    request.isTopFrame === false ||
                    request.url.startsWith('about:') ||
                    request.url.startsWith(WEB_ORIGIN);
                  if (!own) void WebBrowser.openBrowserAsync(request.url);
                  return own;
                }}
                setSupportMultipleWindows={false}
                scrollEnabled={false}
                style={styles.web}
              />
              {open && (
                <View style={styles.cancel}>
                  <TextButton
                    label="Cancel"
                    color={BRAND.black}
                    onPress={value.cancel}
                  />
                </View>
              )}
            </View>
          </View>
        )}
        {waiting && (
          <View
            style={[styles.waiting, { bottom: insets.bottom + 16 }]}
            pointerEvents="none"
            accessibilityLiveRegion="polite"
          >
            <Txt kind="small" weight={600} color={BRAND.black} center>
              Still running a quick security check. On a slow connection it can
              take up to 45 seconds.
            </Txt>
          </View>
        )}
      </View>
    </SignInCheckContext>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Still drawn, as a point nobody sees: hiding or moving its page out would start it again.
  unseen: { position: 'absolute', top: 0, left: 0, opacity: 0 },
  shade: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
    backgroundColor: '#0b0b0b8c',
  },
  card: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 18,
    paddingHorizontal: 0,
    borderRadius: RADIUS.notice,
    backgroundColor: BRAND.white,
    overflow: 'hidden',
  },
  // Cloudflare's box is 300 wide, which still fits a 320 phone.
  web: { flex: 0, width: 300, height: 74, backgroundColor: 'transparent' },
  cancel: { alignSelf: 'center' },
  waiting: {
    position: 'absolute',
    left: 16,
    right: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: RADIUS.field,
    backgroundColor: BRAND.white,
  },
});
