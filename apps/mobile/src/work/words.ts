import type { NoteReport } from '@tipme/contracts';
import type { InvitationProblem } from '@/app/dashboard/work/use-invitations';
import { stageDay } from '@/lib/referral-dates';

/** Why an invitation couldn't be answered. */
export const PROBLEM_WORDS: Record<InvitationProblem, string> = {
  not_live: 'Your TipMe page needs to be live first.',
  invalid:
    'This invitation isn’t valid any more. Ask the business for a new one.',
  already: 'You’re already there, so there’s nothing to accept.',
  failed: 'We couldn’t do that. Please try again.',
};

/** Why a note should be looked at. */
export const NOTE_REASONS: { id: NoteReport['reason']; label: string }[] = [
  { id: 'abusive', label: 'Abusive or threatening' },
  { id: 'spam', label: 'Spam or advertising' },
  { id: 'other', label: 'Something else' },
];
export const noteDay = (date: string) => stageDay(`${date}T12:00:00Z`);
