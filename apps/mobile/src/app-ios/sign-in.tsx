import { RobotCheck } from '~/account/robot-check';
import { SignIn } from '~/account/sign-in';

export default function SignInScreen() {
  return (
    <RobotCheck>
      <SignIn />
    </RobotCheck>
  );
}
