import { fireEvent } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';

type Said = { status?: number; body?: unknown };
/** TipMe's server, as far as a test needs it: the address, word for word, answers. Put back `fetch` after. */
export function server(
  says: Record<string, Said | (() => Said | Promise<Said>)>,
) {
  const asked: { to: string; init: RequestInit | undefined }[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const to = `${init?.method ?? 'GET'} ${input.replace(/^https:\/\/\w+\.test/, '')}`;
    asked.push({ to, init });
    const found = says[to];
    const {
      status = 404,
      body = { error: { code: 'NOT_FOUND', message: 'x' } },
    } = typeof found === 'function' ? await found() : (found ?? {});
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return asked;
}
export const says = (data: unknown): Said => ({ status: 200, body: { data } });
export const refuses = (status: number, code: string): Said => ({
  status,
  body: { error: { code, message: 'x' } },
});
export const SIGNED_OUT = refuses(401, 'UNAUTHENTICATED');

export const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
export const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
/** What was sent to one address, each time. */
export const bodies = (asked: ReturnType<typeof server>, to: string) =>
  asked
    .filter((one) => one.to === to)
    .map((one) => JSON.parse(one.init?.body as string) as unknown);
