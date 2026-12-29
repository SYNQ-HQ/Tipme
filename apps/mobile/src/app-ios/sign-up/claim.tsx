import { Claim } from '~/account/claim';
import { RobotCheck } from '~/account/robot-check';

export default function ClaimScreen() {
  return (
    <RobotCheck>
      <Claim />
    </RobotCheck>
  );
}
