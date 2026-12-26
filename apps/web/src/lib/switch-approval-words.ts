import type { OpsFeatureSwitch } from '@tipme/contracts';

/**
 * Admin Switches page: the change button's words and the hint beside it. A money switch waits for a
 * second person; one that only closes (live payments, spec 2026-12-14) turns off at once and asks a
 * second person, when one is available, only to turn back on. So does one that reaches many people at once
 * (the redesigned public pages, the automatic emails), in its own words: no money moves.
 */
export function switchApprovalWords(
  // `secondPerson` is absent from an API older than the field.
  item: Pick<OpsFeatureSwitch, 'money' | 'closesAlone'> &
    Partial<Pick<OpsFeatureSwitch, 'secondPerson'>>,
  to: boolean,
): { submit: string; hint: string | null } {
  if (item.money && item.closesAlone)
    return {
      submit: to ? 'Ask for approval' : 'Turn off now',
      // A lone admin can still turn it back on alone, with the owners' alert (pendingOr).
      hint: 'Turning this off closes checkout at once. Turning it back on asks a second person when one is available.',
    };
  if (item.money)
    return {
      submit: 'Ask for approval',
      hint: 'This moves money, so another qualified person approves. A lone admin changes it alone, with an alert.',
    };
  if (item.secondPerson)
    return to
      ? {
          submit: 'Ask for approval',
          hint: 'This reaches many people at once, so another qualified person approves. A lone admin turns it on alone, with an alert.',
        }
      : {
          submit: 'Turn off now',
          hint: 'Turning this off works at once. Turning it back on asks a second person when one is available.',
        };
  return { submit: `Turn ${to ? 'on' : 'off'}`, hint: null };
}
