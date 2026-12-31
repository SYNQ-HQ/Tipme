import { LockAsked } from '~/lock/offer';
import { Raised } from '~/shell/bars';

export default function LockPage() {
  return (
    <Raised>
      <LockAsked />
    </Raised>
  );
}
