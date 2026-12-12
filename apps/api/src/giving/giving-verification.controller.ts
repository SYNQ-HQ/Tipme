import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  GIVING_DOCUMENT_MAX_BYTES,
  GIVING_DOCUMENT_TYPES,
  documentBytesMatch,
  givingDocumentUploadQuerySchema,
  givingVerificationInputSchema,
  type ApiDataResponse,
  type GivingDocumentKind,
  type GivingDocumentType,
  type GivingVerificationInput,
  type GivingVerificationView,
} from '@tipme/contracts';
import {
  addVerificationDocument,
  givingDocumentForOwner,
  givingVerificationOf,
  saveVerification,
  submitVerification,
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
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { PHOTO_STORE } from '../profiles/photo-store.provider.js';
import { sendDocumentInline } from './document-response.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

const DOCUMENT_TYPES: ReadonlySet<string> = new Set(GIVING_DOCUMENT_TYPES);

/** One document from the request body (no parser handles these types), refused past 5 MB. */
async function readDocument(
  request: Request,
  response: Response,
): Promise<{ bytes: Buffer; type: GivingDocumentType }> {
  const type = (request.headers['content-type'] ?? '').split(';')[0]!.trim();
  if (!DOCUMENT_TYPES.has(type))
    throw new CodedHttpException(415, 'VALIDATION_FAILED');
  if (
    Number(request.headers['content-length'] ?? 0) > GIVING_DOCUMENT_MAX_BYTES
  ) {
    response.setHeader('Connection', 'close');
    throw new CodedHttpException(413, 'PAYLOAD_TOO_LARGE');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > GIVING_DOCUMENT_MAX_BYTES) {
      // The rest of the body is never read, so this connection can't carry another request.
      response.setHeader('Connection', 'close');
      throw new CodedHttpException(413, 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (
    bytes.length === 0 ||
    !documentBytesMatch(type as GivingDocumentType, bytes)
  )
    throw new CodedHttpException(400, 'VALIDATION_FAILED');
  return { bytes, type: type as GivingDocumentType };
}

/**
 * TipMe Giving, Task 5 (spec §6.2): the owner sends what TipMe checks before the organisation can
 * take gifts. Signed in, CSRF on every write; anyone but the owner reads it as an unknown
 * organisation. With the `giving` switch off, every route here is an unknown path.
 */
@Controller('v1/me/giving/organisations/:id/verification')
@UseGuards(GivingEnabledGuard, SessionGuard, CsrfGuard)
export class GivingVerificationController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Optional()
    @Inject(PHOTO_STORE)
    private readonly store: PhotoStore | null = null,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<GivingVerificationView>> {
    return {
      data: await givingVerificationOf(this.database.db, auth.userId, id),
    };
  }

  /** The details, replaced as a whole; refused while TipMe checks them and once verified. */
  @Put()
  @Header('Cache-Control', 'private, no-store')
  async save(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(givingVerificationInputSchema))
    body: GivingVerificationInput,
  ): Promise<ApiDataResponse<GivingVerificationView>> {
    return {
      data: await saveVerification(this.database.db, auth.userId, id, body),
    };
  }

  /**
   * One document: the body is the file (PDF, PNG or JPEG, 5 MB at most), kept as sent in private
   * storage. Its kind is the query's.
   */
  @Post('documents')
  @HttpCode(201)
  @RateLimit('avatars')
  async addDocument(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Query(new ZodValidationPipe(givingDocumentUploadQuerySchema))
    query: { kind: GivingDocumentKind },
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<{ documentId: string }>> {
    const file = await readDocument(request, response);
    return {
      data: await addVerificationDocument(
        this.database.db,
        auth.userId,
        id,
        { kind: query.kind, contentType: file.type, bytes: file.bytes },
        this.store ?? undefined,
      ),
    };
  }

  /**
   * One saved document, inline and as it was sent, for the owner to check it before sending; never
   * cached. Anyone but the owner gets an unknown organisation, whatever the `docId`; for the owner a
   * `docId` that isn't a UUID, or isn't this organisation's, is an unknown document. Counted per
   * person (`giving_document_read`).
   */
  @Get('documents/:docId')
  @RateLimit('giving_document_read')
  async document(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Param('docId') docId: string,
    @Res() response: Response,
  ): Promise<void> {
    sendDocumentInline(
      response,
      await givingDocumentForOwner(
        this.database.db,
        { userId: auth.userId, organisationId: id, documentId: docId },
        this.store ?? undefined,
      ),
    );
  }

  /** Sends it to TipMe: every required document, the registered name and a contact person. */
  @Post('submit')
  @HttpCode(200)
  async submit(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<GivingVerificationView>> {
    return {
      data: await submitVerification(this.database.db, auth.userId, id),
    };
  }
}
