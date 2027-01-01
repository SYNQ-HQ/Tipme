'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import type { MySuggestions, SuggestionNotNowRequest } from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import {
  suggestionWords,
  type SuggestionPart,
} from '@/lib/redesign-suggestions';
import { apiFetch } from '@/lib/session-client';
import { Money } from './parts';
import { Price } from './pro-pay';
import { Toast, useToast } from './toast';

/** One read a visit: a suggestion never changes under someone's finger. */
export const useSuggestions = () =>
  usePanel<MySuggestions>('/v1/me/suggestions', { resync: false });

/** "Not now": put away for a month, everywhere. False when the server didn't hear it. */
export const notNow = async (kind: SuggestionNotNowRequest['kind']) =>
  (
    await apiFetch('/v1/me/suggestions/not-now', {
      method: 'POST',
      body: { kind },
    })
  ).ok;

const Words = ({ parts }: { parts: SuggestionPart[] }) =>
  parts.map((part, i) =>
    typeof part === 'string' ? (
      part
    ) : 'own' in part ? (
      <Money key={i} minor={part.own} />
    ) : (
      <Price key={i} minor={part.price} />
    ),
  );

/**
 * Home's one quiet suggestion (approved on the review board, 31 Dec 2026, batch 42), behind
 * pro_suggestions: the API answers none while it is off. Home decides whether there is room for it.
 */
export function SuggestionCard({
  suggestions,
}: {
  suggestions: MySuggestions | null;
}) {
  const { text, say } = useToast();
  const [away, setAway] = useState(false);
  const card = useRef<HTMLElement>(null);
  const suggestion = suggestions?.home ?? null;
  const words =
    suggestion && suggestionWords(suggestion, suggestions?.priceMinor ?? null);

  const putAway = async () => {
    if (!suggestion) return;
    // The button goes with the card: focus moves on to the card below it.
    const next = card.current?.parentElement?.querySelector<HTMLElement>(
      '.dr-sug ~ :is(section, .dr-grid) :is(a, button)',
    );
    setAway(true);
    next?.focus({ preventScroll: true });
    if (await notNow(suggestion.kind)) return say('Hidden for a month');
    setAway(false);
    say('That didn’t work. Try again.');
  };

  return (
    <>
      {words && !away && (
        <section
          className="dr-card dr-sug"
          aria-labelledby="dr-sug"
          data-testid="suggestion"
          ref={card}
        >
          <div className="dr-sug__said">
            {suggestion?.kind === 'style' && (
              <i
                className="dr-stu__mini dr-sug__style"
                data-style={suggestion.style}
                aria-hidden="true"
              >
                <u />
                <s />
                <b />
              </i>
            )}
            <div>
              <h2 id="dr-sug">
                <Words parts={words.title} />
              </h2>
              <p className="dr-small">
                <Words parts={words.body} />
              </p>
            </div>
          </div>
          <div className="dr-acts">
            <Link
              className="dr-btn dr-btn--white dr-btn--small"
              href={words.href}
            >
              {words.action}
            </Link>
            <button
              type="button"
              className="dr-btn dr-btn--small"
              onClick={() => void putAway()}
            >
              Not now
            </button>
          </div>
        </section>
      )}
      <Toast text={text} />
    </>
  );
}
