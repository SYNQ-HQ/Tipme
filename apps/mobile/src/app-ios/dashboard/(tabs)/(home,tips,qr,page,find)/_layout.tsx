import type { Lasting } from '~/pad/two';
import { Pages } from '~/shell/bars';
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
    page: 'tips/index',
    draw: () => <Tips />,
  },
};
export default function Tab({ segment }: { segment?: string }) {
  return <Pages lasting={LASTING[segment ?? '']} />;
}
