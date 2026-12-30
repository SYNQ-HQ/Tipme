import type { BusinessDetail } from '@tipme/contracts';
import { json, type stubServer } from './growing-server';
import { answerFrom } from './made-up/answer';
import { PARTS } from './made-up/parts';
import { BUSINESS } from './made-up/parts/business';

type Server = ReturnType<typeof stubServer>;
export const ID = BUSINESS.id;
export const AT = '/dashboard/business';
export const API = `/v1/me/businesses/${ID}`;

/** What the made-up server says at an address, changed. */
export async function changed<T>(
  server: Server,
  path: string,
  change: (data: T) => T,
): Promise<void> {
  const response = await answerFrom(PARTS, path);
  const { data } = (await response.json()) as { data: T };
  server.answers[`GET ${path}`] = () => json({ data: change(data) });
}
/** The business, as somebody else sees it or on another day. */
export const seenAs = (
  server: Server,
  change: (detail: BusinessDetail) => BusinessDetail,
) => changed<BusinessDetail>(server, API, change);

export const manager = (detail: BusinessDetail): BusinessDetail => ({
  ...detail,
  you: { role: 'location_manager', locationId: detail.locations[1]?.id },
  locations: detail.locations.slice(1),
});

/** One of the team, by the name it has on the made-up server. */
export const PEOPLE = {
  zuri: '68d1ba1c-214a-4148-b16f-5e6741ecbc0e',
  chinedu: '68d1ba1c-214a-4148-b16f-000000000003',
  femi: '68d1ba1c-214a-4148-b16f-000000000005',
};
