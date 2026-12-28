import { Claim } from '~/account/claim';
import { JoinScreen } from '~/account/join';
import { RobotCheck } from '~/account/robot-check';

export default function ClaimScreen() {
  return (
    <RobotCheck>
      <JoinScreen testID="claim" back>
        <Claim />
      </JoinScreen>
    </RobotCheck>
  );
}
