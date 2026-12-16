import { createOpenAPI } from 'fumadocs-openapi/server';
import { OPENAPI_SOURCE } from './openapi-source.mjs';

// Server-only: read at build time, so the static export holds the rendered reference.
export const openapi = createOpenAPI({
  input: [OPENAPI_SOURCE],
});
