import { useRouter } from 'expo-router';
import { useSignIn } from '@/app/sign-in/use-sign-in';
import { useReleaseFlags } from '@/components/release-flags-context';
import { Flow } from '~/shell/flow';
import { Button } from '~/ui/press';
import { useEmailPages } from './email-pages';
import { wayOut } from './leave';

/** Signing in with a code by email; there is no password. */
export function SignIn() {
  const router = useRouter();
  const flags = useReleaseFlags();
  const { pages, back } = useEmailPages({
    title: 'Sign in',
    onSignedIn: useSignIn(flags?.businessSignup === true),
    below: (
      <Button
        label="Can’t get into your email?"
        kind="plain"
        full
        onPress={() => router.push('/recover' as never)}
      />
    ),
  });
  return <Flow pages={pages} onBack={back} leave={wayOut(router)} />;
}
