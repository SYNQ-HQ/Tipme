import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import {
  OAUTH_ERRORS,
  PUBLIC_API_ERROR_CODES,
  revokeRequestSchema,
  tokenRequestSchema,
  tokenResponseSchema,
} from '@tipme/contracts';
import type { z } from 'zod';
import {
  buildOpenApi,
  jsonSchema,
  openApiConfig,
  type OpenApiOptions,
  type OpenApiRoute,
} from '../openapi/document.js';
import {
  OAUTH_ENDPOINT,
  PUBLIC_ACCESS,
  PUBLIC_LIST,
  PUBLIC_RESPONSE,
  type PublicAccessRule,
} from './access.js';
import { createPublicApp } from './public-app.factory.js';

type Json = Record<string, unknown>;

/** The public app's guards, as the document shows them: the key, its kinds and scopes. */
/** The OAuth token and revoke endpoints (step 8): form in, RFC 6749 JSON out, client auth. */
function describeOAuthEndpoint(kind: 'token' | 'revoke'): Json {
  return {
    'x-tipme-access': 'oauth-client',
    'x-tipme-rate-limit': 'client and address',
    'x-tipme-switch': 'oauth_apps',
    security: [{ oauthClient: [] }, {}],
    requestBody: {
      required: true,
      content: {
        'application/x-www-form-urlencoded': {
          schema: jsonSchema(
            kind === 'token' ? tokenRequestSchema : revokeRequestSchema,
          ),
        },
      },
    },
    responses: {
      '200': {
        description:
          kind === 'token'
            ? 'Tokens (RFC 6749 5.1). Never cached.'
            : 'Revoked, or the token was unknown (RFC 7009 2.2).',
        content: {
          'application/json': {
            schema:
              kind === 'token'
                ? jsonSchema(tokenResponseSchema)
                : { type: 'object' },
          },
        },
      },
      default: {
        description: 'An RFC 6749 error (not the TipMe error shape).',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/OAuthErrorResponse' },
          },
        },
      },
    },
  };
}

function describePublicRoute({ handler, method }: OpenApiRoute): Json {
  const oauth = Reflect.getMetadata(OAUTH_ENDPOINT, handler) as
    'token' | 'revoke' | undefined;
  if (oauth) return describeOAuthEndpoint(oauth);
  const rule = Reflect.getMetadata(PUBLIC_ACCESS, handler) as
    PublicAccessRule | undefined;
  if (!rule) return { 'x-tipme-access': 'public' };
  return {
    'x-tipme-access': 'api-key',
    'x-tipme-key-kinds': rule.kinds,
    'x-tipme-scopes': rule.scopes,
    // Per account and mode, by plan (spec "Limits by plan").
    'x-tipme-rate-limit': 'account',
    security: [{ apiKey: [] }],
    // Every POST needs an `Idempotency-Key` header (spec "Conventions").
    ...(method === 'post' ? { 'x-tipme-idempotency-key': 'required' } : {}),
  };
}

function publicSuccessSchema({ handler }: OpenApiRoute): Json | undefined {
  const schema = Reflect.getMetadata(PUBLIC_RESPONSE, handler) as
    z.ZodType | undefined;
  if (!schema) return undefined;
  if (Reflect.getMetadata(PUBLIC_LIST, handler) === true)
    return {
      type: 'object',
      required: ['data', 'next_cursor'],
      properties: {
        data: { type: 'array', items: jsonSchema(schema) },
        next_cursor: {
          type: ['string', 'null'],
          description:
            'Pass as `cursor` for the next page; null on the last page.',
        },
      },
    };
  return {
    type: 'object',
    required: ['data'],
    properties: { data: jsonSchema(schema) },
  };
}

/** docs/api/public-openapi.json: the public developer API only, never an internal route. */
export const PUBLIC_OPENAPI: OpenApiOptions = {
  info: {
    title: 'TipMe developer API',
    version: '1',
    description:
      'The public TipMe API at https://open.usetipme.xyz (generated: pnpm api:public-openapi). Send an API key, or an app\'s access token from "Connect with TipMe" (`tm_oat_…`), as `Authorization: Bearer <key>`. Money is integer minor units as strings plus an ISO currency. Errors carry a stable code, a request id and a link to the docs.',
  },
  components: {
    securitySchemes: {
      apiKey: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'tm_{test|live}_{sk|pk}_…',
        description:
          "A TipMe API key. Secret keys (`sk`) only from servers; publishable keys (`pk`) only from the website origins listed on the key. An app's access token (`tm_oat_…`) works like a secret key with its grant's scopes, for the one account that connected it.",
      },
      oauthClient: {
        type: 'http',
        scheme: 'basic',
        description:
          "A server app's client id and client secret (or `client_id` and `client_secret` in the form). Public apps send `client_id` only.",
      },
    },
    schemas: {
      DataResponse: {
        type: 'object',
        required: ['data'],
        properties: { data: {} },
      },
      OAuthErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: { type: 'string', enum: [...OAUTH_ERRORS] },
          error_description: { type: 'string' },
        },
      },
      ErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message', 'request_id', 'doc_url'],
            properties: {
              code: { type: 'string', enum: [...PUBLIC_API_ERROR_CODES] },
              message: { type: 'string' },
              fields: {
                type: 'array',
                items: { type: 'string' },
                description: 'Where the request was not valid: paths only.',
              },
              request_id: { type: 'string', pattern: '^req_[0-9A-Za-z]{24}$' },
              doc_url: { type: 'string', format: 'uri' },
            },
          },
        },
      },
    },
  },
  describe: describePublicRoute,
  tagOf: (controller) =>
    controller.name.replace(/^Public/, '').replace(/Controller$/, ''),
  successSchema: publicSuccessSchema,
};

export async function createPublicOpenApiApp(): Promise<INestApplication> {
  const app = await createPublicApp(openApiConfig());
  await app.init();
  return app;
}

export const buildPublicOpenApi = (app: INestApplication): Json =>
  buildOpenApi(app, PUBLIC_OPENAPI);
