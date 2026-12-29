import assert from 'node:assert/strict';
import { test } from 'node:test';
import { operationMarkdown } from '../lib/operation-markdown.mjs';

test('one API call as Markdown: the address, what it takes and what it answers', () => {
  assert.equal(
    operationMarkdown(
      {
        servers: [{ url: 'https://open.example.com' }],
        paths: {
          '/v1/things': {
            post: {
              summary: 'Make a thing',
              description: 'Makes one.',
              parameters: [
                {
                  name: 'Idempotency-Key',
                  in: 'header',
                  required: true,
                  schema: { type: 'string' },
                  description: 'Your key.',
                },
                { name: 'limit', in: 'query', schema: { type: 'integer' } },
              ],
              requestBody: {
                content: {
                  'application/json': { schema: { type: 'object' } },
                },
              },
              responses: {
                201: {
                  description: 'Made.',
                  content: {
                    'application/json': {
                      schema: { $ref: '#/components/schemas/Thing' },
                    },
                  },
                },
                429: {
                  description: 'Too many.',
                  content: {
                    'application/json': {
                      schema: { type: 'object' },
                      examples: { A: { value: { a: 1 } }, B: { value: 2 } },
                    },
                  },
                },
              },
            },
          },
        },
        components: { schemas: { Thing: { type: 'string' } } },
      },
      'post',
      '/v1/things',
    ),
    `# Make a thing

\`POST https://open.example.com/v1/things\`

Makes one.

## Send

- \`Idempotency-Key\` (header, required, string): Your key.
- \`limit\` (query, optional, integer)

The JSON body, as a JSON Schema:

\`\`\`json
{
  "type": "object"
}
\`\`\`

## Answers

### 201

Made.

\`\`\`json
{
  "type": "string"
}
\`\`\`

### 429

Too many.

\`\`\`json
{
  "a": 1
}
\`\`\`
`,
  );
});
