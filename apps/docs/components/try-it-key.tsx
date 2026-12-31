'use client';
import { useOperation } from 'fumadocs-openapi/operation';
import { useId, useSyncExternalStore } from 'react';
import { tryItKeyNote } from '@/lib/try-it.mjs';

// The key lives here, in this page's memory, and nowhere else: the library would keep it in the
// browser's storage, so it only ever sees the placeholder below. Closing or reloading the page
// forgets it.
let key = '';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const tryItKey = () => key;

/** What the code samples show in place of a key. */
export const KEY_PLACEHOLDER = 'Bearer <token>';

export function TryItKey() {
  const { method } = useOperation();
  const id = useId();
  const value = useSyncExternalStore(subscribe, tryItKey, () => '');
  return (
    <div className="tm-try-key">
      <label htmlFor={id}>Your key</label>
      <input
        id={id}
        type="password"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="tm_test_sk_…"
        value={value}
        aria-describedby={`${id}-note`}
        onChange={(event) => {
          key = event.target.value;
          for (const listener of listeners) listener();
        }}
      />
      <p id={`${id}-note`} aria-live="polite">
        {tryItKeyNote(value, method)} We don’t save it.
      </p>
    </div>
  );
}
