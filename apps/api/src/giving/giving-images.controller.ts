import {
  Controller,
  Get,
  Header,
  Inject,
  Optional,
  Param,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type {
  ApiDataResponse,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import {
  givingImageFor,
  managedGivingImage,
  organisationDetail,
  setGivingImage,
  type GivingImageKind,
  type PhotoStore,
} from '@tipme/database';
import type { Request, Response } from 'express';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { toCover } from '../profiles/cover-renditions.js';
import {
  imageVersion,
  readUpload,
  reencodeTo,
  sendImage,
  sendPrivateImage,
  withSlot,
} from '../profiles/image-upload.js';
import { PHOTO_STORE } from '../profiles/photo-store.provider.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';
import { GivingPageRefresher } from './giving-page-refresher.js';

// TipMe Giving, Task 3: an organisation's logo and cover, through the page photo's pipeline (the
// same limits, signature check, re-encoding without metadata, rate limit and slots, and storage).
// The logo is a 512×512 WebP like a business logo; the cover is re-encoded like a page cover.
const toLogo = reencodeTo(512, 512);
const ENCODERS: Record<GivingImageKind, (input: Buffer) => Promise<Buffer>> = {
  logo: toLogo,
  cover: toCover,
};

/** `logo` or `cover`; anything else answers as an unknown path. */
function kindOf(raw: string): GivingImageKind {
  if (raw === 'logo' || raw === 'cover') return raw;
  throw new CodedHttpException(404, 'NOT_FOUND');
}

@Controller('v1')
@UseGuards(GivingEnabledGuard)
export class GivingImagesController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(GivingPageRefresher)
    private readonly pages: GivingPageRefresher,
    @Optional()
    @Inject(PHOTO_STORE)
    private readonly photos: PhotoStore | null = null,
  ) {}

  /** Owners and HQ admins. A new version, so a new address. */
  @Put('me/giving/organisations/:id/logo')
  @UseGuards(SessionGuard, CsrfGuard)
  @RateLimit('avatars')
  uploadLogo(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<ApiDataResponse<GivingOrganisationDetail>> {
    return this.upload(auth, id, 'logo', request);
  }

  /** Owners and HQ admins. */
  @Put('me/giving/organisations/:id/cover')
  @UseGuards(SessionGuard, CsrfGuard)
  @RateLimit('avatars')
  uploadCover(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<ApiDataResponse<GivingOrganisationDetail>> {
    return this.upload(auth, id, 'cover', request);
  }

  /**
   * Any admin's preview (ruling G-R14), which has to work before the organisation is verified:
   * the public address serves nothing until then. Never cached.
   */
  @Get('me/giving/organisations/:id/logo')
  @UseGuards(SessionGuard)
  @Header('X-Content-Type-Options', 'nosniff')
  ownLogo(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Res() response: Response,
  ): Promise<void> {
    return this.preview(auth, id, 'logo', response);
  }

  /** Any admin's preview of the cover (G-R14). */
  @Get('me/giving/organisations/:id/cover')
  @UseGuards(SessionGuard)
  @Header('X-Content-Type-Options', 'nosniff')
  ownCover(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Res() response: Response,
  ): Promise<void> {
    return this.preview(auth, id, 'cover', response);
  }

  /** Public and cached, but only for a verified organisation. */
  @Get('giving-images/:organisationId/:kind/:file')
  @Header('X-Content-Type-Options', 'nosniff')
  async serve(
    @Param('organisationId') organisationId: string,
    @Param('kind') rawKind: string,
    @Param('file') file: string,
    @Res() response: Response,
  ): Promise<void> {
    const kind = kindOf(rawKind);
    const version = imageVersion(organisationId, file);
    sendImage(
      response,
      version === null
        ? null
        : await givingImageFor(
            this.database.db,
            organisationId,
            kind,
            version,
            this.photos ?? undefined,
          ),
    );
  }

  private async upload(
    auth: AuthContext,
    id: string,
    kind: GivingImageKind,
    request: Request,
  ): Promise<ApiDataResponse<GivingOrganisationDetail>> {
    const upload = await readUpload(request);
    const webp = await withSlot(() => ENCODERS[kind](upload));
    await setGivingImage(
      this.database.db,
      auth.userId,
      id,
      kind,
      webp,
      this.photos ?? undefined,
    );
    const data = await organisationDetail(this.database.db, auth.userId, id);
    this.pages.refreshSlug(data.slug);
    return { data };
  }

  private async preview(
    auth: AuthContext,
    id: string,
    kind: GivingImageKind,
    response: Response,
  ): Promise<void> {
    sendPrivateImage(
      response,
      await managedGivingImage(
        this.database.db,
        auth.userId,
        id,
        kind,
        this.photos ?? undefined,
      ),
    );
  }
}
