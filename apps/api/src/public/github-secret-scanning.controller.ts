import { createHash } from 'node:crypto';
import { Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { recordGithubLeak, type MailSealing } from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { z } from 'zod';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { OpenApiHidden } from '../openapi/hidden.js';
import { LOGGER } from '../tokens.js';
import { GithubEndpoint } from './access.js';
import { PublicApiException } from './errors.js';
import {
  GITHUB_SCANNING_KEYS,
  type GithubScanningKeys,
} from './github-keys.js';
import type { GithubRawRequest } from './github-raw-body.js';
import { verifyGithubSignature } from './github-signature.js';

/** The most tokens one report may hold (GitHub batches up to 1,000). */
export const GITHUB_BATCH_MAX = 1_000;

/** Longer than any TipMe key: answered false_positive without a lookup. */
const TOKEN_MAX = 1_000;

/**
 * The batch's shape only. Sizes are judged per item (review m4): one odd item must not fail the
 * batch, or GitHub would resend it, live keys and all, forever.
 */
const batchSchema = z
  .array(
    z.looseObject({
      token: z.string(),
      type: z.unknown().optional(),
      url: z.unknown().optional(),
      source: z.unknown().optional(),
    }),
  )
  .max(GITHUB_BATCH_MAX);

/** A string field kept only when it is a string within `max`; anything else is dropped. */
const within = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.length <= max ? value : null;

export interface GithubFeedback {
  token_hash: string;
  token_type: string;
  label: 'true_positive' | 'false_positive';
}

/**
 * GitHub secret scanning partner endpoint (public API step 10, decisions 6 and 7), on the public host.
 * GitHub posts a JSON array of tokens it found in public; each request is signed (ECDSA P-256 over the
 * raw body) with a key GitHub lists. Unsigned, unknown key or bad signature: 401 before anything is
 * read. Then each token: shape and checksum, then its hash; a working live secret key is revoked at
 * once and its owner emailed. The answer is GitHub's feedback format, with the token's SHA-256, never
 * the token. Works whatever `developer_api` and `developer_test_mode` say: a leaked key must stop even
 * while the API is closed. Logs carry counts and key public ids only.
 */
@Controller('github')
@GithubEndpoint()
@OpenApiHidden()
export class GithubSecretScanningController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(GITHUB_SCANNING_KEYS) private readonly keys: GithubScanningKeys,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  @Post('secret-scanning')
  @HttpCode(200)
  async report(@Req() request: GithubRawRequest): Promise<GithubFeedback[]> {
    if (request.githubTooLarge)
      throw new PublicApiException('PAYLOAD_TOO_LARGE');
    const keyId = request.header('github-public-key-identifier') ?? '';
    const signature = request.header('github-public-key-signature') ?? '';
    const raw: unknown = request.body;
    if (!keyId || !signature || !Buffer.isBuffer(raw))
      throw new PublicApiException('UNAUTHENTICATED');
    const pem = await this.keys.keyFor(keyId);
    if (!pem || !verifyGithubSignature(raw, signature, pem)) {
      this.logger.warn({ event: 'github_scanning.refused' });
      throw new PublicApiException('UNAUTHENTICATED');
    }
    let parsed: z.infer<typeof batchSchema>;
    try {
      const result = batchSchema.safeParse(JSON.parse(raw.toString('utf8')));
      if (!result.success) throw new Error('shape');
      parsed = result.data;
    } catch {
      throw new PublicApiException('VALIDATION_FAILED', { fields: ['(body)'] });
    }
    const feedback: GithubFeedback[] = [];
    const revoked: string[] = [];
    let found = 0;
    for (const item of parsed) {
      const result =
        item.token.length > TOKEN_MAX
          ? { label: 'false_positive' as const, keyId: null, outcome: null }
          : await recordGithubLeak(this.database.db, this.sealing, {
              token: item.token,
              source: within(item.source, 200),
              url: within(item.url, 10_000),
            });
      if (result.label === 'true_positive') found += 1;
      if (result.outcome === 'revoked' && result.keyId)
        revoked.push(result.keyId);
      feedback.push({
        token_hash: createHash('sha256')
          .update(item.token, 'utf8')
          .digest('hex'),
        token_type: within(item.type, 200) ?? '',
        label: result.label,
      });
    }
    this.logger.info({
      event: 'github_scanning.report',
      tokens: parsed.length,
      found,
      revoked_keys: revoked,
    });
    return feedback;
  }
}
