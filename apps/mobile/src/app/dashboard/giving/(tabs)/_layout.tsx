import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Nothing, ON_PAGE, useGivingHere } from '~/giving/place';
import { PlaceFrame } from '~/pad/frame';
import { giving } from '~/pad/places';
import { PlaceTabs } from '~/shell/tabs';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';

/** A page opened by a link has Home beside it. */
export const unstable_settings = { anchor: '(home)' };

/**
 * An organisation's four places, and Search. Someone who sets nothing up has no Codes and no Page. Leaving it
 * is behind the mark on its Home, as with every place. An iPad has them in its sidebar.
 */
export default function Tabs() {
  const t = useTheme();
  const { without, here, page } = useGivingHere();
  const places = useMemo(
    () =>
      here
        ? giving(here.has, ON_PAGE.some(here.has))
        : // Until it is read, all of them, as an iPhone's bar has.
          giving(() => true, true),
    [here],
  );
  if (!here && without !== 'loading' && without !== 'failed')
    return (
      <View style={[styles.none, { backgroundColor: t.ground }]}>
        <Nothing />
        <Button label="Your account" kind="plain" href="/dashboard/more" />
      </View>
    );
  const name =
    here?.organisation.name ??
    page?.roles?.organisations.find(({ id }) => id === page.chosen)?.name;
  return (
    <PlaceFrame
      places={places}
      name={name}
      small="Giving"
      icon="tips"
      src={page?.logo ?? null}
    >
      <PlaceTabs
        search
        places={[
          { name: '(home)', label: 'Home', icon: 'home' },
          { name: '(gifts)', label: 'Gifts', icon: 'tips' },
          {
            name: '(codes)',
            label: 'Codes',
            icon: 'qr',
            hidden: here ? !here.has('codes') : false,
          },
          {
            name: '(page)',
            label: 'Page',
            icon: 'page',
            hidden: here ? !ON_PAGE.some(here.has) : false,
          },
        ]}
      />
    </PlaceFrame>
  );
}

const styles = StyleSheet.create({
  none: { flex: 1, justifyContent: 'center', paddingBottom: 40 },
});
