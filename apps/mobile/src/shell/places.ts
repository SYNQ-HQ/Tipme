import { API_ORIGIN, businessLogoSource } from '@/lib/avatar-source';
import { givingImageSource } from '@/lib/giving/image-source';
import type { Hat } from '@/lib/hats';

/** One name for a place in a list of them. */
export const keyOf = (hat: Hat) =>
  hat.kind === 'page'
    ? 'page'
    : hat.kind === 'work'
      ? `work-${hat.memberId}`
      : hat.kind === 'giving'
        ? `giving-${hat.organisationId}`
        : `business-${hat.businessId}`;

/** A place's own picture, for every kind but the person's page. */
export const logoOf = (hat: Exclude<Hat, { kind: 'page' }>) =>
  hat.kind === 'giving'
    ? givingImageSource(hat.logoPath, API_ORIGIN)
    : businessLogoSource(hat.logoPath, API_ORIGIN);
