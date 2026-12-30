import { useNavigation, useRouter } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';
import { useContext, useEffect } from 'react';
import { useNoBack } from '~/pad/beside';
import { Rises } from '~/ui/bar';
import { Flow, type FlowPage } from './flow';

/**
 * A part of the account whose pages share what they have read, so nothing loads again between them (its
 * address has no bar of its own, see (account)/_layout.tsx). Its first page goes back to the list it was
 * opened from, or closes the sheet when a link opened it.
 */
export function SheetFlow({
  pages,
  onBack,
}: {
  pages: readonly FlowPage[];
  onBack: () => void;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  const rises = useContext(Rises);
  const first = useNavigationState((state) => state.index === 0);
  const closes = rises !== null && first;
  // On an iPad the list it was opened from is beside it.
  const noBack = useNoBack();
  const last = pages.at(-1);
  const held = Boolean(last?.held);
  const stays = held || Boolean(last?.asks);
  const deep = pages.length > 1;
  useEffect(() => {
    // A finger from the edge goes back through these pages first; nothing pulls the sheet down while
    // something is on its way.
    navigation.setOptions({ gestureEnabled: !deep && !stays && !noBack });
    navigation.getParent()?.setOptions({ gestureEnabled: !stays });
  }, [navigation, deep, stays, noBack]);
  useEffect(
    () => () => navigation.getParent()?.setOptions({ gestureEnabled: true }),
    [navigation],
  );
  return (
    <Flow
      pages={pages}
      onBack={onBack}
      leave={
        noBack
          ? undefined
          : {
              label: closes ? 'Close' : 'Back',
              icon: closes ? 'xmark' : 'chevron.left',
              onPress: () => {
                // Pressed twice, it must not leave what is behind it too.
                if (!navigation.isFocused()) return;
                if (closes) navigation.getParent()?.goBack();
                else router.back();
              },
            }
      }
    />
  );
}
