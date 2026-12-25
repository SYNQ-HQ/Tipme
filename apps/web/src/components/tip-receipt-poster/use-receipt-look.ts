'use client';
import { useEffect, useState } from 'react';
import { preload } from 'react-dom';
import type { ReceiptLook } from '@/lib/receipt-look';

/** How long the receipt waits for its look before showing Classic. */
const LOOK_WAIT_MS = 2500;

/**
 * The look of the receipt to `handle`'s page (the public board's R1, owner 16 Dec 2026), from
 * /api/receipt-look: 'pending' until it answers, then the creator's style, or null for Classic (no
 * design, any failure, or no answer in time). Asked once per page, so a receipt never changes look
 * while it is open. Presentation only: it never touches the tip's checks.
 */
export function useReceiptLook(
  handle: string | null,
  /** False for a tip made at a business: it wears the business look, so nothing is asked. */
  wanted = true,
  /** The redesigned payment page and receipt (lib/pub-look.ts), where null is lilac. */
  redesigned = false,
): ReceiptLook | null | 'pending' {
  const [look, setLook] = useState<{
    handle: string;
    look: ReceiptLook | null;
  } | null>(null);
  useEffect(() => {
    if (!handle || !wanted || look) return;
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), LOOK_WAIT_MS);
    const settle = (value: ReceiptLook | null) => {
      if (!active) return;
      if (value?.preload)
        preload(value.preload, {
          as: 'font',
          type: 'font/woff2',
          crossOrigin: 'anonymous',
        });
      setLook({ handle, look: value });
    };
    const path = `/api/receipt-look/${encodeURIComponent(handle)}`;
    fetch(redesigned ? `${path}?for=redesign` : path, {
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : { data: null }))
      .then((body: { data?: ReceiptLook | null }) => settle(body.data ?? null))
      .catch(() => settle(null))
      .finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [handle, wanted, redesigned, look]);
  if (!handle) return 'pending';
  if (!wanted) return null;
  return look ? look.look : 'pending';
}
