'use client';
import type {
  OpsGivingDefaultRoute,
  OpsGivingDefaultRouteInput,
  OpsGivingRoutePanel,
  OpsGivingRouteSwitchInput,
} from '@tipme/contracts';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

// Giving phase 2, slice 2: the route screens' calls. Ops calls go through the admin client, so a
// fresh code is asked for when the server needs one. Owner calls join this file with the owner's
// route screens.

export const DEFAULT_ROUTE_PATH = '/v1/ops/giving/default-route';

export const loadDefaultRoute = () =>
  opsFetch<OpsGivingDefaultRoute>(DEFAULT_ROUTE_PATH);

export const changeDefaultRoute = (body: OpsGivingDefaultRouteInput) =>
  opsFetch<OpsGivingDefaultRoute>(DEFAULT_ROUTE_PATH, {
    method: 'POST',
    body,
  });

const organisationRoutePath = (organisationId: string, tail = '') =>
  `/v1/ops/giving/organisations/${encodeURIComponent(organisationId)}/route${tail}`;

export const loadOrganisationRoute = (organisationId: string) =>
  opsFetch<OpsGivingRoutePanel>(organisationRoutePath(organisationId));

/** May wait for a second person (202), or run at once when nobody else can approve. */
export const switchOrganisationRoute = (
  organisationId: string,
  body: OpsGivingRouteSwitchInput,
) =>
  opsAct<OpsGivingRoutePanel>(
    organisationRoutePath(organisationId, '/switch'),
    {
      method: 'POST',
      body,
    },
  );

/** Staff open the organisation's own account for it; one person, a reason, no link for staff. */
export const openOrganisationDirectAccount = (
  organisationId: string,
  reason: string,
) =>
  opsFetch<OpsGivingRoutePanel>(
    organisationRoutePath(organisationId, '/direct-account'),
    { method: 'POST', body: { reason } },
  );
