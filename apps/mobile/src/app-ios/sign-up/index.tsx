import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { putAsked } from '~/account/asked';
import { RobotCheck } from '~/account/robot-check';
import { SignUp } from '~/account/sign-up';

export default function SignUpScreen() {
  const asked = useLocalSearchParams<{ for?: string; handle?: string }>();
  // Before the flow is drawn: it reads the address once, as it starts.
  useState(() => putAsked(asked));
  return (
    <RobotCheck>
      <SignUp />
    </RobotCheck>
  );
}
