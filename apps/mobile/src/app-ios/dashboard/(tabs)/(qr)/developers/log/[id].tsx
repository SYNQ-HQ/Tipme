import { useLocalSearchParams } from 'expo-router';
import { CallPage } from '~/developers/log-pages';

export default function CallScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <CallPage key={id} id={id} />;
}
