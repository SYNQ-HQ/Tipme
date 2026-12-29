import { useLocalSearchParams } from 'expo-router';
import { CampaignCodePage } from '~/campaigns/code-page';

export default function OneCampaignCode() {
  const { id = '' } = useLocalSearchParams<{ id?: string }>();
  return <CampaignCodePage key={id} id={id} />;
}
