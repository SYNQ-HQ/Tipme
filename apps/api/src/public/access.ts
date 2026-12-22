import { applyDecorators, SetMetadata } from '@nestjs/common';
import type { z } from 'zod';
import type { ApiKeyKind, PublicApiScope } from '@tipme/contracts';
import type { ApiKeyRecord } from '@tipme/database';
import type { Request } from 'express';
import type { PublicCaller } from './caller.js';

export const PUBLIC_ACCESS = 'tipme:public-access';

/** Who may call a public route: the scopes it needs (all of them) and the kinds of key allowed. */
export interface PublicAccessRule {
  scopes: PublicApiScope[];
  kinds: ApiKeyKind[];
}

/**
 * Every public route carries one. A route without it is refused by the key guard (fail closed),
 * except health, which is open.
 */
export const PublicAccess = (rule: Partial<PublicAccessRule> = {}) =>
  SetMetadata(PUBLIC_ACCESS, {
    scopes: rule.scopes ?? [],
    kinds: rule.kinds ?? ['secret'],
  } satisfies PublicAccessRule);

export const OAUTH_ENDPOINT = 'tipme:oauth-endpoint';

/**
 * The OAuth token and revoke endpoints (step 8): no key rule; the endpoint authenticates the app
 * (client id and secret) itself, and the key guards let it through.
 */
export const OAuthEndpoint = (kind: 'token' | 'revoke') =>
  SetMetadata(OAUTH_ENDPOINT, kind);

/**
 * `apiKey` is set for a key's call exactly as before step 8; `caller` for every authenticated call
 * (a key or an OAuth app's token), which routes read.
 */
export type PublicRequest = Request & {
  apiKey?: ApiKeyRecord;
  caller?: PublicCaller;
};

export const PUBLIC_RESPONSE = 'tipme:public-response';

/** The route's success body (inside `data`), for the public OpenAPI file. */
export const PublicResponse = (schema: z.ZodType) =>
  SetMetadata(PUBLIC_RESPONSE, schema);

export const PUBLIC_LIST = 'tipme:public-list';

/** A list route's item (`{ data: [item], next_cursor }`), for the public OpenAPI file. */
export const PublicListResponse = (schema: z.ZodType) =>
  applyDecorators(
    SetMetadata(PUBLIC_RESPONSE, schema),
    SetMetadata(PUBLIC_LIST, true),
  );

export const GITHUB_ENDPOINT = 'tipme:github-endpoint';

/**
 * The GitHub secret scanning endpoint (step 10): no key rule and no switch; GitHub's signature over
 * the raw body authenticates the call, which the controller checks before reading anything.
 */
export const GithubEndpoint = () => SetMetadata(GITHUB_ENDPOINT, true);
