const PAY_PATH = /^\/pay\/([^/]+)\/?$/;

/** The same page for a gift. No organisation has the address `pay` (a reserved word). */
const GIFT_PAY_PATH = /^\/give\/pay\/([^/]+)\/?$/;

/** TipMe's own payment page: only `/pay/<one part>`, or a gift's; anything deeper doesn't exist. */
export const isPayPath = (path: string): boolean =>
  PAY_PATH.test(path) || GIFT_PAY_PATH.test(path);

/** The tip the address names, as written there. */
export const payPathTip = (path: string): string | undefined =>
  PAY_PATH.exec(path)?.[1];

/** The gift the address names, as written there. */
export const payPathGift = (path: string): string | undefined =>
  GIFT_PAY_PATH.exec(path)?.[1];
