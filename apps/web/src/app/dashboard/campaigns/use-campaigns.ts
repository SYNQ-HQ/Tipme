'use client';
import { useState, useSyncExternalStore } from 'react';
import type { CampaignList } from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';

// The Campaigns list's reads and state, shared by today's Campaigns page and the poster Campaigns
// behind dashboard_poster. Moved out of campaigns-view.tsx as it was: this file is the only place
// that reads the list.

const noSubscription = () => () => undefined;
export const useOrigin = () =>
  useSyncExternalStore(
    noSubscription,
    () => location.origin,
    () => '',
  );

export function useCampaigns() {
  const origin = useOrigin();
  const panel = usePanel<CampaignList>('/v1/me/campaigns', {
    live: ['tips.changed'],
  });
  const [showStopped, setShowStopped] = useState(false);
  return { origin, panel, showStopped, setShowStopped };
}
