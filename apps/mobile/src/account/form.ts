import type { FormEvent, Ref } from 'react';
import type { InputHandle } from '~/ui/field';

/** The shared hooks take a web form's submit event only to stop the page from loading again. */
export const PRESSED = { preventDefault: () => undefined } as FormEvent;

/** A shared hook's ref to a web field, on the app's own: all it does with it is `focus()`. */
export const fieldRef = (ref: { current: HTMLInputElement | null }) =>
  ref as unknown as Ref<InputHandle>;

/** Six digits, however they were typed or pasted ("123 456"). */
export const sixDigits = (typed: string) =>
  typed.replace(/\D/g, '').slice(0, 6);
