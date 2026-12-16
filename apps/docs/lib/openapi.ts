import { readFile } from 'node:fs/promises';
import { createOpenAPI } from 'fumadocs-openapi/server';
import { OPENAPI_SOURCE } from './openapi-source.mjs';
import { publicDocument } from './public-document.mjs';

// Server-only: read at build time, so the static export holds the rendered reference.
export const openapi = createOpenAPI({
  input: {
    'public-api': async () =>
      publicDocument(JSON.parse(await readFile(OPENAPI_SOURCE, 'utf8'))),
  },
});
