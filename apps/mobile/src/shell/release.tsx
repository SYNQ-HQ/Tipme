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

/**
 * What is switched on, and whether payments are real: the API's public /health/release, which the website
 * reads on its server. Read when the app opens and when it comes back after a minute away. Nothing is
 * guessed: unread is all off, and payments closed.
 */
export function Release({ children }: { children: ReactNode }) {
  const [release, setRelease] = useState<Partial<ReleaseInfo> | null>(null);
  useEffect(() => {
    let readAt = 0;
    let here = true;
    const read = async () => {
      if (Date.now() - readAt < FRESH_MS) return;
      try {
        const response = await fetch(apiUrl('/health/release'));
        if (!response.ok) return;
        const { data } = (await response.json()) as {
          data?: Partial<ReleaseInfo>;
        };
        readAt = Date.now();
        if (here && data) setRelease(data);
      } catch {
        // No answer: what was last known stays, and it is asked again when the app comes back.
      }
    };
    void read();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    return () => {
      here = false;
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
