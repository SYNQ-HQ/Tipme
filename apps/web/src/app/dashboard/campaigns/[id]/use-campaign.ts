'use client';
import type { CampaignDetail } from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { trackOwnPage } from '@/lib/analytics';
import { campaignLink } from '@/lib/campaign-link';
import { apiFetch } from '@/lib/session-client';
import { useOrigin } from '../use-campaigns';

// One campaign's read and its two requests, shared by today's page and the redesigned one behind
// dashboard_redesign. Moved out of campaign-view.tsx as they were: what is said after each is the
// caller's.

export function useCampaign(campaignId: string) {
  const origin = useOrigin();
  const panel = usePanel<CampaignDetail>(
    `/v1/me/campaigns/${encodeURIComponent(campaignId)}`,
    { live: ['tips.changed'] },
  );
  const detail = panel.data;
  const link =
    detail && origin ? campaignLink(origin, detail.handle, detail.slug) : null;
  /** True once the new name is saved. */
  const rename = async (name: string) => {
    if (!detail) return false;
    const result = await apiFetch(`/v1/me/campaigns/${detail.id}`, {
      method: 'PATCH',
      body: { name: name.trim() },
    });
    return result.ok;
  };
  /** True once it is stopped. */
  const stop = async () => {
    if (!detail) return false;
    const result = await apiFetch(`/v1/me/campaigns/${detail.id}/stop`, {
      method: 'POST',
    });
    return result.ok;
  };
  const shared = () => {
    if (detail)
      trackOwnPage('recipient_shared_link', {
        handle: detail.handle,
        surface: 'dashboard',
      });
  };
  return { panel, detail, link, rename, stop, shared };
}
