import { ownTab } from '~/native/go';
import { redirectSystemPath as where } from '../app/+native-intent';

/** The website's address in, the app's out, in the tab that page belongs to. */
export const redirectSystemPath = (link: { path: string; initial: boolean }) =>
  ownTab(where(link));
