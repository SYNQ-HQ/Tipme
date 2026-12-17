'use client';
import { useEffect, useState } from 'react';

/** Renders once, then fails in the browser on purpose (see page.tsx). */
export function BrowserCrash() {
  const [crash, setCrash] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the failure must come after load
    setCrash(true);
  }, []);
  if (crash)
    throw new Error('Deliberate browser failure to test the error screen.');
  return <main id="main">Loading…</main>;
}
