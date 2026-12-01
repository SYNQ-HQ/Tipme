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
  UseGuards,
} from '@nestjs/common';
import {
  givingLookUpdateSchema,
  givingOrganisationUpdateSchema,
  givingRegistrationSchema,
  type ApiDataResponse,
  type GivingLookUpdate,
  type GivingOrganisationDetail,
  type GivingOrganisationUpdate,
  type GivingRegistration,
} from '@tipme/contracts';
import {
  givingSlugOf,
  organisationDetail,
  registerOrganisation,
  updateGivingLook,
  updateOrganisation,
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
import { GivingEnabledGuard } from './giving-enabled.guard.js';
import { GivingPageRefresher } from './giving-page-refresher.js';

/**
 * TipMe Giving, Task 3 (spec §6.2): register an organisation and edit its profile. Signed in, under
 * `/v1/me/`; every write needs CSRF. An organisation someone doesn't administer answers 404 exactly
 * like an unknown one. With the `giving` switch off, every route here is an unknown path.
 */
@Controller('v1/me/giving/organisations')
@UseGuards(GivingEnabledGuard, SessionGuard, CsrfGuard)
export class GivingManageController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(GivingPageRefresher)
    private readonly pages: GivingPageRefresher,
  ) {}

  /** Anyone signed in with a proven email. Pending, taking no gifts, until TipMe verifies it. */
  @Post()
  @HttpCode(201)
  @RateLimit('giving_apply')
  async register(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(givingRegistrationSchema))
    body: GivingRegistration,
  ): Promise<ApiDataResponse<GivingOrganisationDetail>> {
    const data = await registerOrganisation(
      this.database.db,
      auth.userId,
      body,
    );
    this.pages.refreshSlug(data.slug);
    return { data };
  }

  /** Any of its admins. */
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  async detail(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<GivingOrganisationDetail>> {
    return {
      data: await organisationDetail(this.database.db, auth.userId, id),
    };
  }

  /**
   * Owners and HQ admins edit the profile; only the owner changes the slug, name and type, and only until
   * the organisation is verified.
   */
  @Patch(':id')
  async update(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(givingOrganisationUpdateSchema))
    body: GivingOrganisationUpdate,
  ): Promise<ApiDataResponse<GivingOrganisationDetail>> {
    // A rename before verification frees the old slug: its cached page is refreshed too (it then
    // reads as unknown, or as whoever takes the slug next).
    const before =
      body.slug === undefined ? null : await givingSlugOf(this.database.db, id);
    const data = await updateOrganisation(
      this.database.db,
      auth.userId,
      id,
      body,
    );
    if (before && before !== data.slug) this.pages.refreshSlug(before);
    this.pages.refreshSlug(data.slug);
    return { data };
  }

  /**
   * The giving page's look (Task 10, spec §9a): owners and HQ admins. Free keeps Classic only
   * (ruling G-R11); any other style or an accent is GIVING_PRO_REQUIRED.
   */
  @Patch(':id/look')
  @Header('Cache-Control', 'private, no-store')
  async look(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(givingLookUpdateSchema))
    body: GivingLookUpdate,
  ): Promise<ApiDataResponse<GivingOrganisationDetail>> {
    const data = await updateGivingLook(
      this.database.db,
      auth.userId,
      id,
      body,
    );
    this.pages.refreshSlug(data.slug);
    return { data };
  }
}
