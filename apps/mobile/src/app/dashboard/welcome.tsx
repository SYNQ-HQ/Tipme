import { JoinScreen } from '~/account/join';
import { Welcome } from '~/account/welcome';

export default function WelcomeScreen() {
  return (
    <JoinScreen testID="welcome" root={false}>
      <Welcome />
    </JoinScreen>
  );
}
