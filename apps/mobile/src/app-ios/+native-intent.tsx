import { inPlaceOfAccount, ownTab } from '~/native/go';
import { redirectSystemPath as where } from '../app/+native-intent';

/**
 * The website's address in, the app's out, in the tab that page belongs to. Nothing out: it is open already, in
 * place of the account's sheet, where the router would have stood it on top.
 */
export const redirectSystemPath = (link: {
  path: string;
  initial: boolean;
}) => {
  const to = ownTab(where(link));
  return !link.initial && inPlaceOfAccount(to) ? '' : to;
};
