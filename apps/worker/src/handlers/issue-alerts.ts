import { ISSUE_KIND_LABELS } from '@tipme/contracts';
import { moneyIssuesToTell, type Database } from '@tipme/database';
import { webhookAlert } from './payment-reserve.js';

/** The two Redis commands this needs (an ioredis client has both). */
export interface ToldStore {
  mget(...keys: string[]): Promise<(string | null)[]>;
  set(key: string, value: string, mode: 'PX', ttlMs: number): Promise<unknown>;
}

/** Longer than moneyIssuesToTell looks back, so an issue still open is never told twice. */
const TOLD_FOR_MS = 72 * 60 * 60 * 1000;
/** After a message about a kind, the next about that kind waits and gathers what opened since. */
const KIND_WAITS_MS = 10 * 60 * 1000;

/**
 * Tells staff about new money issues on the alert route: one line with the kind in words and a link
 * to it in Ops, never whose it is or how much. Several of a kind are one line with their number.
 * An issue counts as told only once its message was accepted, so a refused one is tried again a
 * minute later. The caller stops overlap; a worker that dies between the two may repeat one line.
 */
export async function handleIssueAlerts(deps: {
  db: Database;
  redis: ToldStore;
  keyPrefix: string;
  url: string | undefined;
  webOrigin: string;
  now: Date;
  log: (entry: { event: string; kind?: string; error?: string }) => void;
  fetchImpl?: typeof fetch;
  /** Replaced in tests. */
  list?: typeof moneyIssuesToTell;
}): Promise<{ posted: number; issues: number }> {
  const done = { posted: 0, issues: 0 };
  if (!deps.url) return done;
  const issueKey = (id: string) => `${deps.keyPrefix}:issue-told:${id}`;
  const kindKey = (kind: string) => `${deps.keyPrefix}:issue-kind-told:${kind}`;
  const open = await (deps.list ?? moneyIssuesToTell)(deps.db, {
    now: deps.now,
  });
  if (open.length === 0) return done;
  const told = await deps.redis.mget(...open.map(({ id }) => issueKey(id)));
  const byKind = new Map<string, string[]>();
  open.forEach(({ id, kind }, i) => {
    if (!told[i]) byKind.set(kind, [...(byKind.get(kind) ?? []), id]);
  });
  if (byKind.size === 0) return done;
  const waits = await deps.redis.mget(...[...byKind.keys()].map(kindKey));
  const post = webhookAlert({
    url: deps.url,
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
  });
  const inbox = `${new URL(deps.webOrigin).origin}/ops/issues`;
  for (const [i, [kind, ids]] of [...byKind].entries()) {
    if (waits[i]) continue;
    const words = ISSUE_KIND_LABELS[kind] ?? kind;
    try {
      await post(
        ids.length === 1
          ? `Money issue in Ops: ${words}. ${inbox}/${ids[0]}`
          : `${ids.length} new money issues in Ops: ${words}. ${inbox}`,
      );
    } catch (error) {
      // webhookAlert's own fixed words: the address is never in them.
      deps.log({
        event: 'issue_alerts.not_posted',
        kind,
        error: error instanceof Error ? error.message : 'alert_route_failed',
      });
      continue;
    }
    for (const id of ids)
      await deps.redis.set(issueKey(id), '1', 'PX', TOLD_FOR_MS);
    await deps.redis.set(kindKey(kind), '1', 'PX', KIND_WAITS_MS);
    done.posted += 1;
    done.issues += ids.length;
  }
  return done;
}
