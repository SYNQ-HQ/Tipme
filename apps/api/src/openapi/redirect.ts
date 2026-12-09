import { SetMetadata } from '@nestjs/common';

export const OPENAPI_REDIRECT = 'tipme:openapi-redirect';

export interface RedirectResponseDoc {
  /** Where the visitor is sent, and what happens on the way. */
  description: string;
  /** Optional string query parameters the redirect reads, by name. */
  query?: Record<string, string>;
}

/** Marks a route that answers with a 302 and a Location header, so the document says so instead of "Success". */
export const OpenApiRedirect = (
  description: string,
  query?: Record<string, string>,
) => SetMetadata(OPENAPI_REDIRECT, { description, query });
