import type { DemoPart } from '~/demo/answer';
import { giving } from '~/demo/parts/giving';

type Route = NonNullable<DemoPart['routes']>[number];
let added = 0;

/** The path of an answer about the demo's church, as its own part has it. */
export const ORG = 'a1c0de00-0000-4000-8000-000000000001';
export const MINE = `/v1/me/giving/organisations/${ORG}`;
export const MONEY = `/v1/giving/organisations/${ORG}/settlement`;

/** What the server says instead, for one test. */
export function answer(
  method: string,
  path: string,
  what: Route[2],
): jest.Mock {
  const spy = jest.fn(what);
  giving.routes!.unshift([
    method,
    new RegExp(`^${path.replaceAll('/', '\\/')}$`),
    spy as Route[2],
  ]);
  added += 1;
  return spy;
}
export const forgetAnswers = () => {
  giving.routes!.splice(0, added);
  added = 0;
};

/** The demo's church as someone else on its team sees it, or in another state. */
export async function churchAs(change: Record<string, unknown>) {
  const route = giving.routes!.find(
    ([method, path]) => method === 'GET' && path.test(MINE),
  )!;
  const { data } = await route[2]({} as never);
  const church = { ...(data as object), ...change };
  answer('GET', MINE, () => ({ data: church }));
}
