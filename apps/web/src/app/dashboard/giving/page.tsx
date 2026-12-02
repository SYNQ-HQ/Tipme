import type { Metadata } from 'next';
import { GivingShell } from './giving-shell';

export const metadata: Metadata = { title: 'Giving' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

export default function GivingPage() {
  return <GivingShell />;
}
