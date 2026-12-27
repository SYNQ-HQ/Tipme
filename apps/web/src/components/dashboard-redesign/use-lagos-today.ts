'use client';
import { useEffect, useState } from 'react';
import { lagosToday } from '@/lib/giving/dashboard-period';

/** The Lagos day, looked at again whenever someone comes back to the page. */
export function useLagosToday() {
  const [today, setToday] = useState(() => lagosToday());
  useEffect(() => {
    const look = () => setToday(lagosToday());
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
    };
  }, []);
  return today;
}
