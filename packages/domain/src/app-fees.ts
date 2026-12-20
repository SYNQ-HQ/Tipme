import { basisPointsOf } from './fees.js';

/**
 * App fees (public API step 9; spec 2026-12-16-public-api-design "App fee mechanics"): an OAuth app's
 * own fee on top of a tip. The supporter pays tip + fee; TipMe's fee and the recipient's net stay
 * priced on the tip alone. The cap and who pays processing on the fee are staff settings with no
 * coded value (open money items): the caller passes them in, or prices no fee at all.
 */

/** An app's fee setting, a grant's allowed fee, or a checkout's asked fee. Amounts in kobo. */
export type AppFeeSetting =
  | { kind: 'none' }
  | { kind: 'percent'; bps: number }
  | { kind: 'fixed'; amount: string };

export type AppFeePayer = 'app' | 'tipme';

/** A setting's fee on this tip, in kobo: a percent rounded half up as TipMe's own fee is. */
export function appFeeMinorOf(
  setting: AppFeeSetting,
  tipMinor: bigint,
): bigint {
  if (setting.kind === 'percent')
    return basisPointsOf(tipMinor, BigInt(setting.bps));
  if (setting.kind === 'fixed') return BigInt(setting.amount);
  return 0n;
}

export interface AppFeePrice {
  feeMinor: bigint;
  /**
   * Processing on the fee at the card rate in force (the marginal cost of the larger charge: the
   * per-payment fixed cost is already the tip's). When the payer is `app` it comes off the app's
   * fee; when `tipme`, TipMe carries it inside the partner's actual fee and nothing is recovered.
   */
  processingMinor: bigint;
  payer: AppFeePayer;
}

const min = (...values: bigint[]): bigint =>
  values.reduce((a, b) => (b < a ? b : a));

/**
 * Prices an app's fee on one tip (plan decisions 3 and 4). With no `asked` fee the app's setting
 * applies, cut to the fee the person allowed and to the cap. An `asked` fee (a checkout's `app_fee`)
 * is refused above the setting, the allowed fee or the cap when the checkout is made. At Pay
 * (`atPay`) nothing is refused (Review Focus 4 and 5): the asked fee is one more limit, so a cap or
 * setting lowered since creation prices it lower.
 */
export function priceAppFee(input: {
  tipMinor: bigint;
  setting: AppFeeSetting;
  allowed: AppFeeSetting;
  asked: AppFeeSetting | null;
  capBps: bigint;
  processing: { payer: AppFeePayer; rateBps: bigint };
  atPay?: boolean;
}): AppFeePrice | { refused: 'APP_FEE_TOO_HIGH' } {
  const { tipMinor, capBps, processing } = input;
  if (tipMinor <= 0n) throw new RangeError('a tip must be positive');
  if (capBps < 1n || capBps > 10000n)
    throw new RangeError('the cap must be 1 to 10000 basis points');
  if (processing.rateBps < 0n || processing.rateBps > 10000n)
    throw new RangeError('the card rate must be 0 to 10000 basis points');
  const settingFee = appFeeMinorOf(input.setting, tipMinor);
  const allowedFee = appFeeMinorOf(input.allowed, tipMinor);
  const capFee = basisPointsOf(tipMinor, capBps);
  let feeMinor: bigint;
  if (input.asked && input.atPay)
    feeMinor = min(
      appFeeMinorOf(input.asked, tipMinor),
      settingFee,
      allowedFee,
      capFee,
    );
  else if (input.asked) {
    feeMinor = appFeeMinorOf(input.asked, tipMinor);
    if (feeMinor > settingFee || feeMinor > allowedFee || feeMinor > capFee)
      return { refused: 'APP_FEE_TOO_HIGH' };
  } else feeMinor = min(settingFee, allowedFee, capFee);
  const processingMinor =
    feeMinor === 0n
      ? 0n
      : min(feeMinor, basisPointsOf(feeMinor, processing.rateBps));
  return { feeMinor, processingMinor, payer: processing.payer };
}
