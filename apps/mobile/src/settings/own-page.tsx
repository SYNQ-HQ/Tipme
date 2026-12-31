import { Redirect, useRouter } from 'expo-router';
import { UsernamePage } from '~/account/username-page';
import { useShell } from '~/shell/session';

/** A login with no page makes one: sign up's own check, claim and words. Then the welcome opens. */
export function OwnPage() {
  const router = useRouter();
  if (useShell().profile) return <Redirect href="/dashboard/more" />;
  return (
    <UsernamePage
      title="Choose your username"
      lead="This is the link you’ll share, so pick one you’ll keep. Changing it later is part of Pro."
      onClaimed={() => router.replace('/dashboard/welcome')}
    />
  );
}
