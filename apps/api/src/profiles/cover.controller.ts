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
  coverDesignChoiceSchema,
  coverFramesFromQuery,
  studioCoverFileName,
  type ApiDataResponse,
  type CoverDesignChoice,
  type MyProfile,
} from '@tipme/contracts';
import {
  coverFor,
  coverRenditionFor,
  featureOn,
  myCover,
  myCoverBand,
  myCoverRendition,
  removeCover,
  setCover,
  setCoverDesign,
  type PhotoStore,
} from '@tipme/database';
import type { Request, Response } from 'express';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { StudioEnabledGuard } from '../studio/studio-switch.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import {
  imageVersion,
  readUpload,
  sendImage,
  sendPrivateImage,
  withSlot,
} from './image-upload.js';
import type { Logger } from '@tipme/observability';
import { LOGGER } from '../tokens.js';
import {
  COVER_FRAMING,
  COVER_RENDITIONS,
  coverRenditionsOf,
  cutCover,
  framedCoverOf,
  renditionFile,
  type CoverRendition,
} from './cover-renditions.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { PHOTO_STORE } from './photo-store.provider.js';
import { ProfileRevalidator } from './revalidate.js';
import { LIVE_PUBLISHER, type PublishLive } from '../live/live-publisher.js';

// Page covers: 2240×600, twice the widest the page shows, and smaller copies and a tall crop of it
// for the Studio styles' srcset (cover-renditions.ts). The safeguards every upload gets are in image-upload.ts,
// and uploads share the photo upload's rate limit and re-encoding slots.

