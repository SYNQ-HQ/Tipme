'use client';
import BrokePoster from '@/components/public-poster/broke-poster';

/** One poster error screen; Try again does nothing here. */
export function ErrorScreen({ kind }: { kind: 'person' | 'global' }) {
  return <BrokePoster kind={kind} reset={() => undefined} />;
}
