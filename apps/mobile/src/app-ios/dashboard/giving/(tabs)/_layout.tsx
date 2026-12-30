import { NativeTabs } from 'expo-router/native-tabs';
import { StyleSheet, View } from 'react-native';
import { Nothing, ON_PAGE, useGivingHere } from '~/giving/place';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';

/** A page opened by a link has Home beside it. */
export const unstable_settings = { anchor: '(home)' };

/**
 * An organisation's four places, and Search. Someone who sets nothing up has no Codes and no Page. Leaving it
 * is behind the mark on its Home, as with every place.
 */
export default function Tabs() {
  const t = useTheme();
  const { without, here } = useGivingHere();
  if (!here && without !== 'loading' && without !== 'failed')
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
      <NativeTabs.Trigger name="(gifts)">
        <NativeTabs.Trigger.Icon
          sf={{ default: 'heart', selected: 'heart.fill' }}
        />
        <NativeTabs.Trigger.Label>Gifts</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="(codes)"
        hidden={here ? !here.has('codes') : false}
      >
        <NativeTabs.Trigger.Icon sf="qrcode" />
        <NativeTabs.Trigger.Label>Codes</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="(page)"
        hidden={here ? !ON_PAGE.some(here.has) : false}
      >
        <NativeTabs.Trigger.Icon
          sf={{
            default: 'person.crop.square',
            selected: 'person.crop.square.fill',
          }}
        />
        <NativeTabs.Trigger.Label>Page</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(find)" role="search">
        <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

const styles = StyleSheet.create({
  none: { flex: 1, justifyContent: 'center', paddingBottom: 40 },
});
