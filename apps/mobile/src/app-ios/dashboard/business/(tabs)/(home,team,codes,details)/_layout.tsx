import { CODES, codeRow, Codes } from '~/business/code-list';
import { Details, DETAILS } from '~/business/details-list';
import { TEAM, Team, teamRow } from '~/business/team-list';
import type { Lasting } from '~/pad/two';
import { Pages } from '~/shell/bars';

/** A page opened by a link has its tab's first page under it. */
export const unstable_settings = {
  home: { anchor: 'index' },
  team: { anchor: 'team/index' },
  codes: { anchor: 'codes/index' },
  details: { anchor: 'details/index' },
};

/** On an iPad, the list of a tab keeps its place beside its pages. */
const LASTING: Record<string, Lasting> = {
  '(team)': {
    list: TEAM,
    pages: ['team/index'],
    inner: ['team/[memberId]/code', 'team/share/[memberId]'],
    rowOf: teamRow,
    draw: () => <Team />,
  },
  '(codes)': {
    list: CODES,
    pages: ['codes/index'],
    rowOf: codeRow,
    draw: () => <Codes />,
  },
  '(details)': {
    list: DETAILS,
    pages: ['details/index'],
    draw: () => <Details />,
  },
};

/** The pages of one tab. */
export default function Tab({ segment }: { segment?: string }) {
  return <Pages lasting={LASTING[segment ?? '']} own="details/bank" />;
}
