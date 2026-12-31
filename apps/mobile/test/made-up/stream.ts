import type { LiveRecipientType } from '@tipme/contracts';

type Chunk = { done: boolean; value?: Uint8Array };
const open = new Set<(type: string) => void>();

/**
 * The live stream (`/v1/me/events`): it opens at once, says it is ready a moment later, as a real one does,
 * and stays open. Read by promises of its own: Node's streams stall under the pretend clock the screens'
 * tests run on.
 */
export async function madeUpStream(
  _url: string,
  init?: { signal?: AbortSignal },
): Promise<Response> {
  const waiting: Chunk[] = [];
  let read: ((chunk: Chunk) => void) | null = null;
  const send = (chunk: Chunk) => {
    if (read) read(chunk);
    else waiting.push(chunk);
    read = null;
  };
  const say = (type: string) =>
    send({
      done: false,
      value: new TextEncoder().encode(`data: ${JSON.stringify({ type })}\n\n`),
    });
  const close = () => {
    open.delete(say);
    send({ done: true });
  };
  open.add(say);
  init?.signal?.addEventListener('abort', close);
  setTimeout(() => open.has(say) && say('ready'), 30);
  return {
    status: 200,
    ok: true,
    headers: new Headers({ 'content-type': 'text/event-stream' }),
    body: {
      cancel: async () => close(),
      getReader: () => ({
        read: () =>
          new Promise<Chunk>((resolve) => {
            const next = waiting.shift();
            if (next) resolve(next);
            else read = resolve;
          }),
      }),
    },
  } as unknown as Response;
}

/** Tells every open app that something changed, as the server does. */
export const signal = (...types: LiveRecipientType[]): void =>
  open.forEach((say) => types.forEach((type) => say(type)));

export const hangUp = (): void => open.clear();
