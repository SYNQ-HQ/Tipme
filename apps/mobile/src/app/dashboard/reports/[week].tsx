import { useLocalSearchParams } from 'expo-router';
import { Week } from '~/reports/week';

/** One week to look back on. */
export default function WeekReport() {
  const { week } = useLocalSearchParams<{ week: string }>();
  return <Week key={week} week={week} />;
}
