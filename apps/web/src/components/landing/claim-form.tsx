'use client';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react';
import {
  claimSubmit,
  cleanHandle,
  DEFAULT_HANDLE,
  getHandle,
  setHandle,
  subscribeHandle,
} from '@/lib/landing/handle';
import { DASHBOARD_HREF } from '@/lib/landing/member';
import { Pill } from './pill';

const serverHandle = () => '';
const noSubscribe = () => () => {};
const isClient = () => true;
const isServer = () => false;
const HINT = 'Free to start. Type a name and watch the page become yours.';

/**
 * The hero's claim form. Without scripting it is a plain GET to /sign-up with the typed name. With
 * scripting: typing cleans the name like sign-up does and shares it with the rest of the page
 * (and remembers it); an empty submit shakes the field; under three characters shows the short
 * hint and stays here; otherwise it goes to /sign-up?handle=name. The remembered name is read
 * after mount, so the server and first client render match.
 *
 * Signed in (owner, 15 Dec 2026): the form and its lines are hidden and "Go to your dashboard"
 * shows in their place, in the same pill style; CSS picks before first paint (lib/landing/member.ts).
 */
export function ClaimForm() {
  // The name lives in the page's handle store (so the rest of the page shows it too); the server
  // and first client render see none, and a remembered name appears right after hydration.
  const value = useSyncExternalStore(subscribeHandle, getHandle, serverHandle);
  const [typed, setTyped] = useState(false);
  const [short, setShort] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const shakeTimer = useRef(0);
  // True once hydrated: until then a submit is the plain GET above (tests wait for it).
  const ready = useSyncExternalStore(noSubscribe, isClient, isServer);

  useEffect(() => {
    // Typed before the script arrived (a slow phone): keep it, unless a name is already remembered.
    const early = input.current?.value ?? '';
    if (early && !getHandle()) {
      setHandle(early);
      setTyped(true);
    }
    return () => window.clearTimeout(shakeTimer.current);
  }, []);

  const onChange = (raw: string) => {
    setHandle(raw);
    setTyped(true);
    if (cleanHandle(raw).length >= 3) setShort(false);
  };

  const shake = () => {
    const f = field.current;
    if (!f) return;
    f.classList.remove('shake');
    void f.offsetWidth;
    f.classList.add('shake');
    window.clearTimeout(shakeTimer.current);
    shakeTimer.current = window.setTimeout(
      () => f.classList.remove('shake'),
      500,
    );
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = claimSubmit(value);
    if (d.kind === 'go') {
      window.location.assign(d.href);
      return;
    }
    setShort(d.kind === 'short');
    shake();
    input.current?.focus();
  };

  const hint = value
    ? typed
      ? 'Scroll down. The page is already using your name.'
      : `Welcome back, @${value}. Pick up where you left off.`
    : HINT;

  return (
    <>
      <form
        className="claim for-guest"
        id="claim"
        action="/sign-up"
        method="get"
        noValidate
        data-ready={ready || undefined}
        onSubmit={onSubmit}
      >
        <div className="field" ref={field}>
          <label htmlFor="handle">usetipme.xyz/@</label>
          <input
            ref={input}
            id="handle"
            name="handle"
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={DEFAULT_HANDLE}
            maxLength={30}
            pattern="[A-Za-z0-9_]{3,30}"
            value={value}
            aria-invalid={short || undefined}
            aria-describedby={short ? 'claimHint claimShort' : 'claimHint'}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
        <Pill type="submit" variant="ink">
          Claim it
        </Pill>
      </form>
      <div className="small for-guest" id="claimHint">
        {hint}
      </div>
      <div className="small claimshort for-guest" id="claimShort" role="status">
        {short ? 'Use at least 3 letters, numbers or underscores.' : ''}
      </div>
      {/* .claim's row keeps the pill its own width, as Claim it has beside the field. */}
      <div className="claim for-member">
        {/* No prefetch: the dashboard's styles would be preloaded on Home and go unused. */}
        <Pill href={DASHBOARD_HREF} variant="ink" prefetch={false}>
          Go to your dashboard →
        </Pill>
      </div>
    </>
  );
}
