'use client';
import type {
  GivingDirectAccountStart,
  GivingRouteView,
  OpsGivingDefaultRoute,
  OpsGivingDefaultRouteInput,
  OpsGivingRoutePanel,
  OpsGivingRouteSwitchInput,
} from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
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

/** Staff read the organisation's account back (no money moves; a fresh code, as it writes). */
export const checkOrganisationDirectAccount = (organisationId: string) =>
  opsFetch<OpsGivingRoutePanel>(
    organisationRoutePath(organisationId, '/direct-account/refresh'),
    { method: 'POST' },
  );

// The organisation's own (owner-side) calls: under `/v1/me/`, credentialed.
const ownRoutePath = (organisationId: string, tail = '') =>
  `/v1/me/giving/organisations/${encodeURIComponent(organisationId)}/route${tail}`;

export const loadOwnRoute = (organisationId: string) =>
  apiFetch<GivingRouteView>(ownRoutePath(organisationId));

/** Owner only: opens the account's set-up; the answer carries the page to go to. */
export const startDirectAccount = (organisationId: string) =>
  apiFetch<GivingDirectAccountStart>(
    ownRoutePath(organisationId, '/direct-account'),
    { method: 'POST' },
  );

/** Reads the account's state again (after coming back from set-up, or on request). */
export const refreshDirectAccount = (organisationId: string) =>
  apiFetch<GivingRouteView>(
    ownRoutePath(organisationId, '/direct-account/refresh'),
    { method: 'POST' },
  );
