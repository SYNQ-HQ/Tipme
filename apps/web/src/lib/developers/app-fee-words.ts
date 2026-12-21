import {
  bpsWords,
  koboWords,
  percentToBps,
  type AppFeeSetting,
  type AuthorizeFee,
} from '@tipme/contracts';

// Public API step 9: an app's fee in words, for the app form (board F1) and the consent screen
// (board F5). Worked examples use a ₦5,000 tip and the app's own setting; the cap is never a number
// here (it is TipMe's, set in Ops).

const SAMPLE_TIP_MINOR = BigInt(500_000);

const feeMinorOf = (fee: AppFeeSetting): bigint =>
  fee.kind === 'percent'
    ? (SAMPLE_TIP_MINOR * BigInt(fee.bps)) / BigInt(10_000)
    : fee.kind === 'fixed'
      ? BigInt(fee.amount)
      : BigInt(0);

const words = (fee: AppFeeSetting): string =>
  fee.kind === 'percent'
    ? bpsWords(fee.bps)
    : fee.kind === 'fixed'
      ? koboWords(fee.amount)
      : 'No fee';

/** What a supporter pays and the app gets on a ₦5,000 tip; null with no fee. */
export function feeExample(
  fee: AppFeeSetting,
): { paysMinor: string; feeMinor: string } | null {
  if (fee.kind === 'none') return null;
  const minor = feeMinorOf(fee);
  return {
    paysMinor: (SAMPLE_TIP_MINOR + minor).toString(),
    feeMinor: minor.toString(),
  };
}

export interface ConsentFeeLine {
  /** `none`: the plain "No fee on tips to you" box. */
  tone: 'fee' | 'none';
  title: string;
  isNew: boolean;
  say: string;
}

/** F5's fee line, first in the card; null when the app has no fee (no line, as A6). */
export function consentFeeLine(
  appName: string,
  fee: AuthorizeFee | null | undefined,
  { test = false }: { test?: boolean } = {},
): ConsentFeeLine | null {
  if (!fee) return null;
  if ('none' in fee)
    return {
      tone: 'none',
      title: 'No fee on tips to you',
      isNew: false,
      say: `${appName} adds a fee to some tips, but it can’t add one to yours. Supporters pay only the tip.`,
    };
  const setting: AppFeeSetting =
    fee.kind === 'percent'
      ? { kind: 'percent', bps: fee.bps }
      : { kind: 'fixed', amount: fee.amount };
  if (fee.isNew && fee.was && fee.was.kind !== 'none') {
    const per = fee.kind === 'percent' ? 'of each tip' : 'on each tip';
    return {
      tone: 'fee',
      title: `Its fee goes up: ${words(fee.was)} → ${words(setting)} ${per}, paid by supporters`,
      isNew: true,
      say: `Until you allow it, tips to you keep the ${words(fee.was)} fee. Your other permissions stay as they are.`,
    };
  }
  // Board F5 "Test mode" (round 4): test tips carry the fee as test money; no one pays it.
  if (test)
    return {
      tone: 'fee',
      title: `Adds ${words(setting)} to each test tip`,
      isNew: fee.isNew,
      say: 'Test tips use no real money, so no one pays it.',
    };
  const example = feeExample(setting)!;
  const pays = koboWords(example.paysMinor);
  return {
    tone: 'fee',
    title: `Adds ${words(setting)} to each tip to you, paid by supporters`,
    isNew: fee.isNew,
    say:
      fee.kind === 'percent'
        ? `On a ₦5,000 tip, the supporter pays ${pays} and ${appName} gets ${koboWords(example.feeMinor)}. You still get your tip less TipMe’s usual fee.`
        : `On a ₦5,000 tip, the supporter pays ${pays}. You still get your tip less TipMe’s usual fee.`,
  };
}

/** F1's fee as typed. */
export interface FeeForm {
  kind: 'none' | 'percent' | 'fixed';
  percent: string;
  naira: string;
}

export function feeFormOf(fee: AppFeeSetting | undefined): FeeForm {
  if (fee?.kind === 'percent')
    return {
      kind: 'percent',
      percent: bpsWords(fee.bps).slice(0, -1),
      naira: '',
    };
  if (fee?.kind === 'fixed')
    return {
      kind: 'fixed',
      percent: '',
      naira: (BigInt(fee.amount) / BigInt(100)).toString(),
    };
  return { kind: 'none', percent: '', naira: '' };
}

/** The setting the API takes, or null when what was typed isn't one (the field is marked). */
export function feeSettingOfForm(form: FeeForm): AppFeeSetting | null {
  if (form.kind === 'none') return { kind: 'none' };
  if (form.kind === 'percent') {
    const bps = percentToBps(form.percent.trim());
    return bps === null ? null : { kind: 'percent', bps };
  }
  const naira = form.naira.trim().replace(/,/g, '');
  if (!/^[1-9]\d{0,9}$/.test(naira)) return null;
  return { kind: 'fixed', amount: (BigInt(naira) * BigInt(100)).toString() };
}

/**
 * F1 "raised": after saving a higher fee, who it applies to; null for a cut, no change or a first
 * fee (no one allowed a fee before, so there is nothing to keep).
 */
export function feeRaisedLine(
  before: AppFeeSetting | undefined,
  after: AppFeeSetting,
): string | null {
  if (!before || before.kind === 'none' || after.kind === 'none') return null;
  if (feeMinorOf(after) <= feeMinorOf(before)) return null;
  return `Saved. Your fee goes up from ${words(before)} to ${words(after)} only for people who allow it again: TipMe shows them the new fee the next time your app sends them to connect. Until then their tips keep ${words(before)}.`;
}
