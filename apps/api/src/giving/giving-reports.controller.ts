import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  GIVING_REPORT_FORMATS,
  GIVING_REPORT_KINDS,
  givingPeriodQuerySchema,
  type GivingPeriodQuery,
  type GivingReportFormat,
  type GivingReportKind,
} from '@tipme/contracts';
import {
  givingReport,
  givingReportContacts,
  type MailSealing,
} from '@tipme/database';
import type { Response } from 'express';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';
import { renderGivingReportPdf } from './reports/pdf.js';
import { givingReportSheets } from './reports/report-data.js';
import { writeXlsx } from './reports/xlsx.js';

const FILE = new RegExp(
  `^(${GIVING_REPORT_KINDS.join('|')})\\.(${GIVING_REPORT_FORMATS.join('|')})$`,
);

const CONTENT_TYPES: Record<GivingReportFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/**
 * TipMe Giving, Task 15 (spec §6.5, §7): Giving Pro's reports, `GET .../reports/:kind.pdf|.xlsx`,
 * for a period (`from`, `to`, and optionally one `branchId`). Needs Giving Pro and the `reports`
 * permission (a Viewer has it, unlike CSV export, and gets no giver contact); a branch admin gets their own branch only; the
 * branch report needs branches in force; the settlement report is for the owner, HQ admins and
 * Finance only (GIVING_SETTLEMENT_NOT_ALLOWED for anyone else). Refusals are the usual JSON errors;
 * the file's headers are set only on success. With the `giving` switch off, every route
 * here is an unknown path.
 */
@Controller('v1/me/giving/organisations/:id/reports')
@UseGuards(GivingEnabledGuard, SessionGuard)
export class GivingReportsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
  ) {}

  @Get(':file')
  @RateLimit('giving_reports')
  async report(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('file') file: string,
    @Query(new ZodValidationPipe(givingPeriodQuerySchema))
    query: GivingPeriodQuery,
    @Res() response: Response,
  ): Promise<void> {
    const match = FILE.exec(file);
    if (!match) throw new CodedHttpException(404, 'NOT_FOUND');
    const kind = match[1] as GivingReportKind;
    const format = match[2] as GivingReportFormat;
    const report = await givingReport(
      this.database.db,
      auth.userId,
      organisationId,
      kind,
      query,
    );
    // The PDF reads the report alone. Only the Excel summary adds emails: shared ones, and only for a
    // caller with `export` (a Viewer gets reports without any giver contact).
    const contacts =
      format === 'xlsx' && kind === 'summary'
        ? await givingReportContacts(
            this.database.db,
            this.sealing,
            auth.userId,
            report,
          )
        : null;
    const bytes =
      format === 'pdf'
        ? await renderGivingReportPdf(report)
        : writeXlsx(givingReportSheets(report, contacts ?? undefined));
    response
      .status(200)
      .setHeader('Content-Type', CONTENT_TYPES[format])
      .setHeader('Cache-Control', 'private, no-store')
      .setHeader(
        'Content-Disposition',
        `attachment; filename="tipme-giving-${kind}-${report.from}-to-${report.to}.${format}"`,
      )
      .end(bytes);
  }
}
