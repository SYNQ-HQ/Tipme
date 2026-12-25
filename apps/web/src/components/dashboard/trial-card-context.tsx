'use client';
import { createContext } from 'react';
import type { TrialCard, TrialDashboard } from '@tipme/contracts';

/**
 * The dashboard trial's card for this person, from the read every dashboard load makes
 * (dashboard-preview-toggle.tsx); null for everyone who isn't in the trial. Home draws it.
 */
export interface TrialCardValue {
  card: TrialCard;
  /** Which dashboard this page is drawn as. */
  dashboard: TrialDashboard;
  /** Answered, or "Not now": gone from Home at once. The API keeps it away for good. */
  putAway: () => void;
}

export const TrialCardContext = createContext<TrialCardValue | null>(null);
