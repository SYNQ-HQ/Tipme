import { NativeTabs } from 'expo-router/native-tabs';
import { More } from '~/shell/more';
import { useShell } from '~/shell/session';
import { BRAND, useTheme } from '~/ui/theme';
import { FONT } from '~/ui/type';

const ANDROID = process.env.EXPO_OS === 'android';

/**
 * The bottom bar: the phone's own, so it is Liquid Glass on iOS 26 (and tucks away as the page scrolls), a
 * frosted bar before that, and Material's on Android. It never slides between pages: they are equals.
 */
export default function Tabs() {
  const t = useTheme();
  const { profile, needsFix, unreadMore } = useBar();
  // Android's bar is dark in every look, so what is on it is always white. iOS's glass takes the page's ink.
  const on = ANDROID ? BRAND.white : t.ink;
  const word = {
    fontFamily: FONT[700],
    fontSize: 11,
    ...(ANDROID ? { color: on } : {}),
  };
  // A login with only a business has no Home, Tips, QR or Withdraw: its menu is its first page.
  if (!profile) return <More />;
  const tab = { default: word, selected: word };
  // Left out, not `hidden`: a hidden badge with words in it still shows.
  const badge = (marked: boolean) =>
    marked && <NativeTabs.Trigger.Badge>!</NativeTabs.Trigger.Badge>;
  return (
    <NativeTabs
      minimizeBehavior="onScrollDown"
      tintColor={on}
      iconColor={{ default: on, selected: on }}
      labelStyle={tab}
      // iOS writes a badge in white whatever it is told; Android's bar is black, so there it is the reverse.
      badgeBackgroundColor={ANDROID ? BRAND.white : BRAND.black}
      badgeTextColor={BRAND.black}
      // Android's bar is a solid Material one; iOS draws its own glass over the page.
      backgroundColor={ANDROID ? t.card : undefined}
      indicatorColor={ANDROID ? '#7a32f9' : undefined}
      labelVisibilityMode="labeled"
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon
          src={require('../../../../assets/tabs/home.png')}
          renderingMode="template"
        />
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        {badge(needsFix.has('/dashboard'))}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="tips">
        <NativeTabs.Trigger.Icon
          src={require('../../../../assets/tabs/tips.png')}
          renderingMode="template"
        />
        <NativeTabs.Trigger.Label>Tips</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="qr">
        <NativeTabs.Trigger.Icon
          src={require('../../../../assets/tabs/qr.png')}
          renderingMode="template"
        />
        <NativeTabs.Trigger.Label>My QR</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="withdraw">
        <NativeTabs.Trigger.Icon
          src={require('../../../../assets/tabs/withdraw.png')}
          renderingMode="template"
        />
        <NativeTabs.Trigger.Label>Withdraw</NativeTabs.Trigger.Label>
        {badge(needsFix.has('/dashboard/withdraw'))}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more">
        <NativeTabs.Trigger.Icon
          src={require('../../../../assets/tabs/more.png')}
          renderingMode="template"
        />
        <NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label>
        {badge(unreadMore)}
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

const BAR = [
  '/dashboard',
  '/dashboard/tips',
  '/dashboard/qr',
  '/dashboard/withdraw',
];
function useBar() {
  const { profile, needsFix } = useShell();
  return {
    profile,
    needsFix,
    unreadMore: [...needsFix].some((href) => !BAR.includes(href)),
  };
}
