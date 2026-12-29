import { useLocalSearchParams } from 'expo-router';
import { TipButtonPage } from '~/developers/tip-button-page';

/** `?tab=link` and the like: which way of adding it is chosen first. */
export default function ButtonScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <TipButtonPage start={tab} />;
}
