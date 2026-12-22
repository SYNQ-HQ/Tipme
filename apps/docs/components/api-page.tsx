'use client';
import { createOpenAPIPage } from 'fumadocs-openapi/ui';

// "Try it" stays off for now: the console must only ever accept test keys (spec "Try it"), and turning
// it on is its own change.
export const OpenAPIPage = createOpenAPIPage({
  playground: { enabled: false },
});
