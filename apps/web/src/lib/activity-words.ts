// The words for an activity row's state, in one place: the Tips list (components/dashboard/
// activity-list.tsx) and the poster Home's rows (lib/poster-home-lower.ts) both read them, so the
// same withdrawal never reads two ways. No `@/` imports: node --test reads this file.

export const ACTIVITY_STATE_TEXT: Readonly<Record<string, string>> = {
  paid: 'Paid',
  confirming: 'Confirming',
  requested: 'Requested',
  processing: 'Processing',
  in_review: 'Being checked by our payment partner',
  sent: 'Sent',
  failed: 'Failed',
  reversed: 'Reversed',
};
