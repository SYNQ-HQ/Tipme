'use client';
import { createHighlights } from 'fumadocs-core/highlight/highlights';
import { createOpenAPIPage } from 'fumadocs-openapi/ui';
import { safeHighlighter } from '@/lib/highlighter.mjs';

// "Try it" stays off for now: the console must only ever accept test keys (spec "Try it"), and turning
// it on is its own change.
export const OpenAPIPage = createOpenAPIPage({
  highlighter: safeHighlighter(createHighlights()),
  playground: { enabled: false },
});
