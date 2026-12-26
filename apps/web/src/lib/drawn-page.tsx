import type { ReactNode } from 'react';
import { DrawnAs } from '@/components/dashboard/drawn-as';
import { getDashboardRedesignOn } from './dashboard-redesign-api';

/**
 * A dashboard page that picks its look on the server, so that its frame always matches it (drawn-as.tsx).
 * Every page under /dashboard that asks getDashboardRedesignOn is exported through this; the page and
 * this wrapper share the request's one answer.
 */
export function drawnPage<P = object>(
  Page: (props: P) => Promise<ReactNode>,
): (props: P) => Promise<ReactNode> {
  return async function DrawnPage(props) {
    const [redesign, page] = await Promise.all([
      getDashboardRedesignOn(),
      Page(props),
    ]);
    return <DrawnAs redesign={redesign}>{page}</DrawnAs>;
  };
}
