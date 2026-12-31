import { useLocalSearchParams } from 'expo-router';
import { Campaign } from '~/campaigns/campaign';

export default function OneCampaign() {
  const { id = '' } = useLocalSearchParams<{ id?: string }>();
  return <Campaign key={id} id={id} />;
}
