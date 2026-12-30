import { useLocalSearchParams } from 'expo-router';
import { Developers } from '~/developers/developers';
import { modeAsked } from '~/developers/frame';

export default function KeysScreen() {
  const { make } = useLocalSearchParams<{ make?: string }>();
  return <Developers tab="keys" make={modeAsked(make)} />;
}
