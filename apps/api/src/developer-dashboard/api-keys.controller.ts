import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  apiKeyCreateSchema,
  apiKeyRollSchema,
  developerModeQuerySchema,
  type ApiDataResponse,
  type ApiKeyMode,
  type ApiKeyRolled,
  type ApiKeyView,
  type ApiKeyWithSecret,
} from '@tipme/contracts';
import {
  checkApiKeyInput,
  createApiKey,
  findOwnApiKey,
  listApiKeys,
  OperationError,
  requestDeveloperLiveKeyCode,
  revokeApiKey,
  rollApiKey,
  type LiveKeyConfirm,
  type MailSealing,
} from '@tipme/database';
import type { z } from 'zod';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DeveloperOpenGuard } from '../developer-webhooks/developer-open.guard.js';
import {
  CodedHttpException,
  codeRefused,
  CodeWaitException,
  LiveKeyHeldException,
} from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';

const ID = /^key_[0-9A-Za-z]{24}$/;

/**
 * API keys in the dashboard (public API step 6a; board D2; spec "Keys" and "Stays internal"): list,
 * make and roll, signed in, CSRF on every write. A mode answers only while its switch is on (test:
 * `developer_test_mode`, live: `developer_api`); otherwise, and for anyone else's key, as unknown. A
 * whole key is answered once, by the call that made it, and never logged. Making or rolling a live key
 * needs a code emailed to the account first (owner, 18 Dec 2026), is held for 72 hours after an email
 * change, and emails a notice of the new key (review of #542). No editing: to change a key, make a new
 * one and revoke the old (owner, 18 Dec 2026). Revoking is ApiKeyRevokeController's, open whatever the
 * switches say.
 */
@Controller('v1/me/developer/keys')
@UseGuards(DeveloperOpenGuard, SessionGuard, CsrfGuard)
export class ApiKeysController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
  ) {}

  /** The mode's working keys, newest first, then its newest ended ones; never a whole key. */
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentUser() auth: AuthContext,
    @Query(new ZodValidationPipe(developerModeQuerySchema))
    query: z.infer<typeof developerModeQuerySchema>,
  ): Promise<ApiDataResponse<ApiKeyView[]>> {
    await this.modeOpen(query.mode);
    return {
      data: await listApiKeys(this.database.db, auth.userId, query.mode),
    };
  }

  /**
   * Emails the code a live key needs to the account's own verified address. Held for 72 hours after an
   * email change: 409 LIVE_KEY_HELD with `availableFrom`.
   */
  @Post('code')
  @HttpCode(202)
  @RateLimit('auth_code')
  async code(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<{ sent: true }>> {
    await this.modeOpen('live');
    const answer = await requestDeveloperLiveKeyCode(
      this.database.db,
      this.sealing,
      { userId: auth.userId, secret: this.config.AUTH_CODE_SECRET },
    );
    if (answer.status === 'held')
      throw new LiveKeyHeldException(answer.until.toISOString());
    if (answer.status === 'no_email')
      throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
    const refused = codeRefused(answer);
    if (refused) throw refused;
    return { data: { sent: true } };
  }

  /**
   * Makes a key and answers it once. Live: the hold, then the plan's limit for the key's kind (so a
   * full account keeps its code), then the code, the key and the notice in one transaction.
   */
  @Post()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  @RateLimit('developer_keys')
  async create(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(apiKeyCreateSchema))
    body: z.infer<typeof apiKeyCreateSchema>,
  ): Promise<ApiDataResponse<ApiKeyWithSecret>> {
    await this.modeOpen(body.mode);
    const input = {
      name: body.name,
      mode: body.mode,
      kind: body.kind,
      scopes: body.scopes,
      allowedOrigins: body.allowedOrigins ?? [],
      returnUrls: body.returnUrls ?? [],
    };
    checkApiKeyInput(input);
    const { key, id } = await held(() =>
      createApiKey(this.database.db, {
        userId: auth.userId,
        ...input,
        ...(body.mode === 'live'
          ? { confirm: this.confirm(body.emailCode) }
          : {}),
      }),
    );
    const view = await findOwnApiKey(this.database.db, auth.userId, id);
    return { data: { ...view!, key } };
  }

  /**
   * A new key like this one, answered once; the old key works 24 more hours, or stops now. Rolling a
   * live key makes a live key, so it needs the emailed code and is held like making one. A 24-hour roll
   * while another key of that mode and kind is in its 24 hours: 409 API_KEY_ROLL_RUNNING.
   */
  @Post(':id/roll')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RateLimit('developer_keys')
  async roll(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(apiKeyRollSchema))
    body: z.infer<typeof apiKeyRollSchema>,
  ): Promise<ApiDataResponse<ApiKeyRolled>> {
    const own = await this.own(auth, id);
    if (own.status !== 'active')
      throw new CodedHttpException(404, 'API_KEY_NOT_FOUND');
    const { key, created, previous } = await held(() =>
      rollApiKey(this.database.db, {
        userId: auth.userId,
        publicId: id,
        old: body.old,
        ...(own.mode === 'live'
          ? { confirm: this.confirm(body.emailCode) }
          : {}),
      }),
    );
    return { data: { ...created, key, previous } };
  }

  private confirm(code: string | undefined): LiveKeyConfirm {
    if (code === undefined) throw new CodedHttpException(400, 'CODE_INVALID');
    return {
      code,
      secret: this.config.AUTH_CODE_SECRET,
      sealing: this.sealing,
    };
  }

  /** Test answers while `developer_test_mode` is on, live while `developer_api` is on. */
  private async modeOpen(mode: ApiKeyMode): Promise<void> {
    const open = await this.switches.on(
      mode === 'test' ? 'developer_test_mode' : 'developer_api',
    );
    if (!open) throw new CodedHttpException(404, 'NOT_FOUND');
  }

  /** The account's own key, in a mode that is open; anything else reads as not found. */
  private async own(auth: AuthContext, id: string): Promise<ApiKeyView> {
    const key = ID.test(id)
      ? await findOwnApiKey(this.database.db, auth.userId, id)
      : null;
    if (!key) throw new CodedHttpException(404, 'API_KEY_NOT_FOUND');
    await this.modeOpen(key.mode);
    return key;
  }
}

/**
 * LIVE_KEY_HELD with when live keys can be made again, SIGN_IN_LOCKED with when the lock ends; other
 * refusals as the filter maps them.
 */
export async function held<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (
      error instanceof OperationError &&
      error.code === 'LIVE_KEY_HELD' &&
      error.detail
    )
      throw new LiveKeyHeldException(error.detail);
    // Too many wrong live key codes: the 429 says when the lock ends (review of #550, m2).
    if (
      error instanceof OperationError &&
      error.code === 'CODE_LOCKED' &&
      error.detail
    )
      throw new CodeWaitException('SIGN_IN_LOCKED', new Date(error.detail));
    throw error;
  }
}

/**
 * Revoking a key (review of #542, M7): signed in and CSRF, but open whatever the developer switches
 * say, for live and test keys alike, so a leaked key can always be stopped. Never needs a code and is
 * never held. Anyone else's key, or one that no longer works, reads as not found.
 */
@Controller('v1/me/developer/keys')
@UseGuards(SessionGuard, CsrfGuard)
export class ApiKeyRevokeController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  /** Stops the key at once, everywhere (a rolled-out key in its last 24 hours too). */
  @Delete(':id')
  @HttpCode(204)
  async revoke(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<void> {
    if (
      !ID.test(id) ||
      !(await revokeApiKey(this.database.db, id, auth.userId))
    )
      throw new CodedHttpException(404, 'API_KEY_NOT_FOUND');
  }
}
