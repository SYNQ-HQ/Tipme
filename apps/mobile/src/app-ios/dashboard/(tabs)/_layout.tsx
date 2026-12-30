import { NativeTabs } from 'expo-router/native-tabs';
import { OwnFrame } from '~/pad/frame';
import { usePad } from '~/pad/room';
import { More } from '~/shell/more';
import { useShell } from '~/shell/session';
import { useTheme } from '~/ui/theme';

/** A sheet opened by a link has Home under it. */
export const unstable_settings = { anchor: '(home)' };

/**
 * Four places and Search, in the phone's own bar: glass that tucks away as the page scrolls. What you do
 * (withdraw, change your account) isn't a place: it rises over these. An iPad has them in its sidebar.
 */
export default function Tabs() {
  const t = useTheme();
  const { profile, needsFix } = useShell();
  const pad = usePad();
  // A login with only a business has no Home, Tips, QR or Page: its places are its first page.
  if (!profile) return <More />;
  // Left out, not `hidden`: a hidden badge with words in it still shows.
  const badge = (...hrefs: string[]) =>
    hrefs.some((href) => needsFix.has(href)) && (
      <NativeTabs.Trigger.Badge>!</NativeTabs.Trigger.Badge>
    );
  return (
    <OwnFrame>
      <NativeTabs
        hidden={pad}
        minimizeBehavior="onScrollDown"
        tintColor={t.link}
      >
        <NativeTabs.Trigger name="(home)">
          <NativeTabs.Trigger.Icon
            sf={{ default: 'house', selected: 'house.fill' }}
          />
          <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
          {badge('/dashboard', '/dashboard/withdraw')}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(tips)">
          <NativeTabs.Trigger.Icon
            sf={{ default: 'heart', selected: 'heart.fill' }}
          />
          <NativeTabs.Trigger.Label>Tips</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(qr)">
          <NativeTabs.Trigger.Icon sf="qrcode" />
          <NativeTabs.Trigger.Label>QR</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(page)">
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
    </OwnFrame>
  );
}
