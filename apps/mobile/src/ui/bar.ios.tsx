import { Stack, useNavigation } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';
import { createContext, useContext, type ReactNode } from 'react';

/** Inside a sheet made of pages (shell/bars.ios.tsx): how its first page is closed. */
export const Rises = createContext(false);
/**
 * Inside a flow (shell/flow.ios.tsx): its steps have their bars from it. A step's name is on the page, where a
 * long one can take two lines, and is said small in the bar once it has scrolled away.
 */
export const InFlow = createContext<{
  title?: string;
  away: (gone: boolean) => void;
} | null>(null);

/**
 * What the phone's own bar says on this page: its name, large until the page scrolls unless `small`, and one
 * thing to do at the right. The first page of a sheet gets a cross at the left.
 */
export function Bar({
  title = '',
  small = false,
  end,
  held = false,
}: {
  title?: string;
  small?: boolean;
  end?: ReactNode;
  /** Something is on its way that this page must stay for: no cross, and no pulling down. */
  held?: boolean;
}) {
  const rises = useContext(Rises);
  const navigation = useNavigation();
  const first = useNavigationState((state) => state.index === 0);
  return (
    <Stack.Screen
      options={{
        title,
        headerTitle: title,
        headerLargeTitleEnabled: Boolean(title) && !small,
        headerRight: end ? () => end : undefined,
        gestureEnabled: !held,
        headerBackVisible: !held,
        unstable_headerLeftItems:
          rises && first && !held
            ? () => [
                {
                  type: 'button',
                  label: 'Close',
                  accessibilityLabel: 'Close',
                  icon: { type: 'sfSymbol', name: 'xmark' },
                  onPress: () => navigation.getParent()?.goBack(),
                },
              ]
            : undefined,
      }}
    />
  );
}
