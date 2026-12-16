'use client';
import { createOpenAPIPage } from 'fumadocs-openapi/ui';

// "Try it" stays off until test mode exists (public API step 2): there is nothing to call yet, and
// it must only ever accept test keys.
export const OpenAPIPage = createOpenAPIPage({
  playground: { enabled: false },
});
