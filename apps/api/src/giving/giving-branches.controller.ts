import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  givingBranchesSwitchSchema,
  givingBranchInputSchema,
  givingBranchUpdateSchema,
  type ApiDataResponse,
  type GivingBranchesSwitch,
  type GivingBranchInput,
  type GivingBranchRow,
  type GivingBranchUpdate,
  type GivingOrganisationDetail,
} from '@tipme/contracts';
import {
  addGivingBranch,
  closeGivingBranch,
  listGivingBranches,
  setBranchesOn,
  updateGivingBranch,
} from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';
import { GivingPageRefresher } from './giving-page-refresher.js';

/**
 * TipMe Giving, Task 7 (spec §6.4): branches, a Pro feature. Signed in, under `/v1/me/`; every
 * write needs CSRF. The owner and HQ admins change them; a branch admin lists only their own
 * branch. Whoever may not gets exactly an unknown organisation's answer. With the `giving` switch
 * off, every route here is an unknown path.
 */
@Controller('v1/me/giving/organisations/:id')
@UseGuards(GivingEnabledGuard, SessionGuard, CsrfGuard)
export class GivingBranchesController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(GivingPageRefresher)
    private readonly pages: GivingPageRefresher,
  ) {}

  @Get('branches')
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
  ): Promise<ApiDataResponse<GivingBranchRow[]>> {
    return {
      data: await listGivingBranches(
        this.database.db,
        auth.userId,
        organisationId,
      ),
    };
  }

  /** Branches on needs Pro; off keeps every branch and branch admin (§7.1). */
  @Put('branches-on')
  @Header('Cache-Control', 'private, no-store')
  async setOn(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Body(new ZodValidationPipe(givingBranchesSwitchSchema))
    body: GivingBranchesSwitch,
  ): Promise<ApiDataResponse<GivingOrganisationDetail>> {
    const data = await setBranchesOn(
      this.database.db,
      auth.userId,
      organisationId,
      body.on,
    );
    this.pages.refreshSlug(data.slug);
    return { data };
  }

  @Post('branches')
  @HttpCode(201)
  @Header('Cache-Control', 'private, no-store')
  async add(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Body(new ZodValidationPipe(givingBranchInputSchema))
    body: GivingBranchInput,
  ): Promise<ApiDataResponse<GivingBranchRow>> {
    const data = await addGivingBranch(
      this.database.db,
      auth.userId,
      organisationId,
      body,
    );
    this.pages.refresh(organisationId);
    return { data };
  }

  @Patch('branches/:branchId')
  @Header('Cache-Control', 'private, no-store')
  async update(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('branchId') branchId: string,
    @Body(new ZodValidationPipe(givingBranchUpdateSchema))
    body: GivingBranchUpdate,
  ): Promise<ApiDataResponse<GivingBranchRow>> {
    const data = await updateGivingBranch(
      this.database.db,
      auth.userId,
      organisationId,
      branchId,
      body,
    );
    this.pages.refresh(organisationId);
    return { data };
  }

  /** The slug stays taken and the link still resolves (to a "closed" page, G-R33). */
  @Post('branches/:branchId/close')
  @HttpCode(204)
  async close(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('branchId') branchId: string,
  ): Promise<void> {
    await closeGivingBranch(
      this.database.db,
      auth.userId,
      organisationId,
      branchId,
    );
    this.pages.refresh(organisationId);
  }
}
