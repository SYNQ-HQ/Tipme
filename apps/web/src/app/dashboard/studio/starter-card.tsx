'use client';
import { useCallback, useId, useRef, type MouseEvent } from 'react';
import { Button } from '@tipme/ui';
import { STARTER_DISMISS, starterLine } from './starter-layout';

/** A second click this soon after the offer goes is the same double press, not a new one. */
const DOUBLE_PRESS_MS = 600;

/**
 * The offer leaves when it is used, and what was below it moves up under the pointer: the second
 * click of a double press would land there (an accent swatch, a block). `arm` on a press; the
 * tab's `onClickCapture` then swallows that press's later clicks (`detail` > 1) for a moment.
 */
export function useDoublePressGuard() {
  const armedAt = useRef(-Infinity);
  const arm = useCallback(() => {
    armedAt.current = performance.now();
  }, []);
  const onClickCapture = useCallback((event: MouseEvent) => {
    if (
      event.detail > 1 &&
      performance.now() - armedAt.current < DOUBLE_PRESS_MS
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, []);
  return { arm, onClickCapture };
}

/**
 * The "Start with this layout" offer (addendum §7.6): under the style cards in the Style tab, and
 * in the Blocks tab's empty state. The button's words are the card's own (ruling P5): "Start with
 * this layout", or "Add the Musician blocks" with a template on its style (templates design §9.2,
 * `starterOffer`); the line, which says how many blocks it adds and that nothing moves, describes
 * it. The editor decides when it shows (`starterOffered`, and not dismissed this session).
 */
export function StarterCard({
  title,
  count,
  onStart,
  onDismiss,
}: {
  title: string;
  count: number;
  onStart(): void;
  onDismiss(): void;
}) {
  const id = useId();
  return (
    <div className="pst-starter">
      <p id={`${id}-line`} className="pst-starter__line">
        {starterLine(count)}
      </p>
      <div className="pst-starter__actions">
        <Button
          variant="primary"
          aria-describedby={`${id}-line`}
          onClick={onStart}
        >
          {title}
        </Button>
        <Button variant="quiet" onClick={onDismiss}>
          {STARTER_DISMISS}
        </Button>
      </div>
    </div>
  );
}
