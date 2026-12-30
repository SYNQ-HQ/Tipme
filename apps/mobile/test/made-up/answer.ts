import { later } from './dates';

export type Ask = {
  path: string;
  query: URLSearchParams;
  match: RegExpExecArray;
  body: Record<string, unknown>;
};
/** What the API would say: `{ data }`, or `{ error }` with its status. */
export type MadeUpAnswer = {
  status?: number;
  data?: unknown;
  meta?: unknown;
  error?: { code: string; [more: string]: unknown };
};
/**
 * One area's part of the made-up server (parts/). `reads` are recorded answers, by the path asked for, with its
 * question if the answer depends on it. `routes` answer the rest: a list that can be filtered, or a change
 * a test makes. A part keeps what was changed in its own memory until the next test (`reset`).
 */
export type MadeUpPart = {
  reads?: Record<string, unknown>;
  routes?: [
    method: string,
    path: RegExp,
    answer: (ask: Ask) => MadeUpAnswer | Promise<MadeUpAnswer>,
  ][];
  reset?: () => void;
};

const reply = ({ status = 200, ...body }: MadeUpAnswer) =>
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

/** A change no part acts out is refused, never pretended. */
export async function answerFrom(
  parts: readonly MadeUpPart[],
  full: string,
  init?: RequestInit,
): Promise<Response> {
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
      return reply(later(given));
    }
  if (method !== 'GET')
    return reply({ status: 403, error: { code: 'NOT_ACTED_OUT' } });
  for (const key of [full, path])
    for (const { reads = {} } of parts)
      if (key in reads) return reply(later(reads[key] as MadeUpAnswer));
  return reply({ status: 404, error: { code: 'NOT_FOUND' } });
}
