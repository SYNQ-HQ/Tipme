import { openedHere, ownTab } from '~/native/go';
import { redirectSystemPath as where } from '../app/+native-intent';

/**
 * The website's address in, the app's out, in the tab that page belongs to. Nothing out: it is open already.
 */
export const redirectSystemPath = (link: {
  path: string;
  initial: boolean;
}) => {
  const to = ownTab(where(link));
  return !link.initial && openedHere(to) ? '' : to;
};
