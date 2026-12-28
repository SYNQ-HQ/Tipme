import { useLocalSearchParams } from 'expo-router';
import { Month } from '~/reports/month';

/** One month to look back on (Pro). */
export default function MonthRecap() {
  const { month } = useLocalSearchParams<{ month: string }>();
  return <Month key={month} month={month} />;
}
