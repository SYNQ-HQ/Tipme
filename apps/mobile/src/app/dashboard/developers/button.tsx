import { useLocalSearchParams } from 'expo-router';
import { Developers } from '~/developers/developers';

/** `?tab=qr` and the like: which way of adding it is shown first. */
export default function ButtonScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <Developers tab="button" how={tab} />;
}
