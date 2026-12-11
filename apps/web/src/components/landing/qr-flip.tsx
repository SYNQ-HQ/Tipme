'use client';
import { useState, type CSSProperties } from 'react';
import { HandleText } from './handle-text';
import { StyledQr } from './styled-qr';

/**
 * "Your QR, your link": a card that flips between a placeholder QR code and the visitor's link
 * (their typed name once they type one). Never a scannable code.
 */
export function QrFlip() {
  const [flipped, setFlipped] = useState(false);
  return (
    <div className="tile k rl" style={{ '--d': '.05s' } as CSSProperties}>
      <div className="lbl">Your QR, your link</div>
      <button
        className="flip"
        type="button"
        id="flip"
        aria-pressed={flipped}
        aria-label="Flip between your QR code and your link"
        onClick={() => setFlipped((f) => !f)}
      >
        <span className="card3">
          <span className="face f" id="qrFace">
            <StyledQr
              style="round-heart"
              seed={11}
              label="Placeholder QR code"
            />
          </span>
          <span className="face b">
            <small>usetipme.xyz</small>
            <span id="flipHandle">
              <HandleText kind="h" />
            </span>
          </span>
        </span>
      </button>
      <div className="mut">Tap to flip. Placeholder QR.</div>
    </div>
  );
}
