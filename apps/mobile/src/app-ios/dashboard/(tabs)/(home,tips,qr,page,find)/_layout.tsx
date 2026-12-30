import { Campaigns } from '~/campaigns/campaigns';
import type { Lasting } from '~/pad/two';
import { WithPhone } from '~/pad/with-phone';
import { Pages } from '~/shell/bars';
import { Find } from '~/tips/find';
import { Tips } from '~/tips/tips';

/** A page opened by a link has its tab's first page under it. */
export const unstable_settings = {
  home: { anchor: 'index' },
  tips: { anchor: 'tips/index' },
  qr: { anchor: 'qr/index' },
  page: { anchor: 'page' },
  find: { anchor: 'find' },
};

/** On an iPad, the list of a tab keeps its place beside its pages. */
const LASTING: Record<string, Lasting> = {
  '(tips)': {
    list: '/dashboard/tips',
    pages: ['tips/index'],
    draw: () => <Tips />,
  },
  '(qr)': {
    list: '/dashboard/campaigns',
    pages: ['campaigns/index'],
    opened: ['campaigns/[id]/index'],
    inner: ['campaigns/[id]/code', 'campaigns/[id]/own'],
    tab: '(qr)',
    part: true,
    draw: () => <Campaigns />,
  },
  '(find)': {
    list: '/dashboard/find',
    pages: ['find'],
    tab: '(find)',
    rows: '/dashboard/tips',
    draw: () => <Find />,
  },
};
export default function Tab({ segment }: { segment?: string }) {
  const pages = <Pages lasting={LASTING[segment ?? '']} />;
  return segment === '(page)' ? <WithPhone>{pages}</WithPhone> : pages;
}
