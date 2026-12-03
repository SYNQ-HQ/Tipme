import {
  Body,
  Controller,
  Header,
  HttpCode,
  Inject,
  Optional,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  accountResetTokenSchema,
  type AccountResetConfirmResult,
  type AccountResetDeclineResult,
  type AccountResetPreview,
  type ApiDataResponse,
} from '@tipme/contracts';
import {
  confirmAccountReset,
  declineAccountReset,
  previewAccountReset,
  type MailSealing,
  type PhotoStore,
} from '@tipme/database';
import type { z } from 'zod';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import {
  PAYOUT_PROVIDERS_TOKEN,
  type PayoutProviderSet,
} from '../checkout/payment-provider.provider.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import {
  PARTNER_QUOTE_CACHE,
  type RedisPartnerQuoteCache,
} from '../infra/partner-quote-cache.js';
import { LIVE_PUBLISHER, type PublishLive } from '../live/live-publisher.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { PHOTO_STORE } from './photo-store.provider.js';
import { ProfileRevalidator } from './revalidate.js';

type TokenBody = z.infer<typeof accountResetTokenSchema>;

/**
 * The person's side of an account reset (spec 2026-11-27 §5.4–§5.5): the emailed link's page reads,
 * confirms or declines it, signed in to the same account. The token comes in the POST body only,
 * never a query string, and is never logged. Each answer is a state (a refusal included), so the
 * page can say what happened; a link for anyone else is one neutral `invalid`.
 */
@Controller('v1/me/account-reset')
@UseGuards(SessionGuard, CsrfGuard)
export class AccountResetController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(ProfileRevalidator)
    private readonly revalidator: ProfileRevalidator,
    @Inject(LIVE_PUBLISHER) private readonly publishLive: PublishLive,
    @Inject(PARTNER_QUOTE_CACHE)
    private readonly partnerCache: Pick<RedisPartnerQuoteCache, 'invalidate'>,
    /** Every configured provider: an archived account's cached quotes go at each one. */
    @Inject(PAYOUT_PROVIDERS_TOKEN)
    private readonly providers: PayoutProviderSet,
    @Optional()
    @Inject(PHOTO_STORE)
    private readonly photos: PhotoStore | null = null,
  ) {}

  /** What the link would do now, and why a confirm would be refused; changes nothing. */
  @Post('preview')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('auth_verify')
  async preview(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(accountResetTokenSchema)) body: TokenBody,
  ): Promise<ApiDataResponse<AccountResetPreview>> {
    return {
      data: await previewAccountReset(this.database.db, {
        token: body.token,
        userId: auth.userId,
      }),
    };
  }

  /**
   * Resets the page. After the commit, as the delete route does: the public page refreshes, the
   * person's other tabs re-read (sessions are kept, so no sessions signal), and when a never-used
   * payment account was archived, every provider's cached quote for them is dropped (spec §4.3).
   */
  @Post('confirm')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('auth_verify')
  async confirm(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(accountResetTokenSchema)) body: TokenBody,
  ): Promise<ApiDataResponse<AccountResetConfirmResult>> {
    const result = await confirmAccountReset(this.database.db, {
      token: body.token,
      userId: auth.userId,
      sealing: this.sealing,
      ...(this.photos ? { photos: this.photos } : {}),
    });
    if (result.state === 'done' && result.handle) {
      this.revalidator.revalidate(result.handle);
      for (const type of [
        'profile.changed',
        'payments.changed',
        'account.changed',
      ] as const)
        void this.publishLive({ to: { user: auth.userId }, type });
      if (result.archived && result.profileId)
        await this.dropCachedQuotes(result.profileId);
    }
    return {
      data: {
        state: result.state,
        ...(result.handle !== undefined ? { handle: result.handle } : {}),
        ...(result.refusal !== undefined ? { refusal: result.refusal } : {}),
      },
    };
  }

  /**
   * The archived account's figures must not be quoted again: the next quote at every configured
   * provider asks afresh. A store failure is a miss there, never an error here.
   */
  private async dropCachedQuotes(profileId: string): Promise<void> {
    await Promise.all(
      [this.providers.active, ...this.providers.withdrawOnly].map((provider) =>
        this.partnerCache.invalidate({ provider: provider.name, profileId }),
      ),
    );
  }

  /** Cancels the link: nothing on the page changes. */
  @Post('decline')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('auth_verify')
  async decline(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(accountResetTokenSchema)) body: TokenBody,
  ): Promise<ApiDataResponse<AccountResetDeclineResult>> {
    return {
      data: await declineAccountReset(this.database.db, {
        token: body.token,
        userId: auth.userId,
      }),
    };
  }
}
