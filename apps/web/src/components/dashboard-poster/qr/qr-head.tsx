'use client';
import { useRecipient } from '@/components/account/recipient-context';
import { qrSentence } from '@/lib/poster-qr';
import { Chip } from '../chip';

/**
 * The poster My QR's head (reference lhd on #/qr): chip, heading, the giant "Scan me." and one
 * sentence. The handle is the signed-in page's own.
 */
export function QrHead() {
  const { profile } = useRecipient();
  const sentence = qrSentence(profile.handle);
  return (
    <section className="dpq-hd" aria-labelledby="dpq-hi">
      <div className="dp-rl">
        <Chip>Print it · Stick it · Show it</Chip>
      </div>
      <h1 id="dpq-hi" className="dp-hi dp-rl" tabIndex={-1}>
        Your QR code.
      </h1>
      <div className="dpq-word dp-rl" aria-hidden="true">
        Scan me.
      </div>
      <p className="dp-say dp-rl" data-testid="qr-sentence">
        {sentence.lead}
        <em>{sentence.em}</em>
        {sentence.tail}
      </p>
    </section>
  );
}
