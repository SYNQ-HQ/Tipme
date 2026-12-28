import { JoinScreen } from '~/account/join';
import { RobotCheck } from '~/account/robot-check';
import { SignIn } from '~/account/sign-in';

export default function SignInScreen() {
  return (
    <RobotCheck>
      <JoinScreen testID="sign-in" back>
        <SignIn />
      </JoinScreen>
    </RobotCheck>
  );
}
