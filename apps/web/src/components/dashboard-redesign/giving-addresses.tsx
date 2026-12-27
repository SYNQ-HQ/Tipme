'use client';
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from 'next/navigation';
import { useEffect } from 'react';
import { Bone } from './parts';

const OLD = /^\/dashboard\/giving\/(settlement|transactions|gifts\/[^/]+)\/?$/;

/**
 * The addresses today's gifts and Settlement have: in the redesign each is a part of the Giving page,
 * `/gifts/<id>` with that gift's sheet open. Next keeps a page you left hidden in the
 * document: go nowhere from behind another screen.
 */
export function RedesignGivingAddress({ part }: { part: 'gifts' | 'money' }) {
  const router = useRouter();
  const here = OLD.test(usePathname() ?? '');
  const org = useSearchParams().get('org');
  const { giftId } = useParams<{ giftId?: string }>();
  useEffect(() => {
    if (!here) return;
    const query = new URLSearchParams();
    if (org) query.set('org', org);
    if (giftId) query.set('gift', giftId);
    router.replace(`/dashboard/giving?${query}#${part}`);
  }, [here, org, giftId, part, router]);
  if (!here) return null;
  return (
    <div role="status" className="dr-panel dr-bones">
      <span className="sr-only">
        {part === 'gifts' ? 'Loading gifts' : 'Loading your money'}
      </span>
      <Bone height={28} width="50%" />
      <Bone height={60} />
    </div>
  );
}
