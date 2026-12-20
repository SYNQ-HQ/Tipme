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
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  OAUTH_CLIENT_ID_PATTERN,
  oauthAppCreateSchema,
  oauthAppUpdateSchema,
  oauthDeleteSchema,
  oauthReviewRequestSchema,
  oauthRollSecretSchema,
  type ApiDataResponse,
  type OAuthAppCreate,
  type OAuthAppList,
  type OAuthAppSaved,
  type OAuthAppUpdate,
  type OAuthAppView,
} from '@tipme/contracts';
import {
  publicAppLogo,
  createOAuthApp,
  deleteOAuthApp,
  findOwnerApp,
  listOwnerApps,
  rollOAuthAppSecret,
  saveAppLogo,
  sendForReview,
  updateOAuthApp,
  type LiveKeyConfirm,
  type MailSealing,
} from '@tipme/database';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { held } from '../developer-dashboard/api-keys.controller.js';
import { readUpload, reencodeTo, withSlot } from '../profiles/image-upload.js';
import { DeveloperOpenGuard } from '../developer-webhooks/developer-open.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import {
  ValidationFailedException,
  ZodValidationPipe,
} from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { OAuthAppsOpenGuard } from './oauth-apps-open.guard.js';

/** App logos (fix round 1): 256×256, re-encoded like every page photo (image-upload.ts). */
const toLogo = reencodeTo(256, 256);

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
    @Inject(API_CONFIG) private readonly config: ApiConfig,
  ) {}

  /**
   * The live key code a client secret needs (fix round 1, I-1): one secret works for test and live
   * connections, so making or rolling one is gated like a live key.
   */
  private confirm(code: string | undefined): LiveKeyConfirm {
    if (code === undefined) throw new CodedHttpException(400, 'CODE_INVALID');
    return {
      code,
      secret: this.config.AUTH_CODE_SECRET,
      sealing: this.sealing,
    };
  }

  /**
   * A logo for the app form (fix round 1): JPEG, PNG or WebP up to 5 MB, re-encoded to a 256×256
   * WebP with no metadata. Answers its id, which an app or an edit then names (only its uploader can).
   */
  @Put('logo')
  @HttpCode(201)
  @RateLimit('avatars')
  async logo(
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ): Promise<ApiDataResponse<{ id: string }>> {
    const upload = await readUpload(request);
    const webp = await withSlot(() => toLogo(upload));
    return {
      data: {
        id: await saveAppLogo(this.database.db, {
          ownerUserId: auth.userId,
          webp,
        }),
      },
    };
  }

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
    @Body(new ZodValidationPipe(oauthAppCreateSchema)) body: OAuthAppCreate,
  ): Promise<ApiDataResponse<OAuthAppSaved>> {
    const { emailCode, ...input } = body;
    return {
      data: await held(() =>
        createOAuthApp(this.database.db, this.sealing, {
          ownerUserId: auth.userId,
          input,
          // A server app's secret, or a live webhook address (fix round 2), takes the live key gates.
          ...(input.kind === 'server' || input.webhookUrlLive !== null
            ? { confirm: this.confirm(emailCode) }
            : {}),
        }),
      ),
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
    const { emailCode, ...patch } = body;
    return {
      data: await held(() =>
        updateOAuthApp(this.database.db, this.sealing, {
          ownerUserId: auth.userId,
          clientId: clientIdOf(raw),
          patch,
          // A new live webhook address gets every connected account's live events (fix round 2):
          // the hold, the emailed code and the notice, as a client secret. A session alone is refused.
          gateLiveWebhook: true,
          ...(emailCode === undefined
            ? {}
            : { confirm: this.confirm(emailCode) }),
        }),
      ),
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
    const clientId = clientIdOf(raw);
    return {
      data: await held(() =>
        rollOAuthAppSecret(this.database.db, {
          ownerUserId: auth.userId,
          clientId,
          keepOld: body.keepOld,
          confirm: this.confirm(body.emailCode),
        }),
      ),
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

/**
 * App logos, public (fix round 1): the consent screen shows them signed out, and Ops sees a waiting
 * change's. An id is an unguessable UUID the server made; the bytes are its own re-encoding.
 */
@Controller('v1/app-logos')
export class AppLogosController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get(':file')
  @Header('X-Content-Type-Options', 'nosniff')
  async serve(
    @Param('file') file: string,
    @Res() response: Response,
  ): Promise<void> {
    const id = /^([0-9a-f-]{36})\.webp$/.exec(file)?.[1];
    const bytes = id ? await publicAppLogo(this.database.db, id) : null;
    if (!bytes) throw new CodedHttpException(404, 'NOT_FOUND');
    // Five minutes, never immutable (fix round 2, N-3): a suspended or deleted app's logo stops
    // being served, and caches let go of it soon after.
    response
      .status(200)
      .setHeader('Content-Type', 'image/webp')
      .setHeader('Cache-Control', 'public, max-age=300')
      .setHeader('Content-Security-Policy', "default-src 'none'")
      .end(bytes);
  }
}
