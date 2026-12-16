import { createHash } from 'node:crypto';
import type { PublicRequest } from './access.js';
import { PublicApiException } from './errors.js';

/** Any printable ASCII, 1 to 255 characters (spec "Conventions"). */
const IDEMPOTENCY_KEY = /^[\x20-\x7e]{1,255}$/;

/** The request's `Idempotency-Key`, required on every POST. */
export function idempotencyKeyOf(request: PublicRequest): string {
  const value = request.headers['idempotency-key'];
  if (
    typeof value !== 'string' ||
    !IDEMPOTENCY_KEY.test(value) ||
    !value.trim()
  )
    throw new PublicApiException('IDEMPOTENCY_KEY_REQUIRED');
  return value;
}

/** The body with its object keys sorted, so the same request re-serialised hashes the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [
          key,
          canonical((value as Record<string, unknown>)[key]),
        ]),
    );
  return value;
}

/** SHA-256 of the method, the route pattern and the canonical body. */
export const requestHash = (
  method: string,
  route: string,
  body: unknown,
): Buffer =>
  createHash('sha256')
    .update(`${method} ${route}\n${JSON.stringify(canonical(body ?? null))}`)
    .digest();
