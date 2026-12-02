import { refusalWords } from '@/lib/ops-answers';

/**
 * Why a staff change to a Giving organisation didn't go through, in staff words (Task 16), as the
 * Businesses screen says it. `verb` names the change ("verify it", "pause it").
 */
export function givingRefusal(
  answer: { status: number; code: string; message?: string },
  verb: string,
): string {
  switch (answer.code) {
    case 'VALIDATION_FAILED':
      return 'Nothing changed. It may have changed since you opened it, or its details aren’t sent: reload and check where it stands.';
    case 'GIVING_NOT_WAITING':
      return 'Nothing changed. It isn’t waiting on staff any more: reload and check where it stands.';
    case 'GIVING_NOT_VERIFIED':
      return 'Nothing changed. This organisation isn’t verified yet, so it has no giving page to pause.';
    case 'APPROVAL_SUBJECT':
      return `Nothing changed. You, or an account sharing your email, run this organisation, so you can’t ${verb}. Another staff member must.`;
    default:
      return refusalWords(answer);
  }
}
