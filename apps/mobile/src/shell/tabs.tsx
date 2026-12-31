import { NativeTabs } from 'expo-router/native-tabs';
import { usePad } from '~/pad/room';
import { useTheme } from '~/ui/theme';
import { FONT } from '~/ui/type';
import type { PlaceTabsProps, TabPlace } from './tabs-props';

// Drawn from the app's own icons by scripts/tab-icons.mjs: lines, and filled for the place that is open.
const ICONS: Record<TabPlace['icon'], { default: number; selected: number }> = {
  home: {
    default: require('../../assets/tabs/home-line.png'),
    selected: require('../../assets/tabs/home.png'),
  },
  tips: {
    default: require('../../assets/tabs/tips-line.png'),
    selected: require('../../assets/tabs/tips.png'),
  },
  qr: {
    default: require('../../assets/tabs/qr-line.png'),
    selected: require('../../assets/tabs/qr.png'),
  },
  page: {
    default: require('../../assets/tabs/page-line.png'),
    selected: require('../../assets/tabs/page.png'),
  },
  person: {
    default: require('../../assets/tabs/person-line.png'),
    selected: require('../../assets/tabs/person.png'),
  },
  shop: {
    default: require('../../assets/tabs/shop-line.png'),
    selected: require('../../assets/tabs/shop.png'),
  },
};

/**
 * Google's own bar at the bottom of a phone, with a pill behind the place that is open. Searching is in the bar of
 * the page it searches (ui/bar.tsx). Where there is room the places are in a strip at the side.
 */
export function PlaceTabs({ places }: PlaceTabsProps) {
  const t = useTheme();
  const pad = usePad();
  const label = { fontFamily: FONT[600], fontSize: 12 } as const;
  return (
    <NativeTabs
      hidden={pad}
      backgroundColor={t.bar}
      indicatorColor={t.fill}
      rippleColor={`${t.link}1f`}
      badgeBackgroundColor={t.bad}
      badgeTextColor={t.badInk}
      labelVisibilityMode="labeled"
      iconColor={{ default: t.cardQuiet, selected: t.fillInk }}
      labelStyle={{
        default: { ...label, color: t.cardQuiet },
        selected: { ...label, color: t.ink },
      }}
    >
      {places.map(({ name, label: words, icon, fix, hidden = false }) => (
        <NativeTabs.Trigger
          key={name}
          name={name}
          hidden={hidden}
          // Without the bar the library still keeps the height of the phone's own at the foot.
          disableAutomaticContentInsets={pad}
        >
          <NativeTabs.Trigger.Icon src={ICONS[icon]} />
          <NativeTabs.Trigger.Label>{words}</NativeTabs.Trigger.Label>
          {fix && <NativeTabs.Trigger.Badge>!</NativeTabs.Trigger.Badge>}
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
