import { useEffect, useState } from 'react';
import type { HomeSuggestion, MySuggestions } from '@tipme/contracts';
import { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { usePanel, type Panel } from '@/components/dashboard/use-panel';
import {
  suggestionWords,
  type SuggestionPart,
} from '@/lib/redesign-suggestions';
import { apiFetch } from '@/lib/session-client';
import { sells, useStorePrice } from '~/pro/buying';
import type { StorePrice } from '~/pro/shop';
import { savedAtStore } from '~/pro/store-worth';
import type { IconName } from '~/ui/icon';
import { Money } from '~/ui/money';
import { say } from '~/ui/toast';
import { AskCard } from './ask-card';

const ICON: Record<HomeSuggestion['kind'], IconName> = {
  first_code: 'qr',
  more_codes: 'qr',
  style: 'star',
  saving: 'news',
};
/** Where a phone goes straight to it, or has less room to say so. */
const OWN: Partial<
  Record<HomeSuggestion['kind'], { href?: string; action?: string }>
> = {
  first_code: { href: '/dashboard/campaigns/new' },
  style: { action: 'See it' },
};

export interface Suggested {
  read: Panel<MySuggestions>;
  /** This phone's store doesn't sell Pro to them: ask again, for what is free. */
  freeOnly: () => void;
}
export function useSuggested(): Suggested {
  const [pro, setPro] = useState<'phone' | 'no'>('phone');
  const read = usePanel<MySuggestions>(`/v1/me/suggestions?pro=${pro}`, {
    resync: false,
  });
  return { read, freeOnly: () => setPro('no') };
}

/**
 * Home's one quiet suggestion (the board, batch 42): our server picks it, and none while pro_suggestions is off.
 * What Pro costs is what this phone's own store asks (ADR-0019).
 */
export function Suggestion({ suggested }: { suggested: Suggested }) {
  const { data } = suggested.read;
  const [away, setAway] = useState<HomeSuggestion['kind'] | null>(null);
  const suggestion = data?.home;
  if (!suggestion || away === suggestion.kind) return null;
  const notNow = async () => {
    const { kind } = suggestion;
    setAway(kind);
    const { ok } = await apiFetch('/v1/me/suggestions/not-now', {
      method: 'POST',
      body: { kind },
    });
    say(ok ? 'Hidden for a month' : 'That didn’t work. Try again.');
    if (!ok) setAway(null);
  };
  return suggestion.kind === 'first_code' ? (
    <Card suggestion={suggestion} price={null} onNotNow={notNow} />
  ) : (
    <ForPro
      suggestion={suggestion}
      priceMinor={data.priceMinor}
      onNotNow={notNow}
      onUnsold={suggested.freeOnly}
    />
  );
}

/** Pro, only while this phone's store sells it to them, and at its price. */
function ForPro({
  suggestion,
  priceMinor,
  onNotNow,
  onUnsold,
}: {
  suggestion: HomeSuggestion;
  priceMinor: string | null;
  onNotNow: () => Promise<void>;
  onUnsold: () => void;
}) {
  const plan = useProPlan();
  const sold = sells(plan) !== null;
  const unsold = plan.pro !== null && !sold;
  const { price } = useStorePrice(sold);
  useEffect(() => {
    if (unsold) onUnsold();
    // Asked once: what it calls is made anew each time Home is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unsold]);
  if (!price) return null;
  if (suggestion.kind !== 'saving')
    return <Card suggestion={suggestion} price={price} onNotNow={onNotNow} />;
  const savedMinor = savedAtStore(
    suggestion.savedMinor,
    priceMinor,
    price.nairaMinor,
  );
  return (
    savedMinor && (
      <Card
        suggestion={{ ...suggestion, savedMinor }}
        price={price}
        onNotNow={onNotNow}
      />
    )
  );
}

function Card({
  suggestion,
  price,
  onNotNow,
}: {
  suggestion: HomeSuggestion;
  price: StorePrice | null;
  onNotNow: () => Promise<void>;
}) {
  // Its price is written by the store: here only that there is one.
  const words = suggestionWords(suggestion, price ? '0' : null);
  if (!words) return null;
  const own = OWN[suggestion.kind];
  const said = (parts: SuggestionPart[]) =>
    parts.map((part, i) =>
      typeof part === 'string' ? (
        part
      ) : 'own' in part ? (
        <Money key={i} minor={part.own} />
      ) : (
        price?.shown
      ),
    );
  return (
    <AskCard
      testID="home-suggestion"
      icon={ICON[suggestion.kind]}
      title={said(words.title)}
      body={said(words.body)}
      yes={{
        label: own?.action ?? words.action,
        href: own?.href ?? words.href,
      }}
      onNotNow={() => void onNotNow()}
    />
  );
}
