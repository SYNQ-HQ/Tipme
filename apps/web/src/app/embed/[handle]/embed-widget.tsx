'use client';
import { useEffect, useState, type MouseEvent } from 'react';
import {
  tipmePaidMessage,
  type EmbedColour,
  type EmbedStyle,
} from '@tipme/contracts';
import {
  EmbedBadge,
  EmbedButton,
  EmbedCard,
  EmbedSay,
  EmbedWho,
  Heart,
  nairaLabel,
} from '@/components/embed/embed-pieces';
import { openTip } from '@/lib/embed/open-tip';

/** The tip page a tap opens: the page, plus the chosen starting amount and the link's tag. */
export function tipPath(
  handle: string,
  amountMinor: number | null,
  tag: string | null,
): string {
  const query = new URLSearchParams();
  if (amountMinor !== null) query.set('amount', String(amountMinor / 100));
  if (tag) query.set('src', tag);
  const search = query.toString();
  return `/@${handle}${search ? `?${search}` : ''}`;
}

/**
 * The live button, badge or card inside /embed/<handle> (public API step 7, board B3). A tap opens
 * the normal tip page (decision 4); payment never happens here. When the tip page this frame opened
 * reports a paid tip (tipme:paid from this site's own receipt), the card says "Thank you." and the
 * same four keys go on to the website around the frame. Nothing is stored or sent anywhere else.
 */
export function EmbedWidget({
  style,
  colour,
  label,
  handle,
  displayName,
  firstName,
  photo,
  amountsMinor,
  startMinor,
  tag,
  dark,
}: {
  style: EmbedStyle;
  colour: EmbedColour;
  label: string;
  handle: string;
  displayName: string;
  firstName: string;
  photo: string | null;
  amountsMinor: number[];
  startMinor: number;
  tag: string | null;
  dark: boolean;
}) {
  const [chosen, setChosen] = useState(startMinor);
  const [paidMinor, setPaidMinor] = useState<number | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only this site's own receipt page can send it; anything else is ignored.
      if (event.origin !== window.location.origin) return;
      const data: unknown = event.data;
      if (typeof data !== 'object' || data === null) return;
      const { type, tip, amount, currency } = data as Record<string, unknown>;
      if (type !== 'tipme:paid') return;
      const message = tipmePaidMessage({
        publicId: typeof tip === 'string' ? tip : '',
        amountMinor: typeof amount === 'string' ? amount : '',
        currency: typeof currency === 'string' ? currency : '',
      });
      if (!message) return;
      setPaidMinor(Number(message.amount));
      // On to the website around the frame, exactly the four keys. '*': the host's origin is
      // unknown and the message holds nothing private.
      if (window.parent !== window) window.parent.postMessage(message, '*');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const open = (event: MouseEvent<HTMLAnchorElement>) =>
    openTip(event, event.currentTarget.href);

  if (style === 'button')
    return (
      <EmbedButton
        label={label}
        colour={colour}
        href={tipPath(handle, null, tag)}
        onClick={open}
      />
    );
  if (style === 'badge')
    return (
      <EmbedBadge
        handle={handle}
        colour={colour}
        href={tipPath(handle, null, tag)}
        onClick={open}
      />
    );
  const who = (
    <EmbedWho displayName={displayName} handle={handle} photo={photo} />
  );
  if (paidMinor !== null)
    return (
      <EmbedCard dark={dark} status>
        {who}
        <EmbedSay
          big="Thank you."
          line={`Your ${nairaLabel(paidMinor)} tip to ${firstName} went through. Your receipt is in the TipMe window.`}
        />
      </EmbedCard>
    );
  return (
    <EmbedCard dark={dark}>
      {who}
      <p className="tw-line">Liked this? Say thanks with a tip.</p>
      <div className="tw-chips" role="group" aria-label="Amount">
        {amountsMinor.map((minor) => (
          <button
            key={minor}
            type="button"
            aria-pressed={minor === chosen}
            onClick={() => setChosen(minor)}
          >
            {nairaLabel(minor)}
          </button>
        ))}
      </div>
      <a
        className="tmb"
        href={tipPath(handle, chosen, tag)}
        target="_blank"
        rel="opener"
        onClick={open}
      >
        <Heart />
        Tip {nairaLabel(chosen)}
      </a>
    </EmbedCard>
  );
}
