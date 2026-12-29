// Which refusals each route can answer with, for its reference page. The API's own file says only
// "an error"; the codes, statuses and messages come from the API's list, never typed again here.
// test/operation-errors.test.mjs holds this to the API's code.
import {
  PUBLIC_API_ERRORS,
  publicErrorDocUrl,
} from '../../../packages/contracts/src/public-api/errors.ts';

const OWN = {
  'Pages.page': ['PAGE_NOT_YOURS', 'NOT_FOUND'],
  'Checkouts.create': [
    'VALIDATION_FAILED',
    'IDEMPOTENCY_KEY_REQUIRED',
    'AMOUNT_BELOW_MINIMUM',
    'RETURN_URL_NOT_ALLOWED',
    'PAGE_NOT_YOURS',
    'KEY_PAUSED',
    'NOT_FOUND',
    'IDEMPOTENCY_CONFLICT',
    'PAYLOAD_TOO_LARGE',
    'TOO_MANY_OPEN_CHECKOUTS',
  ],
  'Checkouts.read': ['NOT_FOUND'],
  'Tips.list': ['VALIDATION_FAILED'],
  'Tips.read': ['NOT_FOUND'],
  'Payouts.list': ['VALIDATION_FAILED'],
  'Events.list': ['VALIDATION_FAILED'],
  'Events.read': ['NOT_FOUND'],
};

/** What was wrong, in the example of a VALIDATION_FAILED. */
const FIELDS = { 'Checkouts.create': ['amount'] };

const TITLES = {
  400: 'Something in the request is wrong.',
  401: 'The key is missing or doesn’t work.',
  403: 'The key isn’t allowed to do this.',
  404: 'Not found.',
  409: 'The Idempotency-Key was used before.',
  413: 'Too large.',
  429: 'Too many.',
  500: 'Our fault.',
  503: 'Not available right now.',
};

const errorOf = (code, fields) => ({
  error: {
    code,
    message: PUBLIC_API_ERRORS[code].message,
    ...(code === 'VALIDATION_FAILED' ? { fields } : {}),
    request_id: 'req_…',
    doc_url: publicErrorDocUrl(code),
  },
});

/** The 4xx and 5xx answers of one operation, as OpenAPI responses. */
export function errorResponses(operation) {
  const id = operation.operationId;
  const codes = [
    ...(OWN[id] ?? []),
    'UNAUTHENTICATED',
    'KEY_REVOKED',
    ...(operation['x-tipme-scopes']?.length ? ['INSUFFICIENT_SCOPE'] : []),
    ...(operation['x-tipme-key-kinds']?.includes('publishable')
      ? []
      : ['KEY_KIND_NOT_ALLOWED']),
    'SECRET_KEY_IN_BROWSER',
    'ORIGIN_NOT_ALLOWED',
    'RATE_LIMITED',
    'INTERNAL_ERROR',
    'DEPENDENCY_UNAVAILABLE',
    'API_CLOSED',
  ];
  const byStatus = Map.groupBy(codes, (code) => PUBLIC_API_ERRORS[code].status);
  return Object.fromEntries(
    [...byStatus].map(([status, group]) => [
      status,
      {
        description: [
          TITLES[status],
          group
            .map(
              (code) =>
                `- [\`${code}\`](/errors#${code}): ${PUBLIC_API_ERRORS[code].message}`,
            )
            .join('\n'),
        ].join('\n\n'),
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
            examples: Object.fromEntries(
              group.map((code) => [
                code,
                {
                  summary: code,
                  value: errorOf(code, FIELDS[id] ?? ['cursor']),
                },
              ]),
            ),
          },
        },
      },
    ]),
  );
}
