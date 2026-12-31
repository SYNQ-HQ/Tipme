import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  styleTrySchema,
  suggestionNotNowSchema,
  suggestionsQuerySchema,
  type ApiDataResponse,
  type MySuggestions,
  type StyleTryRequest,
  type SuggestionNotNowRequest,
  type SuggestionsQuery,
} from '@tipme/contracts';
import {
  currentProPrice,
  featureOn,
  mySuggestions,
  myProfileId,
  notNow,
  OperationError,
  pageHandleLower,
  recordStyleTry,
} from '@tipme/database';
import type { StoreReaders } from '@tipme/payments';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { proBillingOpen, proStoreSalesOpen } from './pro-open.js';
import { PRO_CHECKOUT_TOKEN, type ProCheckout } from './pro-provider.js';
import { STORE_READERS_TOKEN } from './store-readers.js';

const NOTHING: MySuggestions = { home: null, priceMinor: null, team: false };

/**
 * One quiet suggestion at a time for the signed-in person (approved 31 Dec 2026, board batch 42).
 * Behind `pro_suggestions`: off, there is nothing to show and nothing is remembered.
 */
@Controller('v1/me/suggestions')
@UseGuards(SessionGuard, CsrfGuard)
export class SuggestionsController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PRO_CHECKOUT_TOKEN) private readonly checkout: ProCheckout,
    @Inject(STORE_READERS_TOKEN) private readonly stores: StoreReaders,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async mine(
    @CurrentUser() auth: AuthContext,
    @Query(new ZodValidationPipe(suggestionsQuerySchema))
    query: SuggestionsQuery,
  ): Promise<ApiDataResponse<MySuggestions>> {
    if (!(await this.on())) return { data: NOTHING };
    const { db } = this.database;
    const profileId = await this.pageOf(auth.userId);
    const [price, canGetPro] = await Promise.all([
      currentProPrice(db),
      this.sold(query.pro ?? 'web', profileId),
    ]);
    const found = await mySuggestions(db, {
      userId: auth.userId,
      profileId,
      priceMinor: price?.amountMinor ?? null,
      canGetPro,
      now: new Date(),
    });
    return {
      data: { ...found, priceMinor: price ? String(price.amountMinor) : null },
    };
  }

  @Post('not-now')
  @HttpCode(204)
  async notNow(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(suggestionNotNowSchema))
    body: SuggestionNotNowRequest,
  ): Promise<void> {
    if (!(await this.on())) return;
    await notNow(this.database.db, {
      userId: auth.userId,
      kind: body.kind,
      now: new Date(),
    });
  }

  @Post('style-tries')
  @HttpCode(204)
  async styleTry(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(styleTrySchema)) body: StyleTryRequest,
  ): Promise<void> {
    if (!(await this.on())) return;
    await recordStyleTry(this.database.db, {
      userId: auth.userId,
      style: body.style,
      now: new Date(),
    });
  }

  private on(): Promise<boolean> {
    return featureOn(this.database.db, 'pro_suggestions');
  }

  /** Null for a login with no page: a business owner may have none. */
  private async pageOf(userId: string): Promise<string | null> {
    try {
      return await myProfileId(this.database.db, userId);
    } catch (error) {
      if (error instanceof OperationError && error.code === 'NO_PAGE')
        return null;
      throw error;
    }
  }

  private async sold(
    where: 'web' | 'phone' | 'no',
    profileId: string | null,
  ): Promise<boolean> {
    if (where === 'no' || !profileId) return false;
    const { db } = this.database;
    if (where === 'phone') return proStoreSalesOpen(db, this.stores);
    return proBillingOpen(
      { db, config: this.config, live: this.checkout.live },
      await pageHandleLower(db, profileId),
    );
  }
}
