import { useEffect, useEffectEvent } from 'react';
import { AppState } from 'react-native';
import type { MyProfile } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { apiFetch } from '@/lib/session-client';
import { listen, sweep, useBuying } from './buying';

const AGAIN_MS = 30_000;

/**
 * Hears the phone's store on every screen: a purchase approved later, one our server couldn't answer
 * for, Pro bought on another phone. Draws nothing.
 */
export function Purchases() {
  const { profile, setProfile } = useRecipient();
  const { said } = useBuying();
  const look = useEffectEvent(() => sweep(profile.plan === 'free'));
  useEffect(() => {
    const stop = listen();
    const again = () => void look();
    again();
    const watch = AppState.addEventListener('change', (state) => {
      if (state === 'active') again();
    });
    window.addEventListener('online', again);
    return () => {
      stop();
      watch.remove();
      window.removeEventListener('online', again);
    };
  }, []);
  // Paid, and our server hasn't said so: it is asked until it does.
  useEffect(() => {
    if (said !== 'checking') return;
    const timer = setInterval(() => void look(), AGAIN_MS);
    return () => clearInterval(timer);
  }, [said]);
  const read = useEffectEvent(async () => {
    const result = await apiFetch<MyProfile>('/v1/me/profile');
    if (result.ok) setProfile(result.data);
  });
  useEffect(() => {
    if (said === 'done') void read();
  }, [said]);
  return null;
}
