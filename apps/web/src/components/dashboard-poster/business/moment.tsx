'use client';
import { useCallback, useRef } from 'react';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { buzz, reducedMotion } from '../effects';
import { playSound } from '../sound-toggle';
import { burst } from '../withdraw/burst';

/**
 * The reference's money moment for a business act (bizcreate / bizsplit: burst, kaching, buzz),
 * fired only after the API answered yes. The burst is left out under reduced motion and in lite
 * mode; the sound plays only if the person turned sound on.
 */
export function useBusinessMoment(): {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  fire: () => void;
} {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fire = useCallback(() => {
    if (!reducedMotion() && !readDashboardLite(window) && canvasRef.current)
      burst(canvasRef.current);
    playSound('kaching');
    buzz([14, 40, 22]);
  }, []);
  return { canvasRef, fire };
}
