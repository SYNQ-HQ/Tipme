import { isEmbedPath } from './embed/embed-path.ts';
import { isPayPath } from './pay/pay-path.ts';

/**
 * Pages where nothing in the root layout may send or check anything (web vitals, the update check,
 * error reports): the tip button's frame, and TipMe's own payment page, whose policy allows only its
 * payment calls and where an error report could carry what was typed.
 */
export const isQuietPath = (pathname: string): boolean =>
  isEmbedPath(pathname) || isPayPath(pathname);
