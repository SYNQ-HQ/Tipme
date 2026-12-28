import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  tipInviteCodeSchema,
  tipInviteCreateSchema,
  tipInviteEmailSchema,
  type ApiDataResponse,
  type JoinedTipInvite,
  type MyTipInvite,
  type MyTipInvites,
  type OpenedTipInvite,
  type TipInviteCodeRequest,
  type TipInviteCreateRequest,
  type TipInviteEmailRequest,
} from '@tipme/contracts';
import {
  cancelTipInvite,
  createTipInvite,
  joinTipInvite,
  myTipInvites,
  openTipInvite,
  reportTipInvite,
  setTipInviteEmail,
} from '@tipme/database';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { RateLimit, RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { TipInviteBrowser } from './tip-invite-browser.service.js';
import { TipInvitesEnabledGuard } from './tip-invites-enabled.guard.js';

const idPipe = new ZodValidationPipe(z.uuid());

/**
 * Invites to get a tip (owner, 28 Dec 2026), signed in or not. No money moves here. An invite's code is
 * the only thing a stranger needs, so it travels in bodies and never in an address, and no route logs a
 * code, a name, an email or a cookie. With the `tip_invites` switch off every route is a 404, before the
 * rate limit. Only the signed-out supporter's own list says whether an email was left, never which.
 */
@Controller('v1/tip-invites')
@UseGuards(TipInvitesEnabledGuard)
export class TipInvitesController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(TipInviteBrowser) private readonly browser: TipInviteBrowser,
    @Inject(RateLimitGuard) private readonly limits: RateLimitGuard,
  ) {}

  /** The caller's own ready and waiting invites, and what they need to make one. */
  @Get()
  @RateLimit('tip_invites_read')
  @Header('Cache-Control', 'no-store')
  async mine(@Req() request: Request): Promise<ApiDataResponse<MyTipInvites>> {
    return {
      data: await myTipInvites(this.database.db, {
        caller: await this.browser.caller(request),
        now: new Date(),
      }),
    };
  }

  /** Makes one. Nothing is charged, held or sent. */
  @Post()
  @RateLimit('tip_invites_make')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async make(
    @Body(new ZodValidationPipe(tipInviteCreateSchema))
    body: TipInviteCreateRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<MyTipInvite>> {
    return {
      data: await createTipInvite(this.database.db, {
        caller: await this.browser.maker(request, response),
        recipientName: body.recipientName,
        supporterName: body.supporterName ?? null,
        amountMinor: BigInt(body.amountMinor),
        now: new Date(),
      }),
    };
  }

  /** What the person opening a link sees. */
  @Post('open')
  @HttpCode(200)
  @RateLimit('tip_invites_read')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async open(
    @Body(new ZodValidationPipe(tipInviteCodeSchema))
    body: TipInviteCodeRequest,
    @Req() request: Request,
  ): Promise<ApiDataResponse<OpenedTipInvite>> {
    return {
      data: await openTipInvite(this.database.db, {
        code: body.code,
        caller: await this.browser.caller(request),
        now: new Date(),
      }),
    };
  }

  /**
   * "Make my page", "I already have one" and "Yes, tell …". Signed in, the invite is used now. Signed
   * out, it is remembered in this browser for a day and used once they have signed up.
   */
  @Post('join')
  @HttpCode(200)
  @RateLimit('tip_invites_act')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async join(
    @Body(new ZodValidationPipe(tipInviteCodeSchema))
    body: TipInviteCodeRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<JoinedTipInvite>> {
    const { userId, browserHash } = await this.browser.caller(request);
    if (!userId) {
      this.browser.remember(response, body.code);
      return { data: { state: 'sign_up' } };
    }
    await this.limits.consumeTipInvite('tip_invite_joins', userId);
    return {
      data: await joinTipInvite(this.database.db, this.browser.sealing, {
        code: body.code,
        userId,
        browserHash,
        now: new Date(),
      }),
    };
  }

  /** "I don't know this person". The same answer whatever the code. */
  @Post('report')
  @HttpCode(200)
  @RateLimit('tip_invites_act')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async report(
    @Body(new ZodValidationPipe(tipInviteCodeSchema))
    body: TipInviteCodeRequest,
    @Req() request: Request,
  ): Promise<ApiDataResponse<{ ok: true }>> {
    await reportTipInvite(this.database.db, {
      code: body.code,
      caller: await this.browser.caller(request),
      now: new Date(),
    });
    return { data: { ok: true } };
  }

  /** One email when the page is ready, for someone without a page. The answer never says anything of it. */
  @Post(':id/email')
  @HttpCode(200)
  @RateLimit('tip_invites_act')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async email(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(tipInviteEmailSchema))
    body: TipInviteEmailRequest,
    @Req() request: Request,
  ): Promise<ApiDataResponse<{ ok: true }>> {
    const caller = await this.browser.caller(request);
    await this.limits.consumeTipInvite('tip_invite_email', body.email);
    await setTipInviteEmail(this.database.db, this.browser.sealing, {
      caller,
      id,
      email: body.email,
      now: new Date(),
    });
    return { data: { ok: true } };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RateLimit('tip_invites_act')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async cancel(
    @Param('id', idPipe) id: string,
    @Req() request: Request,
  ): Promise<ApiDataResponse<{ ok: true }>> {
    await cancelTipInvite(this.database.db, {
      caller: await this.browser.caller(request),
      id,
      now: new Date(),
    });
    return { data: { ok: true } };
  }
}
