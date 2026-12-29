import 'reflect-metadata';
import { RequestMethod, type INestApplication } from '@nestjs/common';
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants.js';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum.js';
import { ModulesContainer } from '@nestjs/core';
import { apiErrorCodes, CAMPAIGN_SLUG_PATTERN } from '@tipme/contracts';
import { z } from 'zod';
import { createApp } from '../app.factory.js';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { RATE_LIMIT_ROUTE } from '../checkout/rate-limit.guard.js';
import { loadApiConfig, type ApiConfig } from '../config.js';
import {
  DeferredZodValidation,
  ZodValidationPipe,
} from '../http/zod-validation.pipe.js';
import { OPENAPI_HIDDEN } from './hidden.js';
import { OPENAPI_IMAGE, type ImageResponseDoc } from './image.js';
import { OPENAPI_REDIRECT, type RedirectResponseDoc } from './redirect.js';
import {
  OPENAPI_EVENT_STREAM,
  type EventStreamResponseDoc,
} from './event-stream.js';
import {
  OPS_ANY_STAFF,
  OPS_PERMISSION,
  OpsGuard,
  StaffGuard,
} from '../ops/ops.guard.js';

// OpenAPI 3.1 (PR-011, PRD §8), generated from what Nest actually registers: each controller's
// paths and methods, the guards that require a session, the admin permission, and the zod schema
// each validation pipe holds. Nothing is written by hand, so the document cannot drift.

/** Modules that exist only while payments and messages are pretend (mock providers, dev tools). */
const PRETEND_ONLY = new Set([
  'PretendInboxModule',
  'DiagnosticsModule',
  'MockCheckoutModule',
  'WebhooksModule',
]);

/**
 * Routes protected by something other than a session guard: what proves the caller. A route not
 * listed here and without a guard is public. (The access-control matrix, docs/security, is
 * generated from this, and its tests fail when a new public route is not reviewed.)
 */
const OTHER_ACCESS: Record<string, string> = {
  // A supporter's receipt: the tip's own status token.
  StatusController: 'status-token',
  // The receipt's live stream (addendum §3.6): the same token, in the Authorization header.
  TipLiveController: 'status-token',
  // TipMe's own payment page: the same token reads or opens the tip's payment.
  TipPaymentController: 'status-token',
  // The same for a gift: its receipt token reads or opens the gift's payment.
  GiftPaymentController: 'status-token',
  // PR B5: the supporter's note after paying (its session routes are classed by their guard).
  BusinessNotesController: 'status-token',
  // The payment provider: a signature over the raw body, with a replay window.
  MockWebhookController: 'provider-signature',
  BachsWebhookController: 'provider-signature',
  MailWebhookController: 'provider-signature',
  // CI (merges and deploys): a signature over the raw body with the changelog secret.
  ChangelogWebhookController: 'ci-signature',
  // The release check: a bearer token, and only on copies that say RELEASE_KIND=test.
  ReleaseRunsController: 'release-token',
};

type Json = Record<string, unknown>;
type Handler = (...args: unknown[]) => unknown;

const join = (...parts: string[]) =>
  `/${parts
    .flatMap((part) => part.split('/'))
    .filter(Boolean)
    .join('/')}`;

/** The schema a ZodValidationPipe holds (its constructor argument). */
function pipeSchema(pipes: unknown[] | undefined): z.ZodType | undefined {
  const pipe = pipes?.find((p) => p instanceof ZodValidationPipe) as
    { schema: z.ZodType } | undefined;
  return pipe?.schema;
}

export function jsonSchema(schema: z.ZodType): Json {
  const result = z.toJSONSchema(schema, {
    unrepresentable: 'any',
    io: 'input',
  }) as Json;
  // The document's own dialect applies; a per-schema $schema would only repeat it.
  delete result['$schema'];
  return result;
}

