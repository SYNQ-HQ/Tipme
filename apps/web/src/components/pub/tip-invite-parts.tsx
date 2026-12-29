'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { tipInviteMessage } from '@tipme/contracts/tip-invite';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { Heart, type HeartMood } from '@/components/dashboard-redesign/heart';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { formatNaira } from '@/lib/demo-amount';
import { inviteLink } from '@/lib/tip-invites/words';
import { PubButton, pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';

/** The heart above a page with one thing to say. */
export const QuietHeart = ({ mood }: { mood: HeartMood }) => (
  <div className="pub-one__heart">
    <HeartButton mood={mood} />
  </div>
);
/** The glad heart over a page's first words. */
export const InviteHeart = () => (
  <span className="pub-inv-heart">
    <Heart mood="glad" />
  </span>
);

export const goToTipMe = (
  <Link className={pubButton('go')} href="/">
    Go to TipMe
  </Link>
);

/** The tip_invites switch is off, or was turned off while the page was open. */
export function InvitesClosed() {
  return (
    <PubQuiet title="Invites are closed right now" actions={goToTipMe}>
      Please try again later.
    </PubQuiet>
  );
}

/** Two halves of a page that is still being read. */
export function InviteLoading({ label }: { label: string }) {
  return (
    <div className="pub-two pub-two--mid" role="status">
      <span className="sr-only">{label}</span>
      <div className="pub-after">
        <span
          className="pub-bone"
          style={{ width: 96, height: 96, borderRadius: '50%' }}
        />
        <span className="pub-bone" style={{ width: '90%', height: 110 }} />
      </div>
      <div className="pub-card pub-after">
        {[28, 48, 48, 48, 56].map((height, index) => (
          <span key={index} className="pub-bone" style={{ height }} />
        ))}
      </div>
    </div>
  );
}

/** The two people and the amount in one message, and the ways to send it. TipMe sends nothing. */
export function useInviteMessage(invite: {
  code: string;
  recipientName: string;
  amountMinor: string;
}) {
  const [copied, setCopied] = useState(false);
  const [trouble, setTrouble] = useState('');
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const link = inviteLink(window.location.origin, invite.code);
  const words = tipInviteMessage({
    recipientName: invite.recipientName,
    amount: formatNaira(invite.amountMinor),
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(words + link);
      setTrouble('');
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setTrouble('We couldn’t copy it. Select the message and copy it.');
    }
  };
  const share = async () => {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ text: words + link });
    } catch (error) {
      // They closed the share list: nothing to say. Refused for another reason: copying still works.
      if ((error as { name?: string }).name !== 'AbortError') await copy();
    }
  };
  return { words, link, copied, trouble, copy, share };
}

export function ShareButton({ onShare }: { onShare: () => Promise<void> }) {
  return (
    <PubButton kind="go" onClick={() => void onShare()}>
      <NavIcon name="share" /> Share
    </PubButton>
  );
}

/** What happened to the copy, for someone who can't see the button change. */
export function CopySaid({
  copied,
  trouble,
}: {
  copied: boolean;
  trouble: string;
}) {
  return (
    <p className={trouble ? 'pub-bad' : 'sr-only'} role="status">
      {trouble || (copied ? 'Message copied' : '')}
    </p>
  );
}
