import { useLocalSearchParams } from 'expo-router';
import { PrintCode } from '~/qr/print';

export default function Print() {
  const { c, size } = useLocalSearchParams<{ c?: string; size?: string }>();
  return <PrintCode start={c ?? ''} size={size ?? ''} />;
}
