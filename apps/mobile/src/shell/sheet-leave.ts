import { useNavigation, useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';

/**
 * Leaving a sheet that is one flow (shell/flow.ios.tsx): back to what it was opened over, or to `under` when a
 * link opened it. Nothing pulls it down while something in it is on its way.
 */
export function useSheetLeave(held: boolean, under: string): () => void {
  const router = useRouter();
  const navigation = useNavigation();
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !held });
  }, [navigation, held]);
  return () => {
    // Pressed twice, it must not leave what is behind it too.
    if (!navigation.isFocused()) return;
    if (router.canGoBack()) router.back();
    else router.replace(under as Href);
  };
}
