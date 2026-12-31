import { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { useGutter } from '~/pad/width';
import { InFlow, SearchPill } from './bar';

/** Over a step that is one long list: the field to search it with, in sight however far down the list goes. */
export function StepTop() {
  const search = useContext(InFlow)?.search;
  const gutter = useGutter();
  return search ? (
    <View style={[styles.top, { paddingHorizontal: gutter }]}>
      <SearchPill search={search} />
    </View>
  ) : null;
}

const styles = StyleSheet.create({ top: { paddingTop: 4, paddingBottom: 8 } });