/** One route, as the describers see it: its controller, handler, verb and guards. */
export interface OpenApiRoute {
  controller: { name: string };
  handler: Handler;
  method: string;
  path: string;
  /** The controller's and the handler's own guards (`@UseGuards`), not app-wide ones. */
  guards: unknown[];
}

/**
 * What one Nest app's document needs beyond the routes themselves (spec 2026-12-16-public-api-design,
 * "Public OpenAPI"): its title, its components, and how its guards read as access, security and
 * extensions. The internal API and the public API each pass their own.
 */
export interface OpenApiOptions {
  info: Json;
  components: Json;
  /** The fields after `responses`: who may call the route, its security and extensions. */
  describe: (route: OpenApiRoute) => Json;
  /** The operation's tag (and the first part of its id); the controller name without "Controller". */
  tagOf?: (controller: { name: string }) => string;
  /** A route's own success body schema; otherwise the generic `DataResponse`. */
  successSchema?: (route: OpenApiRoute) => Json | undefined;
  /** Modules that exist only while payments and messages are pretend. */
  pretendModules?: ReadonlySet<string>;
}

/** The internal API's guards: session, CSRF, staff and the Ops permission. */
export function describeInternalRoute({
  controller,
  handler,
  method,
  guards,
}: OpenApiRoute): Json {
  const session = guards.some((g) => g === SessionGuard || g === OpsGuard);
  // Who may call it: the strongest guard that applies (grant > staff > recipient), else a
  // route-specific proof, else anyone.
  const anyStaff = Reflect.getMetadata(OPS_ANY_STAFF, handler) === true;
  const access = guards.includes(OpsGuard)
    ? anyStaff
      ? 'staff-any'
      : 'staff-grant'
    : guards.includes(StaffGuard)
      ? 'staff'
      : guards.includes(SessionGuard)
        ? 'recipient'
        : (OTHER_ACCESS[controller.name] ?? 'public');
  // The guard lets reads through (it only checks state-changing requests).
  const csrf = guards.includes(CsrfGuard) && method !== 'get';
  const rateLimit = Reflect.getMetadata(RATE_LIMIT_ROUTE, handler) as
    string | undefined;
  const permission = Reflect.getMetadata(OPS_PERMISSION, handler) as
    string | string[] | undefined;
  return {
    'x-tipme-access': access,
    ...(csrf ? { 'x-tipme-csrf': true } : {}),
    ...(rateLimit ? { 'x-tipme-rate-limit': rateLimit } : {}),
    ...(session ? { security: [{ session: [] }] } : {}),
    ...(permission ? { 'x-tipme-permission': permission } : {}),
  };
}

