import { useLocalSearchParams } from 'expo-router';
import { modeAsked } from '~/developers/frame';
import { KeysPage } from '~/developers/key-pages';

/** `?make=live`: with a new one asked for at once. */
export default function KeysScreen() {
  const { make } = useLocalSearchParams<{ make?: string }>();
  return <KeysPage make={modeAsked(make)} />;
}
