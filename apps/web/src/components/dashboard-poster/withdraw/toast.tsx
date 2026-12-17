'use client';
import { useEffect, useRef } from 'react';

/** A short line at the bottom (COMPONENTS §15 toast): read out, gone after 2.4 s. */
export function PosterToast({
  text,
  onDone,
}: {
  text: string;
  onDone: () => void;
}) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    const timer = window.setTimeout(() => done.current(), 2400);
    return () => window.clearTimeout(timer);
  }, [text]);
  return (
    <div className="dpw-toast" role="status">
      {text}
    </div>
  );
}
