import { useNumberMove } from '@/app/dashboard/settings/sections/use-security';
import { whenAt } from '@/lib/redesign-withdraw';
import { Notice } from '~/ui/parts';

/** Someone asked to move this account to a new number: said above every part, until it is stopped. */
export function Moves() {
  const number = useNumberMove();
  const other = number.pending[0];
  return (
    <>
      {other && (
        <Notice
          title="Your number is about to change"
          body={`Someone asked to move this account to a number ending ${other.newPhoneHint} on ${whenAt(other.effectiveAt)}. If this wasn’t you, stop it now.`}
          action={{ label: 'Stop it', onPress: () => void number.cancel() }}
        />
      )}
    </>
  );
}
