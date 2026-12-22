'use client';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createSignInCheck,
  loadTurnstile,
  mayReload,
  TURNSTILE_ORIGIN,
  type CheckOutcome,
} from '@/lib/sign-in-check/turnstile';

type GetToken = () => Promise<CheckOutcome>;

const SignInCheckContext = createContext<GetToken | null>(null);

/** How the email-code form gets a token; null while the bot check is off, and nothing is asked. */
export const useSignInCheck = (): GetToken | null =>
  useContext(SignInCheckContext);

/**
 * The bot check on sign-in codes, around a page that asks for one (SignInCheckScope draws it only
 * while the switch is on). Most people never see it. When Cloudflare wants a step from the person, its
 * box appears in a small card over the page, so nothing moves, and focus goes to the card.
 */
export function SignInCheckProvider({
  siteKey,
  children,
}: {
  siteKey: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const card = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const check = useRef<ReturnType<typeof createSignInCheck> | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Next.js keeps the first page's policy when a link opens this one, and that policy blocks
    // Cloudflare. Loading the page itself brings its own; nothing has been typed yet.
    const blocked = (event: SecurityPolicyViolationEvent) => {
      if (
        event.blockedURI.startsWith(TURNSTILE_ORIGIN) &&
        mayReload(sessionStorage, Date.now())
      )
        location.reload();
    };
    document.addEventListener('securitypolicyviolation', blocked);
    // Ready before the button is pressed.
    void loadTurnstile();
    return () =>
      document.removeEventListener('securitypolicyviolation', blocked);
  }, []);

  useEffect(() => {
    if (!host.current) return;
    const current = createSignInCheck({
      siteKey,
      host: host.current,
      load: loadTurnstile,
      onInteractive: setOpen,
    });
    check.current = current;
    return () => current.cancel();
  }, [siteKey]);

  useEffect(() => {
    if (open) card.current?.focus();
  }, [open]);

  const getToken = useMemo<GetToken>(
    () => () => check.current?.getToken() ?? Promise.resolve(null),
    [],
  );

  return (
    <SignInCheckContext value={getToken}>
      {children}
      <div
        ref={card}
        className="signin-check"
        data-open={open || undefined}
        {...(open
          ? { role: 'dialog', 'aria-labelledby': titleId, tabIndex: -1 }
          : {})}
        onKeyDown={(event) => {
          if (event.key === 'Escape') check.current?.cancel();
        }}
      >
        {open && (
          <p id={titleId} className="signin-check__title">
            One quick check before we send your code.
          </p>
        )}
        <div ref={host} />
        {open && (
          <button
            type="button"
            className="signin-check__cancel"
            onClick={() => check.current?.cancel()}
          >
            Cancel
          </button>
        )}
      </div>
    </SignInCheckContext>
  );
}
