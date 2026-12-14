import type { OpsFeatureSwitch } from '@tipme/contracts';

/**
 * Admin Switches page: the change button's words and the hint beside it. A money switch waits for a
 * second person; one that only closes (live payments, spec 2026-12-14) turns off at once and needs a
 * second person only to turn back on.
 */
export function switchApprovalWords(
  item: Pick<OpsFeatureSwitch, 'money' | 'closesAlone'>,
  to: boolean,
): { submit: string; hint: string | null } {
  if (item.money && item.closesAlone)
    return {
      submit: to ? 'Ask for approval' : 'Turn off now',
      hint: 'Turning this off closes checkout at once, with no second person. Turning it back on needs another qualified person to approve.',
    };
  if (item.money)
    return {
      submit: 'Ask for approval',
      hint: 'This moves money, so another qualified person approves. A lone admin changes it alone, with an alert.',
    };
  return { submit: `Turn ${to ? 'on' : 'off'}`, hint: null };
}
