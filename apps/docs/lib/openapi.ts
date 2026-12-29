import { readFile } from 'node:fs/promises';
import { createOpenAPI } from 'fumadocs-openapi/server';
import { OPENAPI_SOURCE } from './openapi-source.mjs';
import { publicDocument } from './public-document.mjs';

/** The API's own file with the docs' words, as OpenAPI 3.1: what tools can read (/openapi.json). */
export const readDocument = async () =>
  publicDocument(JSON.parse(await readFile(OPENAPI_SOURCE, 'utf8')));

// Server-only: read at build time, so the static export holds the rendered reference.
export const openapi = createOpenAPI({
  input: { 'public-api': readDocument },
});
