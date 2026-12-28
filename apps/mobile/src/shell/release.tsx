import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import type { ReleaseInfo } from '@tipme/contracts';
import { PaymentModeProvider } from '@/components/payment-mode-context';
import { ReleaseFlagsProvider } from '@/components/release-flags-context';
import { releaseFlags } from '@/lib/business/available';
import { paymentMode } from '@/lib/payment-mode';
import { apiUrl } from '@/lib/session-client';

const ReleaseContext = createContext<Partial<ReleaseInfo> | null>(null);
/** What this copy of TipMe has switched on, or null while unknown (which reads as off). */
export const useRelease = () => useContext(ReleaseContext);

const FRESH_MS = 60_000;
/** Until the first answer, how long before asking again: soon, then every half a minute. */
const AGAIN_MS = [2_000, 5_000, 15_000, 30_000];

/**
 * What is switched on, and whether payments are real: the API's public /health/release, which the website
 * reads on its server. Read when the app opens and when it comes back after a minute away. Nothing is
 * guessed: unread is all off, and payments closed, so until the first answer it keeps asking.
 */
export function Release({ children }: { children: ReactNode }) {
  const [release, setRelease] = useState<Partial<ReleaseInfo> | null>(null);
  useEffect(() => {
    let readAt = 0;
    let here = true;
    let tries = 0;
    let again: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      if (Date.now() - readAt < FRESH_MS) return;
      clearTimeout(again);
      try {
        const response = await fetch(apiUrl('/health/release'));
        const { data } = (response.ok ? await response.json() : {}) as {
          data?: Partial<ReleaseInfo>;
        };
        if (data) {
          readAt = Date.now();
          if (here) setRelease(data);
          return;
        }
      } catch {
        // No answer: what was last known stays.
      }
      // Once something is known, the next ask is when the app comes back.
      if (!here || readAt > 0 || AppState.currentState === 'background') return;
      clearTimeout(again);
      again = setTimeout(
        () => void read(),
        AGAIN_MS[Math.min(tries++, AGAIN_MS.length - 1)],
      );
    };
    void read();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    return () => {
      here = false;
      clearTimeout(again);
      sub.remove();
    };
  }, []);
  return (
    <ReleaseContext value={release}>
      <ReleaseFlagsProvider flags={releaseFlags(release)}>
        <PaymentModeProvider mode={paymentMode(release)}>
          {children}
        </PaymentModeProvider>
      </ReleaseFlagsProvider>
    </ReleaseContext>
  );
}
