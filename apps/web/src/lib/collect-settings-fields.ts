import type { OpsCollectSettingsValues } from '@tipme/contracts';

/** One field of the ops You collect settings screen. */
export type CollectSettingField = {
  name: keyof OpsCollectSettingsValues;
  label: string;
  hint: string;
  money?: true;
};

/**
 * The settings staff change, in screen order. "Delay applies for" and "Daily limit applies for" are
 * retired (their columns stay, nobody sets them); the allowance with no wait is new.
 */
export const COLLECT_SETTING_FIELDS: CollectSettingField[] = [
  {
    name: 'capMinor',
    label: 'Holding cap (₦)',
    hint: '₦10,000 to ₦500,000.',
    money: true,
  },
  { name: 'capDays', label: 'Holding cap (days)', hint: '7 to 90.' },
  {
    name: 'delayHours',
    label: 'New-recipient delay (hours)',
    hint: '0 to 72.',
  },
  {
    name: 'allowanceMinor',
    label: 'Allowance with no wait (₦)',
    hint: '0 to ₦500,000. 0 turns it off.',
    money: true,
  },
  {
    name: 'firstWithdrawalCapMinor',
    label: 'First withdrawal cap (₦)',
    hint: 'At least the minimum withdrawal.',
    money: true,
  },
  {
    name: 'newDailyLimitMinor',
    label: 'New-account daily limit (₦)',
    hint: 'New-account daily limit (₦), per Lagos day, until ID checks exist',
    money: true,
  },
  {
    name: 'reserveWarningMinor',
    label: 'Reserve warning level (₦)',
    hint: 'TipMe’s own money.',
    money: true,
  },
  {
    name: 'reserveCriticalMinor',
    label: 'Reserve critical level (₦)',
    hint: 'Below the warning level.',
    money: true,
  },
];
