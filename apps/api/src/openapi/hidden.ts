import { SetMetadata } from '@nestjs/common';

export const OPENAPI_HIDDEN = 'tipme:openapi-hidden';

/**
 * A controller left out of the OpenAPI document: a partner's own endpoint that is no part of the
 * API (GitHub secret scanning, step 10). Its route is still served.
 */
export const OpenApiHidden = () => SetMetadata(OPENAPI_HIDDEN, true);
