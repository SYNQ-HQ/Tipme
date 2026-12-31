import { useLocalSearchParams } from 'expo-router';
import { KeyPage } from '~/developers/key-pages';

export default function KeyScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <KeyPage key={id} id={id} />;
}
