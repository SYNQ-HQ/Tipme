// Ops → Market's words (moved unchanged from app/ops/market/page.tsx for the poster Market, plan
// 2026-12-14-ops-poster-platform). Relative imports only: node --test reads this file.
import type { MarketCategory } from '@tipme/contracts';

export const CATEGORIES: Record<MarketCategory, string> = {
  competitor: 'Competitor',
  social: 'Social mention',
  app_store: 'App store',
  press: 'Press',
  other: 'Other',
};
export type Point = { observedOn: string; value: number };
export const seriesKey = (e: { name: string; metric: string }) =>
  `${e.name} · ${e.metric}`;
