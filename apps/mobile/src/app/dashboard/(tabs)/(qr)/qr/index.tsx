import { useLocalSearchParams } from 'expo-router';
import { MyQr } from '~/qr/my-qr';

export default function QrTab() {
  const { c = '' } = useLocalSearchParams<{ c?: string }>();
  return <MyQr start={c} />;
}
