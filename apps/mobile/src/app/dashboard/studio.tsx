import { useLocalSearchParams } from 'expo-router';
import { Studio } from '~/studio/studio';

export default function StudioPage() {
  const { template, style } = useLocalSearchParams<{
    template?: string;
    style?: string;
  }>();
  return <Studio template={template ?? null} style={style ?? null} />;
}
