import { router as main } from 'expo-router';
import { askedPlace } from '~/giving/asked';
import { partOf, type BusinessPart } from '@/lib/redesign-business';
import type { GivingInside, GivingPart } from '@/lib/redesign-giving';
import { placeOf } from '@/lib/redesign-settings';

/** A place opened at one of its pages has the first page of that tab under it, to go back to. */
type How = { withAnchor?: boolean };
export interface Goes {
  push: (href: never, how?: How) => void;
  replace: (href: never, how?: How) => void;
}
const UNDER: How = { withAnchor: true };
/** The router's own way for a link: a page that is open already is gone back to, not opened again on top. */
const BACK_TO = { ...UNDER, __internal__popToNavigator: true } as How;

/** What rises over the tabs, or stands beside them: every other page of the dashboard is in a tab. */
const OVER =
  /^\/dashboard\/(settings|help|referrals|whats-new|pro|work|welcome|more|withdraw|collecting|lock|report-note|studio|business|giving|dev)([/?#]|$)/;
/** The sheets that are not the account's. */
const SHEET =
  /^\/dashboard\/(withdraw|collecting|studio|report-note|dev|business\/apply|giving\/register)([/?#]|$)/;
/** A business, or an organisation people give to: places of its own, over the tabs. */
const PLACE = /^\/dashboard\/(business|giving)([/?#]|$)/;
let onTabs = true;
let inAccount = false;
/** What is on screen: the person's own tabs, or the account's sheet (app/dashboard/_layout.tsx says). */
export const standAt = (tabs: boolean, account: boolean): void => {
  onTabs = tabs;
  inAccount = account;
};

/** What is in Settings on the website and in the Page tab here: where that is. Null: it is in Settings here too. */
export function onPage(part: string): string | null {
  const place = placeOf(part);
  if (place.part === 'yours') return '/dashboard/page/thanks';
  if (place.part !== 'page') return null;
  return place.sheet && place.sheet !== 'photo'
    ? `/dashboard/page/${place.sheet}`
    : '/dashboard/page';
}

/** Where each part of a business on the website is here. */
const BUSINESS: Record<BusinessPart, string> = {
  week: '/week',
  // Not in the apps yet (behind `business_pro_extras`, off): the business itself.
  reports: '',
  look: '',
  today: '/team',
  team: '/team',
  places: '/codes',
  share: '/team/share',
  money: '',
  plan: '/details/plan',
  details: '/details',
};
/** `?business=…&part=team`: a part of the business's one page on the website, a page of its own here. */
function inBusiness(to: string): string {
  const [path, question = ''] = to.split('?');
  const query = new URLSearchParams(question);
  const asked = query.get('part');
  if (path !== '/dashboard/business' || !asked) return to;
  query.delete('part');
  const part = partOf(asked);
  const page =
    asked === 'business-bank' ? '/details/bank' : part ? BUSINESS[part] : '';
  return `${path}${page}${query.size > 0 ? `?${query}` : ''}`;
}

const inPlace = (to: string) => inGiving(inBusiness(to));

/** Where each part of an organisation on the website is here. */
const GIVING: Record<GivingPart | GivingInside | 'bank' | 'route', string> = {
  given: '/given',
  gifts: '/gifts',
  money: '/money',
  cats: '/page/purposes',
  branches: '/page/branches',
  codes: '/codes',
  people: '/people',
  reports: '/reports',
  log: '/log',
  plan: '/page/plan',
  details: '/page',
  check: '/page/check',
  look: '/look',
  ask: '/page/asked',
  bank: '/page/bank',
  route: '/page/reach',
};
/** Addresses parts had before, which mails still lead to. */
const OLDER: Record<string, string> = {
  '/dashboard/giving/transactions': GIVING.gifts,
  '/dashboard/giving/settlement': GIVING.money,
  '/dashboard/giving/audit': GIVING.log,
};
/** `?org=…&part=gifts`, or an older address: a page of its own here. */
function inGiving(to: string): string {
  const [path = '', question = ''] = to.split('?');
  const older = OLDER[path];
  if (path !== '/dashboard/giving' && !older) return to;
  const query = new URLSearchParams(question);
  const asked = askedPlace(query.get('part') ?? undefined);
  const gift = query.get('gift');
  const org = query.get('organisation');
  if (org && !query.has('org')) query.set('org', org);
  for (const name of ['part', 'gift', 'organisation']) query.delete(name);
  const page =
    older ??
    (asked ? GIVING[asked.open ?? asked.inside ?? asked.part] : undefined);
  const one = gift && (!page || page === GIVING.gifts);
  return `/dashboard/giving${one ? `/gifts/${encodeURIComponent(gift)}` : (page ?? '')}${query.size > 0 ? `?${query}` : ''}`;
}

/**
 * The address a page has on this phone. One tip can be opened in any tab that lists tips, and stays there;
 * arriving from outside, it opens in Tips (someone at a business, in Team; a gift, in Gifts): unsaid, the router
 * would pick a tab by the alphabet.
 */
export const ownTab = (to: string): string => {
  const [, part] = /^\/dashboard\/settings\/([^/?#]+)$/.exec(to) ?? [];
  return (
    (part && onPage(part)) ??
    inPlace(to)
      .replace(/^\/dashboard\/tips\/(?=.)/, '/dashboard/(tabs)/(tips)/tips/')
      .replace(
        /^\/dashboard\/business\/team\/(?=.)/,
        '/dashboard/business/(tabs)/(team)/team/',
      )
      .replace(
        /^\/dashboard\/giving\/gifts\/(?=.)/,
        '/dashboard/giving/(tabs)/(gifts)/gifts/',
      )
      .replace(
        /^\/dashboard\/giving\/page\/(?=bank)/,
        '/dashboard/giving/(tabs)/(page)/page/',
      )
  );
};

/**
 * A withdrawal, a design, a business or an organisation, asked for from the account, takes its place; false when
 * that is not the case. A place that is open under the account is gone back to: there is only ever one.
 */
export function inPlaceOfAccount(to: string): boolean {
  if (!inAccount) return false;
  if (SHEET.test(to)) main.replace(to as never);
  else if (PLACE.test(to)) main.dismissTo(to as never, UNDER);
  else return false;
  return true;
}

/**
 * Opens one of the app's screens. A page of a tab, asked for from a sheet over the tabs, closes the sheet and
 * opens there: pushed, it would come with a second set of tabs on top of the first. A withdrawal or a design,
 * asked for from the account, takes its place: a sheet never stands on another.
 */
export function go(router: Goes, href: string, how: 'push' | 'replace'): void {
  const [, part] = /^\/dashboard\/settings\/([^/?#]+)$/.exec(href) ?? [];
  const own = (part && onPage(part)) || inPlace(href);
  // Come to from outside it, a place opens a page in the tab it belongs to.
  const to =
    PLACE.test(own) && !SHEET.test(own) && (onTabs || inAccount)
      ? ownTab(own)
      : own;
  if (!onTabs && to.startsWith('/dashboard') && !OVER.test(to))
    main.dismissTo(ownTab(to) as never);
  else if (inPlaceOfAccount(to)) return;
  else router[how](to as never, PLACE.test(to) ? UNDER : undefined);
}

/**
 * A link from another app that is opened here, not by the router: it would stand a sheet on the account's, and
 * open a page of a place with nothing under it. False when it is the router's to open.
 */
export function openedHere(to: string): boolean {
  if (inPlaceOfAccount(to)) return true;
  if (!PLACE.test(to)) return false;
  main.navigate(to as never, BACK_TO);
  return true;
}
