import { Controller, Get, Header, Inject, UseGuards } from '@nestjs/common';
import type { ApiDataResponse, MyGivingRoles } from '@tipme/contracts';
import { myGivingRoles } from '@tipme/database';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { DatabaseProvider } from '../infra/database.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

/** TipMe Giving, Task 3: what the account menu needs to show the Giving entry. */
@Controller('v1/me')
@UseGuards(GivingEnabledGuard)
export class GivingRolesController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get('giving-roles')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  async roles(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<MyGivingRoles>> {
    return { data: await myGivingRoles(this.database.db, auth.userId) };
  }
}
