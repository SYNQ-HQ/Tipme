import { NativeTabs } from 'expo-router/native-tabs';
import { StyleSheet, View } from 'react-native';
import { Nothing, useBusinessHere } from '~/business/place';
import { symbol } from '~/ui/icon';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';

/** A page opened by a link has Home beside it. */
export const unstable_settings = { anchor: '(home)' };

/** A business's four places. Leaving it is behind the mark on its Home, as with every place. */
export default function Tabs() {
  const t = useTheme();
  const { without, here } = useBusinessHere();
  if (!here && (without === 'none' || without === 'gone'))
    return (
      <View style={[styles.none, { backgroundColor: t.ground }]}>
        <Nothing />
        <Button label="Your account" kind="plain" href="/dashboard/more" />
      </View>
    );
  return (
    <NativeTabs minimizeBehavior="onScrollDown" tintColor={t.link}>
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Icon
          sf={{ default: 'house', selected: 'house.fill' }}
        />
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(team)">
        <NativeTabs.Trigger.Icon
          sf={{ default: 'person', selected: 'person.fill' }}
        />
        <NativeTabs.Trigger.Label>Team</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(codes)">
        <NativeTabs.Trigger.Icon sf="qrcode" />
        <NativeTabs.Trigger.Label>Codes</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(details)">
        <NativeTabs.Trigger.Icon sf={symbol('shop')} />
        <NativeTabs.Trigger.Label>Details</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

const styles = StyleSheet.create({
  none: { flex: 1, justifyContent: 'center', paddingBottom: 40 },
});
