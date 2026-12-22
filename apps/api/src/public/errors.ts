import {
  Catch,
  HttpException,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import {
  PUBLIC_API_ERRORS,
  publicErrorDocUrl,
  type PublicApiErrorCode,
  type PublicApiErrorResponse,
} from '@tipme/contracts';
import { isDatabaseAvailabilityFailure, OperationError } from '@tipme/database';
import type { ErrorReporter, Logger } from '@tipme/observability';
import type { Response } from 'express';
import { ValidationFailedException } from '../http/zod-validation.pipe.js';
import { requestIdOf } from './request-id.js';

/** A refusal with a public code (spec "Conventions": the public list, never an internal code). */
export class PublicApiException extends HttpException {
  constructor(
    readonly code: PublicApiErrorCode,
    readonly detail: { retryAfterSeconds?: number; fields?: string[] } = {},
  ) {
    super(code, PUBLIC_API_ERRORS[code].status);
  }
}

/** Which public code an error becomes. Anything unknown is INTERNAL_ERROR: nothing passes through. */
export function publicCodeOf(error: unknown): {
  code: PublicApiErrorCode;
  fields?: string[];
  retryAfterSeconds?: number;
} {
  if (error instanceof PublicApiException)
    return { code: error.code, ...error.detail };
  // The idempotency store's refusal (step 2): the one internal code with a public twin.
  if (error instanceof OperationError && error.code === 'IDEMPOTENCY_CONFLICT')
    return { code: 'IDEMPOTENCY_CONFLICT' };
  // App fees (step 9): a checkout's `app_fee` refused by the database's own pricing.
  if (
    error instanceof OperationError &&
    (error.code === 'APP_FEE_UNAVAILABLE' || error.code === 'APP_FEE_TOO_HIGH')
  )
    return { code: error.code };
  if (error instanceof ValidationFailedException)
    return { code: 'VALIDATION_FAILED', fields: error.fields };
  if (isDatabaseAvailabilityFailure(error))
    return { code: 'DEPENDENCY_UNAVAILABLE', retryAfterSeconds: 5 };
  const status =
    error instanceof HttpException
      ? error.getStatus()
      : typeof (error as { status?: unknown })?.status === 'number'
        ? (error as { status: number }).status
        : 500;
  // The body parser's own errors (malformed JSON, too large) and Nest's router (404, 405).
  if (status === 413) return { code: 'PAYLOAD_TOO_LARGE' };
  if (status === 404 || status === 405) return { code: 'NOT_FOUND' };
  if (status === 400) return { code: 'VALIDATION_FAILED', fields: ['(body)'] };
  return { code: 'INTERNAL_ERROR' };
}

@Catch()
export class PublicExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly logger: Logger,
    private readonly reporter: ErrorReporter,
  ) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { code, fields, retryAfterSeconds } = publicCodeOf(error);
    const requestId = requestIdOf(response);
    if (code === 'INTERNAL_ERROR' || code === 'DEPENDENCY_UNAVAILABLE') {
      // The error's name only: messages can carry request values.
      this.logger.error({
        event: 'public_api.error',
        code,
        error: error instanceof Error ? error.name : 'unknown',
        request_id: requestId,
      });
      if (code === 'INTERNAL_ERROR') this.reporter.capture(error);
    }
    if (retryAfterSeconds !== undefined)
      response.setHeader('Retry-After', String(retryAfterSeconds));
    const body: PublicApiErrorResponse = {
      error: {
        code,
        message: PUBLIC_API_ERRORS[code].message,
        ...(fields ? { fields } : {}),
        request_id: requestId,
        doc_url: publicErrorDocUrl(code),
      },
    };
    response.status(PUBLIC_API_ERRORS[code].status).json(body);
  }
}
