'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

// A short line at the bottom of the screen, gone after a few seconds ("Link copied"). The line is
// always in the page, so a screen reader hears each one.

const SHOWN_MS = 3200;

export function useToast() {
  const [text, setText] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const say = useCallback((words: string) => {
    window.clearTimeout(timer.current);
    setText(words);
    timer.current = window.setTimeout(() => setText(''), SHOWN_MS);
  }, []);
  return { text, say };
}

export const Toast = ({ text }: { text: string }) => (
  <p className="dr-toast" role="status">
    {text}
  </p>
);

/** Copies a link and says so. True when it was copied. */
export async function copyLink(
  url: string,
  say: (words: string) => void,
): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(url);
    say('Link copied');
    return true;
  } catch {
    say('We couldn’t copy it. Please try again.');
    return false;
  }
}
