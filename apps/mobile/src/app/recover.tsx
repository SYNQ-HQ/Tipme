import { JoinScreen } from '~/account/join';
import { Recover } from '~/account/recover';

export default function RecoverScreen() {
  return (
    <JoinScreen testID="recover" back>
      <Recover />
    </JoinScreen>
  );
}
