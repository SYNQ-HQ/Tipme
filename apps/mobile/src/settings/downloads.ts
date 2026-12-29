import { useEffect, useState } from 'react';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import { apiDownload } from '@/lib/session-client';

/** The file goes to the phone's share sheet, to keep or send: nothing here says where it went. */
export function useDownload(path: string, file: string) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const get = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const day = new Date().toISOString().slice(0, 10);
    const result = await apiDownload(path, `${file}-${day}.csv`);
    setBusy(false);
    if (!result.ok)
      setProblem('We couldn’t prepare the file. Please try again.');
  };
  return { busy, problem, get };
}

/** Whether there are places to work at all: only while businesses are on (the read answers null when off). */
export function usePlacesOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let current = true;
    void loadBusinessRoles().then((roles) => {
      if (current) setOn(roles !== null);
    });
    return () => {
      current = false;
    };
  }, []);
  return on;
}
