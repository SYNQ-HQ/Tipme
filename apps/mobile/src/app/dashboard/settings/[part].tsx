import { useLocalSearchParams } from 'expo-router';
import { SettingsPart } from '~/settings/settings';

export default function SettingsPartScreen() {
  const { part } = useLocalSearchParams<{ part: string }>();
  return <SettingsPart key={part} id={part} />;
}
