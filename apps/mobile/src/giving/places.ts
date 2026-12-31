import type { GivingInside, GivingPart } from '@/lib/redesign-giving';

/** A place in Giving: a part, or a page inside Details by the name the website's links use. */
export type Place = GivingPart | GivingInside | 'bank' | 'route';

export const placeOf = (organisationId: string, part?: Place): string =>
  `/dashboard/giving?org=${encodeURIComponent(organisationId)}${part ? `&part=${part}` : ''}`;

export const REGISTER = '/dashboard/giving/register';

/** Every code to print, or the one at `code`'s path. */
export const printPlace = (organisationId: string, code?: string) =>
  `/dashboard/giving/codes/print?${new URLSearchParams({ org: organisationId, ...(code ? { code } : {}) })}`;
