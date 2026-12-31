import { Children, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Spaced } from '~/ui/spaced';
import { useColumns } from './room';
import { usePageWidth } from './width';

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
        <Spaced value={gap}>{children}</Spaced>
      </View>
      <View testID="aside" style={[styles.column, { gap }]}>
        <Spaced value={gap}>{aside}</Spaced>
      </View>
    </View>
  );
}

/** Whether a page has room for its cards two by two: not when it keeps its place beside another. */
export function usePairs(): boolean {
  const width = usePageWidth();
  return useColumns() && width !== null && width >= 700;
}
/** Cards of one kind: two by two on an iPad, under each other elsewhere. */
export function Pairs({
  children,
  testID,
}: {
  children: ReactNode;
  testID?: string;
}) {
  const pairs = usePairs();
  const all = Children.toArray(children);
  if (!pairs || all.length === 0) return children;
  return (
    <View testID={testID}>
      {all.flatMap((one, i) =>
        i % 2
          ? []
          : [
              <View key={i} style={styles.columns}>
                <View style={styles.column}>{one}</View>
                <View style={styles.column}>{all[i + 1]}</View>
              </View>,
            ],
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  column: { flex: 1 },
});
