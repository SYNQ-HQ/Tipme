import { Stack } from 'expo-router';
import { OwnFrame } from '~/pad/frame';
import { usePad } from '~/pad/room';
import type { Lasting } from '~/pad/two';
import { SheetPages } from '~/shell/bars';
import { More } from '~/shell/more';
import { rowOf } from '~/shell/more-rows';

/** Parts whose pages share what they have read: each has its own bars (shell/sheet-flow.ios.tsx). */
const OWN_BARS = [
  'help',
  'referrals',
  'settings/data',
  'settings/paid',
  'settings/security',
  'work',
];
/** The list, at its two addresses. */
const LIST = ['more', 'settings/index'];
/** On an iPad it keeps its place beside its parts. */
const LASTING: Lasting = {
  list: '/dashboard/more',
  pages: LIST,
  opened: [
    ...OWN_BARS,
    'pro/index',
    'settings/add',
    'settings/notifications',
    'settings/own-page',
    'settings/plan',
    'whats-new',
  ],
  rowOf,
  draw: () => <More />,
};

export default function AccountPages() {
  // There, the list's own page is the first of its parts, which has its own bars too.
  const own = usePad() ? [...OWN_BARS, ...LIST] : OWN_BARS;
  return (
    <OwnFrame account>
      <SheetPages lasting={LASTING}>
        {own.map((name) => (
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
