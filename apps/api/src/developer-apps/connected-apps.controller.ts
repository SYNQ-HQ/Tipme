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

const GRANT = /^grant_[0-9A-Za-z]{24}$/;
const grantOf = (raw: string): string => {
  if (!GRANT.test(raw)) throw new CodedHttpException(404, 'NOT_FOUND');
  return raw;
};

/**
 * Settings → Connected apps (public API step 8, decision 10, board A5): every account's own
 * connections. Revoke ends the grant's tokens at once and tells the app; Remove hides a connection
 * a suspension cut. Signed in, CSRF on writes. Open whatever `oauth_apps` says (fix round 1, I-2):
 * the switch is the emergency stop, and people can still see and end their connections while it is off.
 */
@Controller('v1/me/connected-apps')
@UseGuards(SessionGuard, CsrfGuard)
export class ConnectedAppsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<ConnectedAppView[]>> {
    return { data: await listUserGrants(this.database.db, auth.userId) };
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