@Controller('v1')
export class CoverController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(ProfileRevalidator)
    private readonly revalidator: ProfileRevalidator,
    @Optional()
    @Inject(PHOTO_STORE)
    private readonly photos: PhotoStore | null = null,
    @Optional()
    @Inject(LIVE_PUBLISHER)
    private readonly publishLive: PublishLive = async () => undefined,
    @Optional()
    @Inject(LOGGER)
    private readonly logger: Pick<Logger, 'warn'> | null = null,
    @Optional()
    @Inject(COVER_RENDITIONS)
    private readonly renditionsOf: (
      cover: Buffer,
      options?: { tall?: boolean },
    ) => Promise<CoverRendition[]> = coverRenditionsOf,
    @Optional()
    @Inject(COVER_FRAMING)
    private readonly framingOf: typeof framedCoverOf = framedCoverOf,
  ) {}

  /** The owner's preview, which has to work before the page is live and while it's paused. */
  @Get('me/cover')
  @UseGuards(SessionGuard)
  @Header('X-Content-Type-Options', 'nosniff')
  async own(
    @CurrentUser() auth: AuthContext,
    @Res() response: Response,
  ): Promise<void> {
    sendPrivateImage(
      response,
      await myCover(this.database.db, auth.userId, this.photos ?? undefined),
    );
  }

  /**
   * The owner's own cover files, for the editor's preview (spec 2026-12-07-studio-cover-upload
   * §4.4): `band`, `wide-<w>` or `tall-<w>` of the current version only, whatever the page's state
   * (not live, paused), so a page that isn't live still shows its own phone framing. Never cached.
   * Only the Studio preview reads it, so it is behind the `page_studio` switch like the other new
   * routes (final review M-a): off, 404 as an unknown path, before the session check. The same
   * file names as a Studio draft cover's (`studioCoverFileName`).
   */
  @Get('me/cover/:version/:file')
  @UseGuards(StudioEnabledGuard, SessionGuard)
  @Header('X-Content-Type-Options', 'nosniff')
  async ownFile(
    @CurrentUser() auth: AuthContext,
    @Param('version') version: string,
    @Param('file') file: string,
    @Res() response: Response,
  ): Promise<void> {
    const name = studioCoverFileName(file);
    if (!/^\d{1,9}$/.test(version) || !name)
      throw new CodedHttpException(404, 'NOT_FOUND');
    const store = this.photos ?? undefined;
    sendPrivateImage(
      response,
      name.shape === 'band'
        ? await myCoverBand(
            this.database.db,
            auth.userId,
            { version: Number(version) },
            store,
          )
        : await myCoverRendition(
            this.database.db,
            auth.userId,
            { version: Number(version), shape: name.shape, width: name.width },
            store,
          ),
    );
  }

  /**
   * The raw picture as the body. Without a query it is stored as before: the band the browser cut,
   * re-encoded, and the automatic tall crop. With `?frames=1&wide=…&tall=…` (addendum 28 Nov 2026,
   * A3) it is the whole picture, and both crops are cut from it at the person's regions; the answer
   * then carries `meta.framed`, so a web that sent frames knows they were used. Phone framing is
   * Page Studio's (final review I1): while the `page_studio` switch is off the query is not read,
   * exactly as before framing. Ignored, not refused: a page opened before staff turned the switch
   * off gets no `meta.framed` and re-sends the band it framed (the web's overlap guard), where a
   * refusal would fail that person's save.
   */
  @Put('me/cover')
  @UseGuards(SessionGuard, CsrfGuard)
  @RateLimit('avatars')
  async upload(
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ): Promise<ApiDataResponse<MyProfile>> {
    const query = (await featureOn(this.database.db, 'page_studio'))
      ? coverFramesFromQuery((request.query ?? {}) as Record<string, unknown>)
      : ({ ok: true, frames: null } as const);
    if (!query.ok) throw new CodedHttpException(400, 'VALIDATION_FAILED');
    const upload = await readUpload(request);
    const { webp, renditions, framed, sizedFailed } = await withSlot(() =>
      cutCover(upload, query.frames, {
        renditionsOf: this.renditionsOf,
        framingOf: this.framingOf,
      }),
    );
    const updated = await setCover(
      this.database.db,
      auth.userId,
      webp,
      this.photos ?? undefined,
      renditions,
      { phoneFramed: framed },
    );
    // The page id only (from the cover's address): no handle, name or error text.
    const profileId =
      updated.cover?.kind === 'photo'
        ? updated.cover.path.split('/')[3]
        : undefined;
    if (query.frames && !framed && profileId)
      this.logger?.warn({ event: 'cover.framing_failed', profileId });
    else if (sizedFailed && profileId)
      this.logger?.warn({ event: 'cover.renditions_failed', profileId });
    this.revalidator.revalidate(updated.handle);
    void this.publishLive({
      to: { user: auth.userId },
      type: 'profile.changed',
    });
    return framed
      ? { data: updated, meta: { framed: true } }
      : { data: updated };
  }

  @Delete('me/cover')
  @UseGuards(SessionGuard, CsrfGuard)
  async remove(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<MyProfile>> {
    const { profile, changed } = await removeCover(
      this.database.db,
      auth.userId,
      this.photos ?? undefined,
    );
    if (changed) {
      this.revalidator.revalidate(profile.handle);
      void this.publishLive({
        to: { user: auth.userId },
        type: 'profile.changed',
      });
    }
    return { data: profile };
  }

  @Put('me/cover-design')
  @UseGuards(SessionGuard, CsrfGuard)
  @RateLimit('cover_designs')
  async chooseDesign(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(coverDesignChoiceSchema))
    body: CoverDesignChoice,
  ): Promise<ApiDataResponse<MyProfile>> {
    const { profile, changed } = await setCoverDesign(
      this.database.db,
      auth.userId,
      body,
    );
    if (changed) {
      this.revalidator.revalidate(profile.handle);
      void this.publishLive({
        to: { user: auth.userId },
        type: 'profile.changed',
      });
    }
    return { data: profile };
  }

  /**
   * Public, but only for live pages: the cover (`<n>.webp`), one of its renditions
   * (`<n>-640.webp`) or its tall crop (`<n>-tall-480.webp`), under the same rules and headers. Any
   * other width is not found.
   */
  @Get('covers/:profileId/:file')
  @Header('X-Content-Type-Options', 'nosniff')
  async serve(
    @Param('profileId') profileId: string,
    @Param('file') file: string,
    @Res() response: Response,
  ): Promise<void> {
    const rendition = renditionFile(profileId, file);
    if (rendition) {
      sendImage(
        response,
        await coverRenditionFor(
          this.database.db,
          { profileId, ...rendition },
          this.photos ?? undefined,
        ),
      );
      return;
    }
    const version = imageVersion(profileId, file);
    sendImage(
      response,
      version === null
        ? null
        : await coverFor(
            this.database.db,
            { profileId, version },
            this.photos ?? undefined,
          ),
    );
  }
}
