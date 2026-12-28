import { useLocalSearchParams } from 'expo-router';
import { Studio } from '~/studio/studio';

export default function StudioPage() {
  const { template } = useLocalSearchParams<{ template?: string }>();
  return <Studio template={template ?? null} />;
}
