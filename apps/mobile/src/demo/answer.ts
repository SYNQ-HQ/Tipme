import { later } from './dates';

export type Ask = {
  path: string;
  query: URLSearchParams;
  match: RegExpExecArray;
  body: Record<string, unknown>;
};
/** What the API would say: `{ data }`, or `{ error }` with its status. */
export type DemoAnswer = {
  status?: number;
  data?: unknown;
  meta?: unknown;
  error?: { code: string; [more: string]: unknown };
};
/**
 * One area's part of the demo (demo/parts). `reads` are recorded answers, by the path asked for, with its
 * question if the answer depends on it. `routes` answer the rest: a list that can be filtered, or a change
 * worth trying in a demo. A part keeps what was changed in its own memory until the demo is left (`reset`).
 */
export type DemoPart = {
  reads?: Record<string, unknown>;
  routes?: [
    method: string,
    path: RegExp,
    answer: (ask: Ask) => DemoAnswer | Promise<DemoAnswer>,
  ][];
  reset?: () => void;
};

const reply = ({ status = 200, ...body }: DemoAnswer) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function bodyOf(init?: RequestInit): Record<string, unknown> {
  if (typeof init?.body !== 'string') return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** `refused`: a change the demo doesn't act out. The app then says that nothing was saved. */
export async function answerFrom(
  parts: readonly DemoPart[],
  full: string,
  init?: RequestInit,
): Promise<{ response: Response; refused: boolean }> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const [path = '', question = ''] = full.split('?');
  for (const { routes = [] } of parts)
    for (const [verb, pattern, answer] of routes) {
      const match = verb === method ? pattern.exec(path) : null;
      if (!match) continue;
      const given = await answer({
        path,
        query: new URLSearchParams(question),
        match,
        body: bodyOf(init),
      });
      return { response: reply(later(given)), refused: false };
    }
  if (method !== 'GET')
    return {
      response: reply({ status: 403, error: { code: 'DEMO_ONLY' } }),
      refused: true,
    };
  for (const key of [full, path])
    for (const { reads = {} } of parts)
      if (key in reads)
        return {
          response: reply(later(reads[key] as DemoAnswer)),
          refused: false,
        };
  return {
    response: reply({ status: 404, error: { code: 'NOT_FOUND' } }),
    refused: false,
  };
}
