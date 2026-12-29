import { useLocalSearchParams } from 'expo-router';
import { OneTip } from '~/tips/one-tip';

export default function Tip() {
  const { tipId } = useLocalSearchParams<{ tipId: string }>();
  return <OneTip tipId={tipId} />;
}
