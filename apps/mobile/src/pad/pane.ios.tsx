import { useNavigation, useRoute } from 'expo-router';
import {
  NativeStackView,
  type NativeStackNavigationOptions,
} from 'expo-router/native-stack';
import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '~/ui/theme';
import { useRoom } from './room';
import { WidthContext } from './width';

const WIDE = { wide: 352, upright: 320, phone: null } as const;
/** How wide a list is that stands beside its pages; null where there is no room for one. */
export const useListWidth = (): number | null => WIDE[useRoom()];

/** The list's side. `width`: null when it has all of it, with nothing to stand beside. */
export function List({
  width,
  children,
}: {
  width: number | null;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View
      testID="list-pane"
      style={
        width === null
          ? styles.fill
          : [styles.list, { width, borderRightColor: t.cardLine }]
      }
    >
      {children}
    </View>
  );
}

/** The pages' side. `width`: both together; `list`: what the list has of it, null while there is none. */
export const Detail = ({
  width,
  list,
  hidden,
  children,
}: {
  width: number | null;
  list: number | null;
  hidden: boolean;
  children: ReactNode;
}) => (
  <WidthContext value={width === null ? null : width - (list ?? 0)}>
    <View style={hidden ? styles.none : styles.fill}>{children}</View>
  </WidthContext>
);

const never = () => false;
const nothing = () => undefined;

/** The list's own bar, drawn by the phone as every other: what it draws there is said the same way (ui/bar). */
export function Pane({
  options,
  children,
}: {
  options: NativeStackNavigationOptions;
  children: ReactNode;
}) {
  const around = useNavigation();
  // The tab's own route: the list is in sight whenever its tab is.
  const route = useRoute();
  const [own, setOwn] = useState<NativeStackNavigationOptions>({});
  const navigation = useMemo(
    () => ({
      ...around,
      setOptions: (next: NativeStackNavigationOptions) =>
        setOwn((now) => ({ ...now, ...next })),
    }),
    [around],
  );
  return (
    <NativeStackView
      state={{ index: 0, routes: [route] }}
      descriptors={
        {
          [route.key]: {
            route,
            navigation,
            options: { ...options, ...own },
            render: () => children,
          },
        } as never
      }
      emit={nothing as never}
      pop={nothing}
      isPreloaded={never}
      isRemovalPrevented={never}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  none: { display: 'none' },
  list: { borderRightWidth: StyleSheet.hairlineWidth },
});
