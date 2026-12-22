import { timingSafeEqual } from 'node:crypto';
import { OAUTH_CLIENT_ID_PATTERN, type OAuthError } from '@tipme/contracts';
import {
  findAppByClientId,
  hashApiKey,
  type Database,
  type OAuthAppRecord,
} from '@tipme/database';
import type { Request } from 'express';

/** An RFC 6749 refusal at the token or revoke endpoint, answered as `{ error }` (never the envelope). */
export class OAuthEndpointError extends Error {
  constructor(
    readonly code: OAuthError,
    readonly status = code === 'invalid_client' ? 401 : 400,
  ) {
    super(code);
    this.name = 'OAuthEndpointError';
  }
}

/** The form's fields, one value each (a repeated field is a bad request, RFC 6749 3.2). */
export type OAuthForm = Record<string, string>;

const FORM_LIMIT = 16_384;

/**
 * Reads the `application/x-www-form-urlencoded` body (RFC 6749 4.1.3). Parsed here, for these two
 * routes only, so the rest of the public API keeps its JSON-only body parser exactly as it was.
 */
export async function readOAuthForm(request: Request): Promise<OAuthForm> {
  const type = (request.headers['content-type'] ?? '').split(';')[0]?.trim();
  if (type !== 'application/x-www-form-urlencoded')
    throw new OAuthEndpointError('invalid_request');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > FORM_LIMIT) throw new OAuthEndpointError('invalid_request');
    chunks.push(chunk);
  }
  const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  const form: OAuthForm = {};
  for (const [name, value] of params) {
    if (name in form) throw new OAuthEndpointError('invalid_request');
    form[name] = value;
  }
  return form;
}

/** `Authorization: Basic base64(client_id:client_secret)`, each part form-encoded (RFC 6749 2.3.1). */
function basicCredentials(
  request: Request,
): { clientId: string; secret: string } | null {
  const given = /^Basic ([A-Za-z0-9+/=]+)$/.exec(
    request.headers.authorization ?? '',
  )?.[1];
  if (!given) return null;
  const decoded = Buffer.from(given, 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) throw new OAuthEndpointError('invalid_client');
  try {
    return {
      clientId: decodeURIComponent(decoded.slice(0, colon).replace(/\+/g, ' ')),
      secret: decodeURIComponent(decoded.slice(colon + 1).replace(/\+/g, ' ')),
    };
  } catch {
    throw new OAuthEndpointError('invalid_client');
  }
}

const sameHash = (stored: Buffer | null, given: Buffer): boolean =>
  stored !== null &&
  stored.length === given.length &&
  timingSafeEqual(stored, given);

/**
 * Who is calling (decision 2): a server app sends its secret by HTTP Basic or `client_secret` in the
 * form (never both); the hash is compared in constant time, and a rolled-out secret still works until
 * its 24 hours end. A public app (browser or phone) has no secret and must not send one. Any failure
 * is `invalid_client`, the same for an unknown app as for a wrong secret.
 */
export async function authenticateClient(
  db: Database,
  request: Request,
  form: OAuthForm,
  now = new Date(),
): Promise<OAuthAppRecord> {
  const basic = basicCredentials(request);
  if (
    basic &&
    (form['client_secret'] !== undefined ||
      (form['client_id'] !== undefined && form['client_id'] !== basic.clientId))
  )
    throw new OAuthEndpointError('invalid_request');
  const clientId = basic?.clientId ?? form['client_id'];
  const secret = basic ? basic.secret : form['client_secret'];
  if (!clientId || !OAUTH_CLIENT_ID_PATTERN.test(clientId))
    throw new OAuthEndpointError('invalid_client');
  const app = await findAppByClientId(db, clientId);
  if (!app || app.deletedAt) throw new OAuthEndpointError('invalid_client');
  if (app.kind === 'public') {
    if (secret !== undefined && secret !== '')
      throw new OAuthEndpointError('invalid_client');
    return app;
  }
  if (!secret) throw new OAuthEndpointError('invalid_client');
  const given = hashApiKey(secret);
  const current = sameHash(app.clientSecretHash, given);
  const previous =
    app.previousSecretUntil !== null &&
    app.previousSecretUntil > now &&
    sameHash(app.previousSecretHash, given);
  if (!current && !previous) throw new OAuthEndpointError('invalid_client');
  return app;
}
