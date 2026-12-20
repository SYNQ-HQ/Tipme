import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { ApiDataResponse, ConnectedAppView } from '@tipme/contracts';
import {
  hideUserGrant,
  listUserGrants,
  revokeUserGrant,
} from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';

const GRANT = /^grant_[0-9A-Za-z]{24}$/;
const grantOf = (raw: string): string => {
  if (!GRANT.test(raw)) throw new CodedHttpException(404, 'NOT_FOUND');
  return raw;
};

/**
 * Settings → Connected apps (public API step 8, decision 10, board A5): every account's own
 * connections. Revoke ends the grant's tokens at once and tells the app; Remove hides a connection
 * a suspension cut. Signed in, CSRF on writes. Open whatever `oauth_apps` says (fix round 1, I-2):
 * the switch is the emergency stop, and people can still see and end their connections while it is off
 * (with none, the list is 404 while off, so no new section shows).
 */
@Controller('v1/me/connected-apps')
@UseGuards(SessionGuard, CsrfGuard)
export class ConnectedAppsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<ConnectedAppView[]>> {
    const apps = await listUserGrants(this.database.db, auth.userId);
    // While apps are off, someone with no connection sees no new section (404, as the switch's
    // guard answers); anyone with one still sees it, to revoke.
    if (apps.length === 0 && !(await this.switches.on('oauth_apps')))
      throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: apps };
  }

  @Post(':grant/revoke')
  @HttpCode(200)
  @RateLimit('developer_apps')
  async revoke(
    @CurrentUser() auth: AuthContext,
    @Param('grant') raw: string,
  ): Promise<ApiDataResponse<{ revoked: true }>> {
    const done = await revokeUserGrant(this.database.db, {
      userId: auth.userId,
      grant: grantOf(raw),
    });
    if (!done) throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: { revoked: true } };
  }

  @Post(':grant/remove')
  @HttpCode(200)
  @RateLimit('developer_apps')
  async remove(
    @CurrentUser() auth: AuthContext,
    @Param('grant') raw: string,
  ): Promise<ApiDataResponse<{ removed: true }>> {
    const done = await hideUserGrant(this.database.db, {
      userId: auth.userId,
      grant: grantOf(raw),
    });
    if (!done) throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: { removed: true } };
  }
}
