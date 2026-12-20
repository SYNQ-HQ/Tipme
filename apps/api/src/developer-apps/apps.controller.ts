import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  OAUTH_CLIENT_ID_PATTERN,
  oauthAppInputSchema,
  oauthAppUpdateSchema,
  oauthDeleteSchema,
  oauthReviewRequestSchema,
  oauthRollSecretSchema,
  type ApiDataResponse,
  type OAuthAppInput,
  type OAuthAppList,
  type OAuthAppSaved,
  type OAuthAppUpdate,
  type OAuthAppView,
} from '@tipme/contracts';
import {
  createOAuthApp,
  deleteOAuthApp,
  findOwnerApp,
  listOwnerApps,
  rollOAuthAppSecret,
  sendForReview,
  updateOAuthApp,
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
import { DeveloperOpenGuard } from '../developer-webhooks/developer-open.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import {
  ValidationFailedException,
  ZodValidationPipe,
} from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { OAuthAppsOpenGuard } from './oauth-apps-open.guard.js';

const clientIdOf = (raw: string): string => {
  if (!OAUTH_CLIENT_ID_PATTERN.test(raw))
    throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
  return raw;
};

/**
 * Dashboard → Developers → Apps (public API step 8, boards A1–A4): the account's OAuth apps. Open
 * while Developers is (either API switch) and `oauth_apps` is on; signed in, CSRF on writes. The
 * client secret and the app webhook secrets are answered once, when made or rolled, and never logged.
 */
@Controller('v1/me/developer/apps')
@UseGuards(DeveloperOpenGuard, OAuthAppsOpenGuard, SessionGuard, CsrfGuard)
export class DeveloperAppsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<OAuthAppList>> {
    return { data: await listOwnerApps(this.database.db, auth.userId) };
  }

  @Get(':clientId')
  @Header('Cache-Control', 'private, no-store')
  async read(
    @CurrentUser() auth: AuthContext,
    @Param('clientId') raw: string,
  ): Promise<ApiDataResponse<OAuthAppView>> {
    const app = await findOwnerApp(
      this.database.db,
      auth.userId,
      clientIdOf(raw),
    );
    if (!app) throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
    return { data: app };
  }

  @Post()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  @RateLimit('developer_apps')
  async create(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(oauthAppInputSchema)) body: OAuthAppInput,
  ): Promise<ApiDataResponse<OAuthAppSaved>> {
    return {
      data: await createOAuthApp(this.database.db, this.sealing, {
        ownerUserId: auth.userId,
        input: body,
      }),
    };
  }

  @Patch(':clientId')
  @Header('Cache-Control', 'no-store')
  @RateLimit('developer_apps')
  async update(
    @CurrentUser() auth: AuthContext,
    @Param('clientId') raw: string,
    @Body(new ZodValidationPipe(oauthAppUpdateSchema)) body: OAuthAppUpdate,
  ): Promise<ApiDataResponse<OAuthAppSaved>> {
    return {
      data: await updateOAuthApp(this.database.db, this.sealing, {
        ownerUserId: auth.userId,
        clientId: clientIdOf(raw),
        patch: body,
      }),
    };
  }

  @Post(':clientId/roll-secret')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RateLimit('developer_apps')
  async roll(
    @CurrentUser() auth: AuthContext,
    @Param('clientId') raw: string,
    @Body(new ZodValidationPipe(oauthRollSecretSchema))
    body: z.infer<typeof oauthRollSecretSchema>,
  ): Promise<ApiDataResponse<OAuthAppSaved>> {
    return {
      data: await rollOAuthAppSecret(this.database.db, {
        ownerUserId: auth.userId,
        clientId: clientIdOf(raw),
        keepOld: body.keepOld,
      }),
    };
  }

  @Post(':clientId/review')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RateLimit('developer_apps')
  async review(
    @CurrentUser() auth: AuthContext,
    @Param('clientId') raw: string,
    @Body(new ZodValidationPipe(oauthReviewRequestSchema))
    body: z.infer<typeof oauthReviewRequestSchema>,
  ): Promise<ApiDataResponse<OAuthAppView>> {
    return {
      data: await sendForReview(this.database.db, {
        ownerUserId: auth.userId,
        clientId: clientIdOf(raw),
        note: body.note,
      }),
    };
  }

  /** The board's delete asks for the app's name typed exactly (A2), checked here too. */
  @Delete(':clientId')
  @HttpCode(204)
  @RateLimit('developer_apps')
  async remove(
    @CurrentUser() auth: AuthContext,
    @Param('clientId') raw: string,
    @Body(new ZodValidationPipe(oauthDeleteSchema))
    body: z.infer<typeof oauthDeleteSchema>,
  ): Promise<void> {
    const clientId = clientIdOf(raw);
    const app = await findOwnerApp(this.database.db, auth.userId, clientId);
    if (!app) throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
    if (body.name !== app.name) throw new ValidationFailedException(['name']);
    await deleteOAuthApp(this.database.db, auth.userId, clientId);
  }
}
