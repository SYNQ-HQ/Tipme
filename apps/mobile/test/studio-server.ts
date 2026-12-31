import type { MyStudio, StudioDocument } from '@tipme/contracts';
import { startOver } from './made-up';

// The made-up studio (Adaeze's), with a server a test can watch, change or stand in for.
const answerMadeUp = globalThis.fetch;
export function putBack(): void {
  globalThis.fetch = answerMadeUp;
  startOver();
}

export const refusal = (status: number, code: string) =>
  new Response(JSON.stringify({ error: { code, message: 'No' } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
export type Asked = {
  path: string;
  body: { draft?: StudioDocument; design?: string };
};
/** Every change the studio sends; `answer` may stand in for the server, or `pass` the call on to it later. */
export function watch(
  answer: (
    call: string,
    pass: () => Promise<Response>,
  ) => Promise<Response> | null = () => null,
): Asked[] {
  const asked: Asked[] = [];
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    const method = init?.method ?? 'GET';
    if (method !== 'GET' && path.startsWith('/v1/me/studio'))
      asked.push({
        path: `${method} ${path}`,
        body: JSON.parse((init?.body as string | undefined) ?? '{}') as object,
      });
    const pass = () => before(input, init);
    return answer(`${method} ${path}`, pass) ?? pass();
  }) as typeof fetch;
  return asked;
}
/** Adaeze's studio, changed before the app reads it. */
export function serve(change: (studio: MyStudio) => MyStudio) {
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const response = await answerMadeUp(input, init);
    if (init?.method && init.method !== 'GET') return response;
    if (new URL(input).pathname !== '/v1/me/studio') return response;
    const { data } = (await response.json()) as { data: MyStudio };
    return new Response(JSON.stringify({ data: change(data) }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}
