import type {
  ApiKeyKind,
  ApiKeyMode,
  PublicApiScope,
} from '@tipme/contracts';
import type { AccessTokenRecord, ApiKeyRecord } from '@tipme/database';
import type { PublicRequest } from './access.js';
import { PublicApiException } from './errors.js';

/**
 * Who is calling the public API (step 8): an API key, or an OAuth app's access token for one
 * connected account. Both resolve to the account, the mode (which picks test or live tables), the
 * scopes and a key kind (an app counts as a secret key with its grant's scopes), so every route reads
 * the same fields whichever it is. An app can never do more than a key with the same scopes.
 */
export type PublicCaller =
  | {
      type: 'key';
      userId: string;
      mode: ApiKeyMode;
      scopes: PublicApiScope[];
      kind: ApiKeyKind;
      returnUrls: string[];
      key: ApiKeyRecord;
    }
  | {
      type: 'app';
      userId: string;
      mode: ApiKeyMode;
      scopes: PublicApiScope[];
      kind: 'secret';
      /** The app's registered checkout return URLs. */
      returnUrls: string[];
      app: AccessTokenRecord;
    };

/** The caller the key guard found, built from the key exactly as it was read. */
export const keyCaller = (key: ApiKeyRecord): PublicCaller => ({
  type: 'key',
  userId: key.userId,
  mode: key.mode,
  scopes: key.scopes,
  kind: key.kind,
  returnUrls: key.returnUrls,
  key,
});

export const appCaller = (app: AccessTokenRecord): PublicCaller => ({
  type: 'app',
  userId: app.userId,
  mode: app.mode,
  scopes: app.scopes,
  kind: 'secret',
  returnUrls: app.returnUrls,
  app,
});

/** The request's caller; UNAUTHENTICATED if the guards set none (a route that forgot its rule). */
export function callerOf(request: PublicRequest): PublicCaller {
  const caller = request.caller;
  if (!caller) throw new PublicApiException('UNAUTHENTICATED');
  return caller;
}

/** The key or grant a stored row (idempotency, checkouts, the request log) belongs to. */
export const ownerIdsOf = (
  caller: PublicCaller,
): { keyUuid: string | null; grantUuid: string | null } =>
  caller.type === 'key'
    ? { keyUuid: caller.key.uuid, grantUuid: null }
    : { keyUuid: null, grantUuid: caller.app.grantUuid };
