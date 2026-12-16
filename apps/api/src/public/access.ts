import { SetMetadata } from '@nestjs/common';
import type { ApiKeyKind, PublicApiScope } from '@tipme/contracts';
import type { ApiKeyRecord } from '@tipme/database';
import type { Request } from 'express';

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

export type PublicRequest = Request & { apiKey?: ApiKeyRecord };
