import { useLocalSearchParams } from 'expo-router';
import { SecurityPage } from '~/settings/security-page';

/** `?open=`: a link to one of its pages (settings/[part].tsx). */
export default function SecurityScreen() {
  const { open } = useLocalSearchParams<{ open?: string }>();
  return (
    <SecurityPage
      first={open === 'email' || open === 'recovery' ? open : undefined}
    />
  );
}
