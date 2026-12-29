import {
  dollarRateNow,
  dollarTipSettingsInForce,
  featureOn,
  recordDollarRate,
  type Database,
  type DollarRateReading,
  type DollarRateSource,
  type DollarTipSettingsRow,
} from '@tipme/database';
import { isLiveProvider, type PaymentProvider } from '@tipme/payments';
import type { Logger } from '@tipme/observability';
import type { PublicDollarTips } from '@tipme/contracts';
import type { ApiConfig } from '../config.js';
import { effectiveCollectionMode } from './collection-mode.js';

/** How long a supporter's quote waits for the partner's rate. */
const RATE_LIMIT_MS = 5_000;

/** The switches a tip in dollars needs: the feature, TipMe's own payment page, and its new screens. */
const DOLLAR_SWITCHES = [
  'dollar_tips',
  'own_checkout',
  'public_redesign',
] as const;

/**
 * The settings in force while tips in dollars are open on this copy, or null. Never where payments are
 * real: there is no way yet to exchange the dollars (ADR-0018). `dollar_tips` can't be turned on there
 * either (setFeatureSwitch); this holds even if it was. Building the exchange step removes both.
 */
export async function dollarTipsOpen(
  db: Database,
  config: Pick<ApiConfig, 'PAYMENT_PROVIDER' | 'PAYMENTS_LIVE_ENABLED'>,
  now: Date = new Date(),
): Promise<DollarTipSettingsRow | null> {
  if (config.PAYMENTS_LIVE_ENABLED || isLiveProvider(config.PAYMENT_PROVIDER))
    return null;
  const on = await Promise.all(
    DOLLAR_SWITCHES.map((key) => featureOn(db, key)),
  );
  return on.every(Boolean) ? dollarTipSettingsInForce(db, now) : null;
}

/**
 * What a page offers in dollars (spec "Public tip page"): the smallest tip, and one, two and five times
 * it as suggestions. Null unless a quote in dollars could be made for it, except that only the quote
 * asks the partner for its rate.
 */
export async function dollarOffer(
  db: Database,
  config: Pick<ApiConfig, 'PAYMENT_PROVIDER' | 'PAYMENTS_LIVE_ENABLED'>,
  profileId: string,
): Promise<PublicDollarTips | null> {
  const settings = await dollarTipsOpen(db, config);
  if (!settings) return null;
  const mode = await effectiveCollectionMode(
    db,
    profileId,
    config.PAYMENT_PROVIDER,
  );
  if (mode !== 'collect') return null;
  return {
    minMinor: settings.minMinor.toString(),
    amountsMinor: [1n, 2n, 5n].map((n) => (settings.minMinor * n).toString()),
  };
}

type RateProvider = Pick<PaymentProvider, 'readExchangeRate'>;

/**
 * The dollar rate for a quote being made now: the partner's own, never a guess. Quotes asking at the
 * same moment share one request, made outside any database transaction and given five seconds.
 */
export class DollarRates {
  private asking: Promise<DollarRateReading | null> | null = null;

  constructor(
    private readonly db: Database,
    private readonly provider: RateProvider | null,
    /** Whose rate it is, as payment rows record the partner. */
    private readonly source: DollarRateSource,
    private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  /** Null: it can't be read, or it had jumped. Dollar tips are then closed for this quote. */
  async now(settings: DollarTipSettingsRow): Promise<DollarRateReading | null> {
    if (!this.provider?.readExchangeRate) return null;
    const known = await dollarRateNow(this.db, {
      ...this.source,
      settings,
      now: new Date(),
    });
    if (known === 'closed') return null;
    if (known !== 'ask') return known;
    this.asking ??= this.ask(this.provider, settings).finally(() => {
      this.asking = null;
    });
    return this.asking;
  }

  private async ask(
    provider: RateProvider,
    settings: DollarTipSettingsRow,
  ): Promise<DollarRateReading | null> {
    const readAt = new Date();
    let timer: NodeJS.Timeout | undefined;
    try {
      const { rateMinor } = await Promise.race([
        provider.readExchangeRate!({ from: 'USD', to: 'NGN' }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new DollarRateTimeoutError()),
            RATE_LIMIT_MS,
          );
        }),
      ]);
      return await recordDollarRate(this.db, {
        ...this.source,
        rateMinor,
        readAt,
        settings,
      });
    } catch (error) {
      // The error's name only: a message could carry what was sent.
      this.logger.warn({
        event: 'dollar_rate.unreadable',
        error: error instanceof Error ? error.name : typeof error,
      });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

class DollarRateTimeoutError extends Error {
  override name = 'DollarRateTimeoutError';
}
