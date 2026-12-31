import { useEffect, useState } from 'react';

/**
 * Our payment partner's page opens over the app. On coming back everything is read again the way the website
 * does on its return: the server asks the partner, and the address proves nothing. Give what reads the
 * payment account this as its `key`.
 */
export function useBackFromPartner(): number {
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const back = () => {
      location.search = '?payment-account=return';
      setVisit((n) => n + 1);
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  // What it is the key of has read it by now: a child's effects run first.
  useEffect(() => {
    location.search = '';
  }, [visit]);
  return visit;
}
