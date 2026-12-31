import { createPrivateKey } from 'node:crypto';
import { z } from 'zod';
import { askStore, signJwt, StoreUnavailableError } from './store.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** Signs in to one of Google's services as a service account; the answer is kept until it runs out. */
export function googleAccess(options: {
  clientEmail: string;
  privateKey: string;
  scope: string;
  fetchImpl: typeof fetch;
  now: () => Date;
}): () => Promise<string> {
  const { now } = options;
  const key = createPrivateKey(options.privateKey);
  let access: { token: string; until: number } | null = null;
  return async () => {
    if (access && now().getTime() < access.until) return access.token;
    const iat = Math.floor(now().getTime() / 1000);
    const { status, body } = await askStore(
      'google',
      options.fetchImpl,
      TOKEN_URL,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: signJwt(
            { alg: 'RS256', typ: 'JWT' },
            {
              iss: options.clientEmail,
              scope: options.scope,
              aud: TOKEN_URL,
              iat,
              exp: iat + 3600,
            },
            key,
          ),
        }).toString(),
      },
    );
    const answer = z
      .object({ access_token: z.string().min(1), expires_in: z.number() })
      .safeParse(body);
    if (status !== 200 || !answer.success)
      throw new StoreUnavailableError('google', `sign-in status ${status}`);
    access = {
      token: answer.data.access_token,
      // Renewed a minute early, so it never runs out on the way.
      until: now().getTime() + (answer.data.expires_in - 60) * 1000,
    };
    return access.token;
  };
}
