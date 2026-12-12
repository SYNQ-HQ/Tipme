import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  givingInvitationRequestSchema,
  invitationCodeSchema,
  mayWithdrawSchema,
  type ApiDataResponse,
  type GivingAdminRow,
  type GivingInvitationAccepted,
  type GivingInvitationCreated,
  type GivingInvitationRequest,
  type GivingInvitationRow,
  type InvitationCode,
  type MayWithdrawRequest,
} from '@tipme/contracts';
import {
  acceptGivingInvitation,
  declineGivingInvitation,
  inviteGivingAdmin,
  listGivingAdmins,
  listGivingInvitations,
  removeGivingAdmin,
  revokeGivingInvitation,
  setMayWithdraw,
  type MailSealing,
} from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

/**
 * TipMe Giving, Task 4 (spec §3, §7): an organisation's admins and invitations. Signed in, under
 * `/v1/me/`; every write needs CSRF. Only the owner and HQ admins invite, list and remove; anyone
 * else gets exactly an unknown organisation's answer. A code travels in a body, never a URL. With
 * the `giving` switch off, every route here is an unknown path.
 */
@Controller('v1/me/giving')
@UseGuards(GivingEnabledGuard, SessionGuard, CsrfGuard)
export class GivingAdminsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
  ) {}

  /** The link of a link invitation is in this answer only: just its hash is kept. */
  @Post('organisations/:id/invitations')
  @HttpCode(201)
  @RateLimit('handles')
  @Header('Cache-Control', 'private, no-store')
  async invite(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Body(new ZodValidationPipe(givingInvitationRequestSchema))
    body: GivingInvitationRequest,
  ): Promise<ApiDataResponse<GivingInvitationCreated>> {
    return {
      data: await inviteGivingAdmin(
        this.database.db,
        this.sealing,
        auth.userId,
        organisationId,
        body,
      ),
    };
  }

  @Get('organisations/:id/invitations')
  @Header('Cache-Control', 'private, no-store')
  async invitations(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
  ): Promise<ApiDataResponse<GivingInvitationRow[]>> {
    return {
      data: await listGivingInvitations(
        this.database.db,
        auth.userId,
        organisationId,
      ),
    };
  }

  @Post('organisations/:id/invitations/:invitationId/revoke')
  @HttpCode(204)
  async revoke(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('invitationId') invitationId: string,
  ): Promise<void> {
    await revokeGivingInvitation(
      this.database.db,
      auth.userId,
      organisationId,
      invitationId,
    );
  }

  /** Names as the people's own pages show them; never a phone or an email. */
  @Get('organisations/:id/admins')
  @Header('Cache-Control', 'private, no-store')
  async admins(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
  ): Promise<ApiDataResponse<GivingAdminRow[]>> {
    return {
      data: await listGivingAdmins(
        this.database.db,
        auth.userId,
        organisationId,
      ),
    };
  }

  /** The owner's seat never ends here (GIVING_OWNER_REQUIRED); the row is kept, audited. */
  @Post('organisations/:id/admins/:adminId/remove')
  @HttpCode(204)
  async remove(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('adminId') adminId: string,
  ): Promise<void> {
    await removeGivingAdmin(
      this.database.db,
      auth.userId,
      organisationId,
      adminId,
    );
  }

  /** Owner only: allow or stop an HQ admin withdrawing (spec §8). Audited when it changes. */
  @Put('organisations/:id/admins/:adminId/may-withdraw')
  @HttpCode(204)
  async mayWithdraw(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('adminId') adminId: string,
    @Body(new ZodValidationPipe(mayWithdrawSchema)) body: MayWithdrawRequest,
  ): Promise<void> {
    await setMayWithdraw(this.database.db, {
      organisationId,
      ownerUserId: auth.userId,
      adminId,
      mayWithdraw: body.mayWithdraw,
    });
  }

  @Post('invitations/accept')
  @HttpCode(200)
  @RateLimit('handles')
  @Header('Cache-Control', 'private, no-store')
  async accept(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(invitationCodeSchema)) body: InvitationCode,
  ): Promise<ApiDataResponse<GivingInvitationAccepted>> {
    return {
      data: await acceptGivingInvitation(
        this.database.db,
        auth.userId,
        body.code,
      ),
    };
  }

  @Post('invitations/decline')
  @HttpCode(204)
  @RateLimit('handles')
  async decline(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(invitationCodeSchema)) body: InvitationCode,
  ): Promise<void> {
    await declineGivingInvitation(this.database.db, auth.userId, body.code);
  }
}
