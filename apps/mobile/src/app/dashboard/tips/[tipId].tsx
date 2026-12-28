import { useLocalSearchParams } from 'expo-router';
import { TipsList } from '~/tips/tips';

/** A link to one tip: the list, with that tip open over it. */
export default function OneTip() {
  const { tipId } = useLocalSearchParams<{ tipId: string }>();
  return <TipsList openTipId={tipId} />;
}