function operation(
  options: OpenApiOptions,
  controller: { name: string },
  handler: Handler,
  method: string,
  path: string,
  pretend: boolean,
  variant: number,
): Json {
  const guards = [
    ...((Reflect.getMetadata(GUARDS_METADATA, controller) as unknown[]) ?? []),
    ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[]) ?? []),
  ];
  const route: OpenApiRoute = { controller, handler, method, path, guards };
  const args = Object.entries(
    (Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      controller,
      handler.name,
    ) as Record<string, { data?: unknown; pipes?: unknown[] }>) ?? {},
  );
  const of = (type: RouteParamtypes) =>
    args.filter(([key]) => key.split(':')[0] === String(type));

  const parameters: Json[] = [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({
    name: m[1],
    in: 'path',
    required: true,
    schema: { type: 'string' },
  }));
  for (const [, query] of of(RouteParamtypes.QUERY)) {
    const schema = pipeSchema(query.pipes);
    if (!schema) continue;
    const shape = jsonSchema(schema) as {
      properties?: Record<string, Json>;
      required?: string[];
    };
    for (const [name, property] of Object.entries(shape.properties ?? {}))
      parameters.push({
        name,
        in: 'query',
        required: shape.required?.includes(name) ?? false,
        schema: property,
      });
  }
  const image = Reflect.getMetadata(OPENAPI_IMAGE, handler) as
    ImageResponseDoc | undefined;
  const eventStream = Reflect.getMetadata(OPENAPI_EVENT_STREAM, handler) as
    EventStreamResponseDoc | undefined;
  const redirect = Reflect.getMetadata(OPENAPI_REDIRECT, handler) as
    RedirectResponseDoc | undefined;
  for (const [name, text] of Object.entries(redirect?.query ?? {}))
    parameters.push({
      name,
      in: 'query',
      required: false,
      description: text,
      schema: { type: 'string' },
    });
  if (image?.size)
    parameters.push({
      name: 'size',
      in: 'query',
      required: false,
      schema: { type: 'integer', enum: [...image.size] },
    });
  if (image?.campaign)
    parameters.push({
      name: 'campaign',
      in: 'query',
      required: false,
      description: image.campaign,
      schema: { type: 'string', pattern: CAMPAIGN_SLUG_PATTERN.source },
    });
  if (image?.colour)
    parameters.push({
      name: 'colour',
      in: 'query',
      required: false,
      description: image.colour.description,
      schema: { type: 'string', enum: [...image.colour.values] },
    });
  const bodySchema = of(RouteParamtypes.BODY)
    .map(([, body]) => pipeSchema(body.pipes))
    .find(Boolean);
  // A DeferredZodValidation body may be left out.
  const bodyOptional = of(RouteParamtypes.BODY).some(([, body]) =>
    body.pipes?.some(
      (p: unknown) => p instanceof DeferredZodValidation && p.optional,
    ),
  );

  const status = redirect
    ? 302
    : ((Reflect.getMetadata(HTTP_CODE_METADATA, handler) as
        number | undefined) ?? (method === 'post' ? 201 : 200));
  const tag =
    options.tagOf?.(controller) ?? controller.name.replace(/Controller$/, '');
  const success = options.successSchema?.(route);
  return {
    operationId: `${tag}.${handler.name}${variant > 0 ? `_${variant + 1}` : ''}`,
    tags: pretend ? [tag, 'pretend only'] : [tag],
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(bodySchema
      ? {
          requestBody: {
            required: !bodyOptional,
            content: { 'application/json': { schema: jsonSchema(bodySchema) } },
          },
        }
      : {}),
    responses: {
      [String(status)]:
        status === 204
          ? { description: 'Done; no body.' }
          : redirect
            ? {
                description: redirect.description,
                headers: {
                  Location: {
                    description: 'Where the visitor is sent next.',
                    schema: { type: 'string' },
                  },
                },
              }
            : eventStream
              ? {
                  description: eventStream.description,
                  content: {
                    'text/event-stream': { schema: { type: 'string' } },
                  },
                }
              : image
                ? {
                    description: image.description,
                    ...(image.headers
                      ? {
                          headers: Object.fromEntries(
                            Object.entries(image.headers).map(
                              ([name, text]) => [
                                name,
                                {
                                  description: text,
                                  schema: { type: 'string' },
                                },
                              ],
                            ),
                          ),
                        }
                      : {}),
                    content: {
                      'image/png': {
                        schema: { type: 'string', format: 'binary' },
                      },
                    },
                  }
                : {
                    description: 'Success.',
                    content: {
                      'application/json': {
                        schema: success ?? {
                          $ref: '#/components/schemas/DataResponse',
                        },
                      },
                    },
                  },
      default: {
        description:
          'An error with a stable code; never echoes request values.',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
    },
    ...options.describe(route),
  };
}

