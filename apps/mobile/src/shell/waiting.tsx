import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Wordmark } from '~/ui/avatar';
import { Bones } from '~/ui/parts';
import { useTheme } from '~/ui/theme';

/** Before the dashboard is known: the logo and either blocks standing in for it, or what went wrong. */
export function Waiting({
  label,
  children,
}: {
  label?: string;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <SafeAreaView style={[styles.page, { backgroundColor: t.ground }]}>
      <View style={styles.bar}>
        <Wordmark />
      </View>
      {children ?? (
        <Bones
          label={label ?? 'Loading'}
          on="ground"
          heights={[60, 20, 60, 220, 180]}
        />
      )}
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 20, paddingTop: 12 },
  bar: { minHeight: 44, justifyContent: 'center', marginBottom: 28 },
});
