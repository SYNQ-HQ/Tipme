import type { TipsFilter } from '@/app/dashboard/tips/use-tips';

/** What each choice shows. */
export const SHOWS: Record<TipsFilter, string> = {
  all: 'All tips',
  notes: 'With a note',
  anonymous: 'Anonymous',
  abroad: 'From abroad',
  confirming: 'Being checked',
};
