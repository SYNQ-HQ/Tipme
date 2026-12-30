import { Stack } from 'expo-router';
import { OwnFrame } from '~/pad/frame';
import { SheetPages } from '~/shell/bars';

/** Parts whose pages share what they have read: each has its own bars (shell/sheet-flow.ios.tsx). */
const OWN_BARS = [
  'help',
  'referrals',
  'settings/data',
  'settings/paid',
  'settings/security',
  'work',
];

export default function AccountPages() {
  return (
    <OwnFrame account>
      <SheetPages place>
        {OWN_BARS.map((name) => (
          <Stack.Screen
            key={name}
            name={name}
            options={{ headerShown: false }}
          />
        ))}
      </SheetPages>
    </OwnFrame>
  );
}
