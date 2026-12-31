import { Claim } from '~/account/claim';
import { RobotCheck } from '~/account/robot-check';
import { PurpleSide } from '~/pad/purple-side';

export default function ClaimScreen() {
  return (
    <RobotCheck>
      <PurpleSide>
        <Claim />
      </PurpleSide>
    </RobotCheck>
  );
}
