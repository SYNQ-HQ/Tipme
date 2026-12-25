// What the web server does when a read that decides someone's dashboard fails (review of the trial, 25
// Dec 2026): the last answer stands, so a slow or limited read never changes a look mid-visit. Per web
// instance, in memory only. Relative imports only: node --test reads this file.

/** A read whose failures give its last answer; with none yet, the failure itself. */
export function keepLastAnswer<T>(read: () => Promise<T>): () => Promise<T> {
  let last: { answer: T } | null = null;
  return async () => {
    try {
      last = { answer: await read() };
    } catch (error) {
      if (!last) throw error;
    }
    return last.answer;
  };
}

/** Far more than a trial's people; the oldest goes first. */
const KEPT = 500;

/**
 * Whether a trial ticket still draws the redesign. Asked on every load, so a move or a removal takes
 * effect at once; asks at the same moment share one read. When the API can't say, its last answer for
 * the ticket stands. With none it is yes: a browser only holds a ticket the API gave it while the answer
 * was yes, and this decides a look, never what anyone may do.
 */
export function createTicketReader(
  read: (ticket: string) => Promise<unknown>,
): (ticket: string) => Promise<{ on: boolean }> {
  const known = new Map<string, boolean>();
  const asking = new Map<string, Promise<{ on: boolean }>>();
  return (ticket) => {
    const pending =
      asking.get(ticket) ??
      read(ticket)
        .then((answer) => {
          const on = (answer as { on?: unknown } | null | undefined)?.on;
          if (typeof on !== 'boolean') throw new Error('unreadable');
          known.delete(ticket);
          known.set(ticket, on);
          const [oldest] = known.keys();
          if (known.size > KEPT && oldest !== undefined) known.delete(oldest);
          return { on };
        })
        .catch(() => ({ on: known.get(ticket) ?? true }))
        .finally(() => asking.delete(ticket));
    asking.set(ticket, pending);
    return pending;
  };
}
