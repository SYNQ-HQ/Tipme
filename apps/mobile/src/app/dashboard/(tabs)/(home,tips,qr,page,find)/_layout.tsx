import { DEVELOPERS } from '@/lib/developers/developer-paths';
import { Campaigns } from '~/campaigns/campaigns';
import { DevelopersHome } from '~/developers/home-page';
import { devRow } from '~/developers/places';
import { useListOf, type Lasting } from '~/pad/two';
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
  '(find)': {
    list: '/dashboard/find',
    pages: ['find'],
    tab: '(find)',
    rows: '/dashboard/tips',
    draw: () => <Find />,
  },
};
/** Under the QR code are two of them. */
const UNDER_QR: readonly Lasting[] = [
  {
    list: '/dashboard/campaigns',
    pages: ['campaigns/index'],
    opened: ['campaigns/[id]/index'],
    inner: ['campaigns/[id]/code', 'campaigns/[id]/own'],
    tab: '(qr)',
    part: true,
    draw: () => <Campaigns />,
  },
  {
    list: DEVELOPERS,
    pages: ['developers/index'],
    opened: [
      'developers/apps/index',
      'developers/keys/index',
      'developers/log/index',
      'developers/step/[step]',
      'developers/usage/index',
      'developers/webhooks',
    ],
    inner: [
      'developers/apps/[appId]',
      'developers/keys/[id]',
      'developers/log/[id]',
      'developers/sent/[id]',
      'developers/usage/plans',
    ],
    tab: '(qr)',
    part: true,
    rowOf: devRow,
    draw: () => <DevelopersHome />,
  },
];
const UnderQr = () => <Pages lasting={useListOf(UNDER_QR, '(qr)')} />;

export default function Tab({ segment }: { segment?: string }) {
  if (segment === '(qr)') return <UnderQr />;
  const pages = <Pages lasting={LASTING[segment ?? '']} />;
  return segment === '(page)' ? <WithPhone>{pages}</WithPhone> : pages;
}
