import { NativeTabs } from 'expo-router/native-tabs';
import type { ComponentProps } from 'react';
import { usePad } from '~/pad/room';
import { symbol } from '~/ui/icon';
import { useTheme } from '~/ui/theme';
import type { PlaceTabsProps, TabPlace } from './tabs-props';

type Symbols = NonNullable<
  Extract<
    ComponentProps<typeof NativeTabs.Trigger.Icon>,
    { sf?: unknown }
  >['sf']
>;
const SF: Record<TabPlace['icon'], Symbols> = {
  home: { default: 'house', selected: 'house.fill' },
  tips: { default: 'heart', selected: 'heart.fill' },
  qr: 'qrcode',
  page: {
    default: 'person.crop.square',
    selected: 'person.crop.square.fill',
  },
  person: { default: 'person', selected: 'person.fill' },
  shop: symbol('shop'),
};

/** The phone's own bar: glass that tucks away as the page scrolls. An iPad has the places in its sidebar. */
export function PlaceTabs({ places, search = false }: PlaceTabsProps) {
  const t = useTheme();
  const pad = usePad();
  return (
    <NativeTabs hidden={pad} minimizeBehavior="onScrollDown" tintColor={t.link}>
      {places.map(({ name, label, icon, fix, hidden = false }) => (
        <NativeTabs.Trigger key={name} name={name} hidden={hidden}>
          <NativeTabs.Trigger.Icon sf={SF[icon]} />
          <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
          {/* Left out, not `hidden`: a hidden badge with words in it still shows. */}
          {fix && <NativeTabs.Trigger.Badge>!</NativeTabs.Trigger.Badge>}
        </NativeTabs.Trigger>
      ))}
      {search && (
        <NativeTabs.Trigger name="(find)" role="search">
          <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      )}
    </NativeTabs>
  );
}
