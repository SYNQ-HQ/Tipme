import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  accountantCodeSchema,
  accountantFileQuerySchema,
  reportFileName,
  type AccountantCode,
  type AccountantFileQuery,
  type AccountantView,
  type ApiDataResponse,
} from '@tipme/contracts';
import {
  accountantFile,
  accountantView,
  openAccountantLink,
  sendAccountantCode,
  type MailSealing,
} from '@tipme/database';
import type { Request, Response } from 'express';
import {
  readCookie,
  REPORTS_COOKIE,
  setReportsCookie,
} from '../auth/cookies.js';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException, codeRefused } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { BusinessProExtrasGuard } from './business-pro-enabled.guard.js';
import { renderBusinessReportPdf } from './report/pdf.js';
import { sendReportFile } from './report/send.js';

/**
 * A business's monthly reports for its accountant (ADR-0028), who has no TipMe account. The link alone
 * shows the business's name and part of the accountant's email. A code sent to that email opens the
 * months in this browser for 12 hours, and nothing else anywhere. A link that was never one, was taken
 * away, or whose business left Business Pro answers the same 404.
 */
@Controller('v1/report-links/:link')
@UseGuards(BusinessProExtrasGuard, CsrfGuard)
export class ReportLinksController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
  ) {}

  @Get()
  @RateLimit('report_links')
  @Header('Cache-Control', 'private, no-store')
  async view(
    @Param('link') linkId: string,
    @Req() request: Request,
  ): Promise<ApiDataResponse<AccountantView>> {
    return {
      data: working(
        await accountantView(this.database.db, {
          linkId,
          token: readCookie(request, REPORTS_COOKIE),
          now: new Date(),
        }),
      ),
    };
  }

  /** Sends the code to the accountant's own email, never to one the caller names. */
  @Post('code')
  @HttpCode(202)
  @RateLimit('auth_code')
  @Header('Cache-Control', 'private, no-store')
  async code(
    @Param('link') linkId: string,
  ): Promise<ApiDataResponse<{ sent: true }>> {
    const answer = working(
      await sendAccountantCode(this.database.db, this.sealing, {
        linkId,
        secret: this.config.AUTH_CODE_SECRET,
        now: new Date(),
      }),
    );
    const wait = codeRefused(answer);
    if (wait) throw wait;
    return { data: { sent: true } };
  }

  @Post('open')
  @HttpCode(200)
  @RateLimit('auth_verify')
  @Header('Cache-Control', 'private, no-store')
  async open(
    @Param('link') linkId: string,
    @Body(new ZodValidationPipe(accountantCodeSchema)) body: AccountantCode,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<{ open: true }>> {
    const answer = working(
      await openAccountantLink(this.database.db, {
        linkId,
        code: body.code,
        secret: this.config.AUTH_CODE_SECRET,
        now: new Date(),
      }),
    );
    if (answer.status !== 'open')
      throw (
        codeRefused(answer) ??
        new CodedHttpException(
          400,
          answer.status === 'expired' ? 'CODE_EXPIRED' : 'CODE_INVALID',
        )
      );
    setReportsCookie(response, this.config, answer.token, answer.expiresAt);
    return { data: { open: true } };
  }

  @Get('report.pdf')
  @RateLimit('report_link_files')
  async pdf(
    @Param('link') linkId: string,
    @Query(new ZodValidationPipe(accountantFileQuerySchema))
    { month }: AccountantFileQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const now = new Date();
    const { report, extras } = working(
      await accountantFile(this.database.db, {
        linkId,
        token: readCookie(request, REPORTS_COOKIE),
        month,
        now,
      }),
    );
    sendReportFile(
      response,
      'application/pdf',
      reportFileName(extras.businessName, report, 'pdf'),
      await renderBusinessReportPdf(report, extras, now),
    );
  }
}

/** One answer for a link that doesn't work, whatever the reason. */
function working<T>(answer: T | null): T {
  if (answer === null) throw new CodedHttpException(404, 'NOT_FOUND');
  return answer;
}
