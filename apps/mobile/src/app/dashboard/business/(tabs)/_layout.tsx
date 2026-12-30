import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Nothing, useBusinessHere } from '~/business/place';
import { PlaceFrame } from '~/pad/frame';
import { business } from '~/pad/places';
import { PlaceTabs } from '~/shell/tabs';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';

/** A page opened by a link has Home beside it. */
export const unstable_settings = { anchor: '(home)' };

/**
 * A business's four places. Leaving it is behind the mark on its Home, as with every place. An iPad has them in
 * its sidebar.
 */
export default function Tabs() {
  const t = useTheme();
  const { without, here, page } = useBusinessHere();
  const money = Boolean(here?.owner && here.page.sharesOn);
  const places = useMemo(() => business(money), [money]);
  if (!here && (without === 'none' || without === 'gone'))
    return (
      <View style={[styles.none, { backgroundColor: t.ground }]}>
        <Nothing />
        <Button label="Your account" kind="plain" href="/dashboard/more" />
      </View>
    );
  return (
    <PlaceFrame
      places={places}
      name={here?.business.name ?? page?.current?.name}
      small="Business"
      icon="shop"
      src={page?.logo ?? null}
    >
      <PlaceTabs
        places={[
          { name: '(home)', label: 'Home', icon: 'home' },
          { name: '(team)', label: 'Team', icon: 'person' },
          { name: '(codes)', label: 'Codes', icon: 'qr' },
          { name: '(details)', label: 'Details', icon: 'shop' },
        ]}
      />
    </PlaceFrame>
  );
}

const styles = StyleSheet.create({
  none: { flex: 1, justifyContent: 'center', paddingBottom: 40 },
});
