import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useColumns } from './room';

/**
 * Two columns on an iPad: what a page is about at the left, and what can be done with it at the right (the
 * board, batches 27 to 29). On an iPhone, in a narrow window and with the largest words they stand under each
 * other, and there is nothing around them.
 */
export function Columns({
  children,
  aside,
  gap = 10,
}: {
  children: ReactNode;
  aside: ReactNode;
  /** Between the things in one column. */
  gap?: number;
}) {
  if (!useColumns())
    return (
      <>
        {children}
        {aside}
      </>
    );
  return (
    <View style={styles.columns}>
      <View testID="column" style={[styles.column, { gap }]}>
        {children}
      </View>
      <View testID="aside" style={[styles.column, { gap }]}>
        {aside}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  column: { flex: 1 },
});
