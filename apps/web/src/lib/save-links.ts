'use client';
import type { MyProfile, PagePlan, SocialLink } from '@tipme/contracts';
import { legacyPatch, toRequest, type LinkRow } from './link-editor';
import { apiFetch } from './session-client';

/**
 * Saves the page's links as the plan allows, for today's Settings and the redesigned one. An API from
 * before social links has no links route: the old profile route takes the three fixed links and the
 * show switch.
 */
export const saveLinks = (input: {
  legacy: boolean;
  plan: PagePlan;
  rows: LinkRow[];
  show: boolean;
  /** Free: the links kept from Pro that weren't removed. */
  kept: SocialLink[];
}) =>
  input.legacy
    ? apiFetch<MyProfile>('/v1/me/profile', {
        method: 'PATCH',
        body: legacyPatch(input.rows, input.show),
      })
    : apiFetch<MyProfile>('/v1/me/links', {
        method: 'PUT',
        body: {
          links: toRequest(input.rows, input.plan),
          show: input.show,
          ...(input.plan === 'pro'
            ? {}
            : { hidden: input.kept.map((link) => link.url) }),
        },
      });
