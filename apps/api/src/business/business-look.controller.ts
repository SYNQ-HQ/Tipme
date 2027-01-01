import {
  Body,
  Controller,
  Delete,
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
import {
  BUSINESS_COVER,
  BUSINESS_COVER_SMALL,
  businessHoursSchema,
  businessLookSchema,
  type ApiDataResponse,
  type BusinessHoursInput,
  type BusinessLook,
  type BusinessLookInput,
} from '@tipme/contracts';
import {
  businessCoverFor,
  businessLook,
  managedBusinessCover,
  managedPlacePhoto,
  placePhotoFor,
  removeBusinessCover,
  removePlacePhoto,
  setBusinessCover,
  setBusinessLook,
  setPlaceHours,
  setPlacePhoto,
  type BusinessPicture,
  type LookSaved,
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
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import {
  imageVersion,
  readUpload,
  reencodeTo,
  sendImage,
  sendPrivateImage,
  withSlot,
} from '../profiles/image-upload.js';
import { PHOTO_STORE } from '../profiles/photo-store.provider.js';
import { ProfileRevalidator } from '../profiles/revalidate.js';
import { BusinessProExtrasGuard } from './business-pro-enabled.guard.js';

const toCover = reencodeTo(BUSINESS_COVER.width, BUSINESS_COVER.height);
const toSmall = reencodeTo(
  BUSINESS_COVER_SMALL.width,
  BUSINESS_COVER_SMALL.height,
);

/** The page photo's limits, signature check and re-encoding: nothing is kept as it was sent. */
async function pictureOf(request: Request): Promise<BusinessPicture> {
  const upload = await readUpload(request);
  return withSlot(async () => {
    const webp = await toCover(upload);
    return { webp, small: await toSmall(webp) };
  });
}

/** `<n>.webp`, or `<n>-small.webp` for the list of places. */
const fileOf = (id: string, file: string) => {
  const small = file.endsWith('-small.webp');
  return { small, version: imageVersion(id, file.replace('-small.', '.')) };
};

/**
 * Business Pro's customers' page (ADR-0029): an owner's cover, colour, welcome, place photos and hours,
 * and the pictures as customers load them. Owners only; another business answers 404. A change without
 * Business Pro is BUSINESS_PRO_REQUIRED, and every one has the business's public pages read again.
 */
@Controller('v1')
@UseGuards(BusinessProExtrasGuard)
export class BusinessLookController {
  private readonly photos: PhotoStore | undefined;

  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(ProfileRevalidator)
    private readonly revalidator: ProfileRevalidator,
    @Optional()
    @Inject(PHOTO_STORE)
    photos: PhotoStore | null = null,
  ) {
    this.photos = photos ?? undefined;
  }

  private async saved(
    change: Promise<LookSaved>,
  ): Promise<ApiDataResponse<BusinessLook>> {
    const { slug, look } = await change;
    this.revalidator.revalidateBusiness(slug);
    return { data: look };
  }

  @Get('me/businesses/:id/look')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  async look(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<BusinessLook>> {
    return { data: await businessLook(this.database.db, auth.userId, id) };
  }

  @Put('me/businesses/:id/look')
  @UseGuards(SessionGuard, CsrfGuard)
  async save(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(businessLookSchema)) body: BusinessLookInput,
  ): Promise<ApiDataResponse<BusinessLook>> {
    return this.saved(setBusinessLook(this.database.db, auth.userId, id, body));
  }

  @Put('me/businesses/:id/look/cover')
  @UseGuards(SessionGuard, CsrfGuard)
  @RateLimit('avatars')
  async uploadCover(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<ApiDataResponse<BusinessLook>> {
    const picture = await pictureOf(request);
    return this.saved(
      setBusinessCover(this.database.db, auth.userId, id, picture, this.photos),
    );
  }

  /** Whatever the plan: an owner can always take their picture away. */
  @Delete('me/businesses/:id/look/cover')
  @UseGuards(SessionGuard, CsrfGuard)
  async removeCover(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<BusinessLook>> {
    return this.saved(
      removeBusinessCover(this.database.db, auth.userId, id, this.photos),
    );
  }

  /** The owner's own preview, which has to work while customers can't see it. */
  @Get('me/businesses/:id/look/cover')
  @UseGuards(SessionGuard)
  @Header('X-Content-Type-Options', 'nosniff')
  async ownCover(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Res() response: Response,
  ): Promise<void> {
    sendPrivateImage(
      response,
      await managedBusinessCover(
        this.database.db,
        auth.userId,
        id,
        this.photos,
      ),
    );
  }

  @Put('me/businesses/:id/look/places/:locationId/hours')
  @UseGuards(SessionGuard, CsrfGuard)
  async hours(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Param('locationId') locationId: string,
    @Body(new ZodValidationPipe(businessHoursSchema)) body: BusinessHoursInput,
  ): Promise<ApiDataResponse<BusinessLook>> {
    return this.saved(
      setPlaceHours(this.database.db, auth.userId, id, locationId, body.hours),
    );
  }

  @Put('me/businesses/:id/look/places/:locationId/photo')
  @UseGuards(SessionGuard, CsrfGuard)
  @RateLimit('avatars')
  async uploadPhoto(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Param('locationId') locationId: string,
    @Req() request: Request,
  ): Promise<ApiDataResponse<BusinessLook>> {
    const picture = await pictureOf(request);
    return this.saved(
      setPlacePhoto(
        this.database.db,
        auth.userId,
        id,
        locationId,
        picture,
        this.photos,
      ),
    );
  }

  @Delete('me/businesses/:id/look/places/:locationId/photo')
  @UseGuards(SessionGuard, CsrfGuard)
  async removePhoto(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Param('locationId') locationId: string,
  ): Promise<ApiDataResponse<BusinessLook>> {
    return this.saved(
      removePlacePhoto(
        this.database.db,
        auth.userId,
        id,
        locationId,
        this.photos,
      ),
    );
  }

  @Get('me/businesses/:id/look/places/:locationId/photo')
  @UseGuards(SessionGuard)
  @Header('X-Content-Type-Options', 'nosniff')
  async ownPhoto(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Param('locationId') locationId: string,
    @Res() response: Response,
  ): Promise<void> {
    sendPrivateImage(
      response,
      await managedPlacePhoto(
        this.database.db,
        auth.userId,
        id,
        locationId,
        this.photos,
      ),
    );
  }

  /** Public, but only for a checked business on Business Pro, and only its cover now. */
  @Get('business-covers/:businessId/:file')
  @Header('X-Content-Type-Options', 'nosniff')
  async cover(
    @Param('businessId') businessId: string,
    @Param('file') file: string,
    @Res() response: Response,
  ): Promise<void> {
    const { version, small } = fileOf(businessId, file);
    sendImage(
      response,
      version === null
        ? null
        : await businessCoverFor(
            this.database.db,
            { businessId, version, small },
            this.photos,
          ),
    );
  }

  /** The same, for an open place's own photo. */
  @Get('place-photos/:locationId/:file')
  @Header('X-Content-Type-Options', 'nosniff')
  async photo(
    @Param('locationId') locationId: string,
    @Param('file') file: string,
    @Res() response: Response,
  ): Promise<void> {
    const { version, small } = fileOf(locationId, file);
    sendImage(
      response,
      version === null
        ? null
        : await placePhotoFor(
            this.database.db,
            { locationId, version, small },
            this.photos,
          ),
    );
  }
}
