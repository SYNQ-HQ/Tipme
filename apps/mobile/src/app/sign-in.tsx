import { RobotCheck } from '~/account/robot-check';
import { SignIn } from '~/account/sign-in';
import { PurpleSide } from '~/pad/purple-side';

export default function SignInScreen() {
  return (
    <RobotCheck>
      <PurpleSide>
        <SignIn />
      </PurpleSide>
    </RobotCheck>
  );
}
