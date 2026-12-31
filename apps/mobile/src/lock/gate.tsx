import { useNavigation } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AppState,
  Keyboard,
  Platform,
  TextInput,
  View,
  type HostInstance,
} from 'react-native';
import { appPin } from '~/native/app-pin';
import { useTheme } from '~/ui/theme';
import { cameBack, leftApp, useLock } from './lock';
import { Locked } from './locked';

const ANDROID = Platform.OS === 'android';

/**
 * Before the dashboard (ADR-0025). As TipMe opens, nothing in it is read or drawn until they are in; left for a
 * while, it is covered where they were, and stays there under the cover.
 */
export function Gate({ children }: { children: ReactNode }) {
  const t = useTheme();
  const lock = useLock();
  const covered = lock.is !== 'open';
  const [inside, setInside] = useState(!covered);
  /** Signed out from the locked page, and on the way to signing in. */
  const [out, setOut] = useState(false);
  if (!inside && !covered && !out) setInside(true);
  useEffect(() => {
    const heard = AppState.addEventListener('change', (now) => {
      if (now === 'background') leftApp(Date.now());
      if (now === 'active') cameBack(Date.now());
    });
    return () => heard.remove();
  }, []);
  // The picture the phone takes of it for the list of open apps is taken before this page can cover itself.
  useEffect(() => void appPin.hide(lock.on).catch(() => undefined), [lock.on]);
  // The keys of a page under the cover must not type into it. They come back with it.
  const typing = useRef<HostInstance | null>(null);
  useEffect(() => {
    if (!inside) return;
    if (covered) {
      typing.current = TextInput.State.currentlyFocusedInput() ?? null;
      Keyboard.dismiss();
    } else {
      typing.current?.focus();
      typing.current = null;
    }
  }, [covered, inside]);
  // With no page under it yet, nothing else says what colour the clock is.
  const navigation = useNavigation();
  const bare = covered && !inside;
  useEffect(() => {
    if (!bare) return;
    const clock = t.dark ? 'light' : 'dark';
    navigation.setOptions({ statusBarStyle: ANDROID ? clock : undefined });
  }, [navigation, bare, t.dark]);
  return (
    <>
      {inside && !out ? (
        children
      ) : (
        <View style={{ flex: 1, backgroundColor: t.ground }} />
      )}
      {covered && <Locked key={lock.times} onOut={() => setOut(true)} />}
    </>
  );
}