export function buildOpenApi(
  app: INestApplication,
  options: OpenApiOptions = INTERNAL_OPENAPI,
): Json {
  const paths: Record<string, Record<string, Json>> = {};
  for (const module of app.get(ModulesContainer).values()) {
    const pretend = options.pretendModules?.has(module.metatype.name) ?? false;
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as unknown as {
        name: string;
        prototype: Record<string, unknown>;
      };
      if (Reflect.getMetadata(OPENAPI_HIDDEN, controller) === true) continue;
      const bases = [
        (Reflect.getMetadata(PATH_METADATA, controller) as
          string | string[] | undefined) ?? '',
      ].flat();
      for (const key of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[key];
        if (typeof handler !== 'function' || key === 'constructor') continue;
        const verb = Reflect.getMetadata(METHOD_METADATA, handler) as
          RequestMethod | undefined;
        if (verb === undefined) continue;
        const method = RequestMethod[verb].toLowerCase();
        const own = [
          (Reflect.getMetadata(PATH_METADATA, handler) as
            string | string[] | undefined) ?? '',
        ].flat();
        // A handler on several paths (e.g. /health and /health/live) gets one id per path.
        let variant = 0;
        for (const base of bases)
          for (const sub of own) {
            const path = join(base, sub).replace(/:(\w+)/g, '{$1}');
            (paths[path] ??= {})[method] = operation(
              options,
              controller,
              handler as Handler,
              method,
              path,
              pretend,
              variant++,
            );
          }
      }
    }
  }
  const sorted = Object.fromEntries(
    Object.entries(paths)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([path, item]) => [
        path,
        Object.fromEntries(Object.entries(item).sort()),
      ]),
  );
  return {
    openapi: '3.1.0',
    info: options.info,
    paths: sorted,
    components: options.components,
  };
}

/** The internal API's document (docs/api/openapi.json). */
export const INTERNAL_OPENAPI: OpenApiOptions = {
  info: {
    title: 'TipMe API',
    version: '1',
    description:
      'Generated from the running API (pnpm api:openapi). Money is integer minor units as strings plus an ISO currency. Payments are pretend until the processor and funds flow are approved.',
  },
  components: {
    securitySchemes: {
      session: {
        type: 'apiKey',
        in: 'cookie',
        name: 'tipme_session',
        description:
          'The recipient or staff session. Changes also need the x-tipme-csrf header.',
      },
    },
    schemas: {
      DataResponse: {
        type: 'object',
        required: ['data'],
        properties: { data: {} },
      },
      ErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message', 'reference'],
            properties: {
              code: { type: 'string', enum: [...apiErrorCodes] },
              message: { type: 'string' },
              reference: { type: 'string' },
              reason: {
                type: 'string',
                description: 'Why a serious action stopped, as a fixed code.',
              },
              fields: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
  },
  describe: describeInternalRoute,
  pretendModules: PRETEND_ONLY,
};

/**
 * The API with every module on (pretend payments and messages, diagnostics), for generating the
 * document. Placeholder secrets only; local Postgres and Redis defaults.
 */
export async function createOpenApiApp(): Promise<INestApplication> {
  const app = await createApp(openApiConfig());
  await app.init();
  return app;
}

/** Placeholder settings for building a document: no secrets, local Postgres and Redis defaults. */
export function openApiConfig(): ApiConfig {
  return loadApiConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    DATABASE_URL:
      process.env['DATABASE_URL'] ??
      'postgres://tipme_local:tipme_local_password@127.0.0.1:5432/tipme_local',
    REDIS_URL: process.env['REDIS_URL'] ?? 'redis://127.0.0.1:6379',
    DIAGNOSTICS_ENABLED: 'true',
    MOCK_PROVIDER_WEBHOOK_SECRET: 'openapi-placeholder-secret-32-characters',
    STATUS_TOKEN_SECRET: 'openapi-placeholder-secret-32-characters',
    AUTH_CODE_SECRET: 'openapi-placeholder-secret-32-characters',
    WEB_REVALIDATE_SECRET: 'openapi-placeholder-secret-32-characters',
    OPS_TOTP_KEY: Buffer.alloc(32, 7).toString('base64'),
    MAIL_SEAL_KEY: Buffer.alloc(32, 7).toString('base64'),
  });
}
