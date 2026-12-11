'use client';
import type {
  OpsGivingDefaultRoute,
  OpsGivingDefaultRouteInput,
} from '@tipme/contracts';
import { opsFetch } from '@/lib/ops-staff-api';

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
