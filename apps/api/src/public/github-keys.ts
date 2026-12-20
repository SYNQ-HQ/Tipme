import { z } from 'zod';

const DAY_MS = 24 * 3_600_000;
const REFETCH_MS = 60_000;
const TIMEOUT_MS = 5_000;

const listingSchema = z.object({
  public_keys: z.array(
    z.object({ key_identifier: z.string().min(1), key: z.string().min(1) }),
  ),
});

export interface GithubScanningKeysOptions {
  url: string;
  /** Optional token, sent only to `url`, so GitHub's unauthenticated rate limit can't bite. */
  token?: string | undefined;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

/**
 * GitHub's public keys for secret scanning reports (public API step 10), from its meta API. The list
 * is kept 24 hours in this process; an id it doesn't hold (GitHub rotated its key) fetches the list
 * again, at most once a minute, so made-up ids can't turn into a stream of requests to GitHub. A
 * failed or slow fetch (5 s) gives null: the report is refused and GitHub sends it again later.
 */
export class GithubScanningKeys {
  private keys = new Map<string, string>();
  private fetchedAt: number | null = null;
  private lastRefetch = Number.NEGATIVE_INFINITY;
  private failedAt = Number.NEGATIVE_INFINITY;
  /** The fetch under way, shared by every report that arrives while it runs (review m3). */
  private inFlight: Promise<void> | null = null;
  private readonly fetchFn: typeof globalThis.fetch;
  private readonly now: () => number;

  constructor(private readonly options: GithubScanningKeysOptions) {
    this.fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.now = options.now ?? Date.now;
  }

  async keyFor(id: string): Promise<string | null> {
    if (this.inFlight) await this.inFlight;
    const now = this.now();
    const stale = this.fetchedAt === null || now - this.fetchedAt > DAY_MS;
    // While GitHub doesn't answer, at most one try a minute.
    if (stale) {
      if (now - this.failedAt >= REFETCH_MS) await this.refresh(now);
    } else if (!this.keys.has(id) && now - this.lastRefetch >= REFETCH_MS) {
      this.lastRefetch = now;
      await this.refresh(now);
    }
    return this.keys.get(id) ?? null;
  }

  private refresh(now: number): Promise<void> {
    this.inFlight ??= this.fetchList(now).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async fetchList(now: number): Promise<void> {
    try {
      const response = await this.fetchFn(this.options.url, {
        headers: {
          accept: 'application/json',
          ...(this.options.token
            ? { authorization: `Bearer ${this.options.token}` }
            : {}),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error('not ok');
      const parsed = listingSchema.parse(await response.json());
      this.keys = new Map(
        parsed.public_keys.map((k) => [k.key_identifier, k.key]),
      );
      this.fetchedAt = now;
    } catch {
      // Kept as it was: the caller refuses the report, and GitHub sends it again later.
      this.failedAt = now;
    }
  }
}

export const GITHUB_SCANNING_KEYS = Symbol('GITHUB_SCANNING_KEYS');
