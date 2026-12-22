const PAY_PATH = /^\/pay\/([^/]+)\/?$/;

/** TipMe's own payment page: only `/pay/<one part>`; anything deeper is a page that doesn't exist. */
export const isPayPath = (path: string): boolean => PAY_PATH.test(path);

/** The tip the address names, as written there. */
export const payPathTip = (path: string): string | undefined =>
  PAY_PATH.exec(path)?.[1];
