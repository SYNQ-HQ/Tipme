import { useLocalSearchParams } from 'expo-router';
import { SentPage } from '~/developers/hook-pages';

/** One message, and which webhook (`?hook=`) it was sent to. */
export default function SentScreen() {
  const { id = '', hook = '' } = useLocalSearchParams<{
    id: string;
    hook?: string;
  }>();
  return <SentPage key={id} id={id} hook={hook} />;
}
