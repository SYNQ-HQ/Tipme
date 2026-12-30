import { useState } from 'react';
import { useSignIn } from '@/app/sign-in/use-sign-in';
import { useReleaseFlags } from '@/components/release-flags-context';
import { EmailCode } from './email-code';
import { JoinCard, JoinLede, JoinSwitch, JoinTitle } from './join';

/** Signing in with a code by email; there is no password. */
export function SignIn() {
  const flags = useReleaseFlags();
  const onSignedIn = useSignIn(flags?.businessSignup === true);
  const [done, setDone] = useState(false);
  if (done)
    return (
      <JoinCard inside="glad">
        <JoinTitle center>Welcome back</JoinTitle>
        <JoinLede center>Opening your dashboard.</JoinLede>
      </JoinCard>
    );
  return (
    <EmailCode
      title="Sign in"
      lede="There’s no password."
      onSignedIn={(result) => {
        setDone(true);
        onSignedIn(result);
      }}
      foot={
        <>
          <JoinSwitch
            before="New to TipMe?"
            label="Create your page"
            href="/sign-up"
          />
          <JoinSwitch label="Can’t get into your email?" href="/recover" />
        </>
      }
    />
  );
}
