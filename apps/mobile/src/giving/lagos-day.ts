import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { lagosToday } from '@/lib/giving/dashboard-period';

/** The Lagos day, looked at again whenever someone comes back to the app. */
export function useLagosToday(): string {
  const [today, setToday] = useState(() => lagosToday());
  useEffect(() => {
    const watching = AppState.addEventListener('change', () =>
      setToday(lagosToday()),
    );
    return () => watching.remove();
  }, []);
  return today;
}
