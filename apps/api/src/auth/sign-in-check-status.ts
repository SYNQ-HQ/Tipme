import {
  Global,
  Inject,
  Injectable,
  Module,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import type { SignInCheckProblem, SignInCheckState } from '@tipme/contracts';
import { setSignInCheckIssue } from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { LOGGER } from '../tokens.js';
import {
  provePair,
  signInCheckKeys,
  type PairVerdict,
} from './turnstile-siteverify.js';

/** How often this copy looks by itself, and how old a good answer may be before it does. */
const LOOK_MS = 60_000;
const GOOD_FOR_MS = 5 * 60_000;
/** Cloudflare is asked about an unproven pair at most this often, whoever wants the site key. */
const PROVE_AGAIN_MS = 10_000;
/** The longest a page or a sign-in waits for that: the web gives /health/release two seconds. */
const WAIT_MS = 1_500;
/** One lost answer is not an outage: staff hear when none came for this long. */
const OUTAGE_MS = 30_000;

/**
 * What the bot check on sign-in codes is really doing (review of #568, S1 and S2). It holds the site
 * key back until Cloudflare has proven the pair of keys, and while the switch is on but nothing is
 * protected it keeps one staff issue open, closing it once checks work. It never throws: a sign-in must
 * not fail because of it.
 */
@Injectable()
export class SignInCheckStatus implements OnModuleInit, OnApplicationShutdown {
  private timer: ReturnType<typeof setInterval> | null = null;
  private proven = false;
  private proving: Promise<PairVerdict> | null = null;
  private askedAt = -Infinity;
  private last: { state: SignInCheckState; at: number } | null = null;
  private silentSince: number | null = null;
  /** What this copy last wrote; unknown at the start, when an earlier copy may have left one open. */
  private issue: 'unknown' | 'open' | 'none' = 'unknown';

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.look(), LOOK_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** For browsers: null until the pair is proven. Ask only while the switch is on. */
  async siteKey(): Promise<string | null> {
    const keys = signInCheckKeys(this.config);
    if (!keys) return null;
    if (!this.proven && this.mayAskAgain()) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        this.prove(),
        new Promise((resolve) => (timer = setTimeout(resolve, WAIT_MS))),
      ]);
      clearTimeout(timer);
    }
    if (this.proven) return keys.siteKey;
    // Asked a moment ago, perhaps while the switch was off: staff still need to hear.
    if (this.last) void this.tell(this.last.state);
    return null;
  }

  /** Asks Cloudflare about both keys now; calls at the same moment share one answer. */
  prove(): Promise<PairVerdict> {
    const keys = signInCheckKeys(this.config);
    if (!keys) return Promise.resolve('keys_refused');
    this.proving ??= this.provePair(keys)
      .catch((): PairVerdict => 'unreachable')
      .then(async (verdict) => {
        this.askedAt = this.now();
        this.proving = null;
        if (verdict === 'proven') this.proven = true;
        await this.saw(verdict === 'proven' ? 'working' : verdict);
        return verdict;
      });
    return this.proving;
  }

  /** What a check has just shown. */
  async saw(state: SignInCheckState): Promise<void> {
    const at = this.now();
    this.last = { state, at };
    if (state === 'keys_refused') this.proven = false;
    if (state === 'unreachable') this.silentSince ??= at;
    else this.silentSince = null;
    await this.tell(state);
  }

  /** Opens or closes the staff issue to match, writing only when that changes something. */
  private async tell(state: SignInCheckState): Promise<void> {
    try {
      const problem =
        state === 'working' || !(await this.switches.on('sign_in_bot_check'))
          ? null
          : state;
      if (
        problem === 'unreachable' &&
        this.now() - (this.silentSince ?? this.now()) < OUTAGE_MS
      )
        return;
      if (this.issue === (problem ? 'open' : 'none')) return;
      await this.setIssue(problem);
      this.issue = problem ? 'open' : 'none';
    } catch {
      // Tried again the next time anything is seen.
      this.logger.warn({ event: 'auth.sign_in_check_issue_unavailable' });
    }
  }

  /** For the Switches page; null while the switch is off, or when nothing is known yet. */
  async seen(): Promise<{ state: SignInCheckState; seenAt: string } | null> {
    if (!(await this.switches.on('sign_in_bot_check'))) return null;
    if (!signInCheckKeys(this.config)) await this.saw('not_set_up');
    else if (this.stale() && this.mayAskAgain()) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        this.prove(),
        new Promise((resolve) => (timer = setTimeout(resolve, WAIT_MS))),
      ]);
      clearTimeout(timer);
    }
    return (
      this.last && {
        state: this.last.state,
        seenAt: new Date(this.last.at).toISOString(),
      }
    );
  }

  /** Staff turned the switch: whatever any copy wrote before, look again. Off closes the issue. */
  switched(): Promise<void> {
    this.issue = 'unknown';
    return this.look();
  }

  /** The minute's look: finds a fault, or its end, with nobody signing in. */
  async look(): Promise<void> {
    try {
      if (!(await this.switches.on('sign_in_bot_check'))) {
        if (this.issue === 'none') return;
        await this.setIssue(null);
        this.issue = 'none';
      } else if (!signInCheckKeys(this.config)) await this.saw('not_set_up');
      else if (this.stale()) await this.prove();
    } catch {
      this.logger.warn({ event: 'auth.sign_in_check_issue_unavailable' });
    }
  }

  private stale(): boolean {
    return (
      this.last?.state !== 'working' || this.now() - this.last.at >= GOOD_FOR_MS
    );
  }

  private mayAskAgain(): boolean {
    return this.proving !== null || this.now() - this.askedAt >= PROVE_AGAIN_MS;
  }

  // Tests answer for these three.
  protected now(): number {
    return Date.now();
  }

  protected provePair(keys: {
    siteKey: string;
    secret: string;
  }): Promise<PairVerdict> {
    return provePair({ url: this.config.TURNSTILE_VERIFY_URL, ...keys });
  }

  protected async setIssue(problem: SignInCheckProblem | null): Promise<void> {
    await setSignInCheckIssue(this.database.db, { problem, now: new Date() });
  }
}

@Global()
@Module({ providers: [SignInCheckStatus], exports: [SignInCheckStatus] })
export class SignInCheckStatusModule {}
