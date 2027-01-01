import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  businessAccountantSchema,
  businessReportEmailSchema,
  businessReportQuerySchema,
  reportFileName,
  type ApiDataResponse,
  type BusinessAccountant,
  type BusinessAccountantInput,
  type BusinessReportAnswer,
  type BusinessReportEmail,
  type BusinessReportQuery,
} from '@tipme/contracts';
import {
  businessReport,
  removeBusinessAccountant,
  reportExtras,
  setBusinessAccountant,
  setBusinessReportEmail,
} from '@tipme/database';
import type { Response } from 'express';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { writeXlsx } from '../giving/reports/xlsx.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { BusinessProExtrasGuard } from './business-pro-enabled.guard.js';
import { renderBusinessReportPdf } from './report/pdf.js';
import { sendReportFile } from './report/send.js';
import { reportSheets } from './report/words.js';

const queryPipe = new ZodValidationPipe(businessReportQuerySchema);

/**
 * Business Pro's reports (ADR-0027, owner 1 Jan 2027): a month, three months or a year, on a screen
 * and as two files, and an owner's own choice to get the email. An owner sees every place, a manager
 * of one only theirs. Anyone else's business answers 404, a business on Free BUSINESS_PRO_REQUIRED.
 */
@Controller('v1/me/businesses/:id')
@UseGuards(BusinessProExtrasGuard, SessionGuard)
export class BusinessReportsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get('report')
  @Header('Cache-Control', 'private, no-store')
  async report(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
    @Query(queryPipe) query: BusinessReportQuery,
  ): Promise<ApiDataResponse<BusinessReportAnswer>> {
    return {
      data: await businessReport(
        this.database.db,
        auth.userId,
        businessId,
        query,
      ),
    };
  }

  @Get('report.pdf')
  @RateLimit('business_report_files')
  async pdf(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
    @Query(queryPipe) query: BusinessReportQuery,
    @Res() response: Response,
  ): Promise<void> {
    const { report, extras } = await this.forFile(auth, businessId, query);
    sendReportFile(
      response,
      'application/pdf',
      reportFileName(extras.businessName, report, 'pdf'),
      await renderBusinessReportPdf(report, extras, new Date()),
    );
  }

  @Get('report.xlsx')
  @RateLimit('business_report_files')
  async sheet(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
    @Query(queryPipe) query: BusinessReportQuery,
    @Res() response: Response,
  ): Promise<void> {
    const { report, extras } = await this.forFile(auth, businessId, query);
    sendReportFile(
      response,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      reportFileName(extras.businessName, report, 'xlsx'),
      writeXlsx(reportSheets(report, extras.businessName)),
    );
  }

  @Patch('report/email')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'private, no-store')
  async email(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
    @Body(new ZodValidationPipe(businessReportEmailSchema))
    body: BusinessReportEmail,
  ): Promise<ApiDataResponse<{ emailMe: boolean }>> {
    await setBusinessReportEmail(
      this.database.db,
      auth.userId,
      businessId,
      body.on,
    );
    return { data: { emailMe: body.on } };
  }

  /** Who does the books (ADR-0028), an owner's to say. Another email takes the first one's place. */
  @Put('report/accountant')
  @UseGuards(CsrfGuard)
  @RateLimit('auth_code')
  @Header('Cache-Control', 'private, no-store')
  async addAccountant(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
    @Body(new ZodValidationPipe(businessAccountantSchema))
    body: BusinessAccountantInput,
  ): Promise<ApiDataResponse<{ accountant: BusinessAccountant }>> {
    return {
      data: {
        accountant: await setBusinessAccountant(this.database.db, {
          userId: auth.userId,
          businessId,
          email: body.email,
          now: new Date(),
        }),
      },
    };
  }

  /** Their link stops working at once. */
  @Delete('report/accountant')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'private, no-store')
  async removeAccountant(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
  ): Promise<ApiDataResponse<{ accountant: null }>> {
    await removeBusinessAccountant(this.database.db, {
      userId: auth.userId,
      businessId,
    });
    return { data: { accountant: null } };
  }

  private async forFile(
    auth: AuthContext,
    businessId: string,
    query: BusinessReportQuery,
  ) {
    const { report } = await businessReport(
      this.database.db,
      auth.userId,
      businessId,
      query,
    );
    // No month has finished yet: there is no file to give.
    if (!report) throw new CodedHttpException(404, 'NOT_FOUND');
    return {
      report,
      extras: await reportExtras(this.database.db, businessId, report),
    };
  }
}
