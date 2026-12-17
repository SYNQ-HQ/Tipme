'use client';
import { useEffect, useState } from 'react';
import type { MyPro } from '@tipme/contracts';
import {
  readMyPro,
  readPrice,
  startPurchase,
  type PriceState,
} from '@/lib/pro-buy';
import { readSignedInHint } from '@/lib/signed-in-hint';

/** Signed out, Get Pro signs in first and comes back here. */
export const PRO_SIGN_IN = '/sign-in?next=%2Fpro';

export type ProViewer =
  | { kind: 'unknown' }
  | { kind: 'signed-out' }
  | { kind: 'signed-in'; pro: MyPro };

/**
 * The /pro page's offer: the price read from the server every time, who is looking, and buying.
 * Shared by today's price block (ProOffer) and the poster /pro (ProPoster), so both ask the same
 * things in the same order and start the same purchase. Nothing here is drawn.
 */
export function useProOffer() {
  const [price, setPrice] = useState<PriceState>({ kind: 'loading' });
  const [viewer, setViewer] = useState<ProViewer>({ kind: 'unknown' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const load = async () => {
    const read = await readPrice();
    setPrice(read);
    // Only the API knows who is signed in (the hint can lag a fresh sign-in). Ask it when it
    // matters: buying is open, or this browser says someone is signed in.
    const buying = read.kind === 'price' && read.price.billingOn;
    if (!buying && !readSignedInHint()) {
      setViewer({ kind: 'signed-out' });
      return;
    }
    const mine = await readMyPro();
    setViewer(
      mine.ok ? { kind: 'signed-in', pro: mine.data } : { kind: 'signed-out' },
    );
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing is set before the await
    void load();
  }, []);

  const amount = price.kind === 'price' ? price.price.amountMinor : null;
  const mine = viewer.kind === 'signed-in' ? viewer.pro : null;
  const onPro = mine?.plan === 'pro';
  const billingOn =
    price.kind === 'price' &&
    price.price.billingOn &&
    (mine ? mine.billingOn : true);
  const settled = price.kind !== 'loading' && viewer.kind !== 'unknown';

  const buy = async () => {
    if (!amount) return;
    setBusy(true);
    setProblem('');
    const result = await startPurchase(amount);
    if (result.ok) return;
    setBusy(false);
    setProblem(result.message);
    if (result.priceChanged) void load();
  };

  return {
    price,
    viewer,
    busy,
    problem,
    load,
    buy,
    amount,
    mine,
    onPro,
    billingOn,
    settled,
  };
}
