import { Redirect } from 'expo-router';
import { Launch } from '~/shell/waiting';

/** The dashboard asks who is signed in (shell/session.tsx). The launch screen stays up until it is there. */
export default function Open() {
  return (
    <>
      <Launch label="Loading" />
      <Redirect href={'/dashboard' as never} />
    </>
  );
}
