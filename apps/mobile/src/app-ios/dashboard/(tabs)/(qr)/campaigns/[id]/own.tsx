import { useLocalSearchParams } from 'expo-router';
import { CampaignOwnPage } from '~/campaigns/own';

export default function OneCampaignPage() {
  const { id = '' } = useLocalSearchParams<{ id?: string }>();
  return <CampaignOwnPage key={id} id={id} />;
}
