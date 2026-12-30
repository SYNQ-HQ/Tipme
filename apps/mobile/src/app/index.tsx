import { Redirect } from 'expo-router';

/** The dashboard asks who is signed in and sends everyone else to the first screen (shell/session.tsx). */
export default function Open() {
  return <Redirect href={'/dashboard' as never} />;
}
