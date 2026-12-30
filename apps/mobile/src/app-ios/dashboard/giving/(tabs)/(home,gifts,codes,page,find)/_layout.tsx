import { FindGifts } from '~/giving/find';
import { GIFTS, Gifts } from '~/giving/gift-list';
import { GivingPage, PAGE } from '~/giving/page-tab';
import { AllPeople, PEOPLE, personRow } from '~/giving/people-pages';
import type { Lasting } from '~/pad/two';
import { Pages } from '~/shell/bars';

/** A page opened by a link has its tab's first page under it. */
export const unstable_settings = {
  home: { anchor: 'index' },
  gifts: { anchor: 'gifts/index' },
  codes: { anchor: 'codes/index' },
  page: { anchor: 'page/index' },
  find: { anchor: 'find' },
};

const RECEIPT = ['gifts/[giftId]/receipt'];
/** On an iPad, the list of a tab keeps its place beside its pages. */
const LASTING: Record<string, Lasting> = {
  '(home)': {
    list: PEOPLE,
    pages: ['people/index'],
    opened: ['people/[id]', 'people/invitation/[id]'],
    tab: '(home)',
    rowOf: personRow,
    part: true,
    draw: () => <AllPeople />,
  },
  '(gifts)': {
    list: GIFTS,
    pages: ['gifts/index'],
    inner: RECEIPT,
    draw: () => <Gifts />,
  },
  '(page)': {
    list: PAGE,
    pages: ['page/index'],
    inner: ['page/purposes/[id]', 'page/branches/[id]', 'page/plan/ends'],
    draw: () => <GivingPage />,
  },
  '(find)': {
    list: '/dashboard/giving/find',
    pages: ['find'],
    inner: RECEIPT,
    tab: '(find)',
    rows: GIFTS,
    draw: () => <FindGifts />,
  },
};

/** The pages of one tab. The bank is a flow, whose steps have bars of their own (shell/flow.ios.tsx). */
export default function Tab({ segment }: { segment?: string }) {
  return <Pages lasting={LASTING[segment ?? '']} own="page/bank" />;
}
