import {
  BadRequestException,
  type ArgumentMetadata,
  type PipeTransform,
} from '@nestjs/common';
import type { z } from 'zod';

/** Carries field paths only; values are never echoed back. */
export class ValidationFailedException extends BadRequestException {
  constructor(readonly fields: string[]) {
    super('VALIDATION_FAILED');
  }
}

export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<
  unknown,
  z.infer<S>
> {
  constructor(private readonly schema: S) {}

  transform(value: unknown, metadata?: ArgumentMetadata): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const fields = [
      ...new Set(
        result.error.issues.map(
          (issue) => issue.path.join('.') || metadata?.data || '(body)',
        ),
      ),
    ];
    throw new ValidationFailedException(fields);
  }
}

/**
 * An optional body that the handler validates itself, once it has answered what must come first
 * (a closed feature's 404, an id's shape). The OpenAPI document still reads its schema, and marks the
 * body optional. `check` treats no body as `{}`.
 */
export class DeferredZodValidation<
  S extends z.ZodType,
> extends ZodValidationPipe<S> {
  constructor(
    schema: S,
    /** Whether the API document says the body may be left out. */
    readonly optional = true,
  ) {
    super(schema);
  }

  override transform(value: unknown): z.infer<S> {
    return value as z.infer<S>;
  }

  check(value: unknown): z.infer<S> {
    return super.transform(value ?? {});
  }
}
