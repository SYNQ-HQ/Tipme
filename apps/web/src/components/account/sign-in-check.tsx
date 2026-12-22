'use client';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  createSignInCheck,
  loadTurnstile,
  mayReload,
  TURNSTILE_ORIGIN,
  type CheckOutcome,
} from '@/lib/sign-in-check/turnstile';

// Styled here, not in a stylesheet: globals.css is the home page's too, and a sheet of its own would be
// preloaded, unused, by every page that links to /sign-in.
// Closed, the dialog is still drawn, as an empty point out of the flow: Cloudflare's unseen widget runs
// in it, and moving or hiding its frame would start it again. Open, it is a small card in the browser's
// top layer, so it is centred on the screen whatever surrounds it, and nothing underneath moves.
// Cloudflare's box is 300px wide, which still fits a 320px phone.
const PLACE: CSSProperties = {
  display: 'block',
  position: 'fixed',
  inset: '50% auto auto 50%',
  margin: 0,
  padding: 0,
  overflow: 'visible',
  background: 'none',
  border: 0,
  transform: 'translate(-50%, -50%)',
};
const CARD: CSSProperties = {
  ...PLACE,
  display: 'grid',
  justifyItems: 'center',
  gap: 'var(--space-3)',
  padding: 'var(--space-4) var(--space-2)',
  color: 'var(--text-primary)',
  background: 'var(--surface-base)',
  border: '1px solid var(--border-field)',
  borderRadius: 'var(--radius-field)',
  boxShadow: '0 0 0 100vmax rgb(0 0 0 / 45%)',
};
/** Over the bottom of the screen, so saying it moves nothing. */
const WAITING: CSSProperties = {
  position: 'fixed',
  inset: 'auto 0 var(--space-4)',
  zIndex: 200,
  width: 'fit-content',
  maxWidth: 'min(360px, calc(100vw - 2 * var(--space-4)))',
  margin: '0 auto',
  padding: 'var(--space-3) var(--space-4)',
  color: 'var(--text-primary)',
  background: 'var(--surface-base)',
  border: '1px solid var(--border-field)',
  borderRadius: 'var(--radius-field)',
  textAlign: 'center',
};
const TITLE: CSSProperties = {
  maxWidth: 300,
  margin: 0,
  fontWeight: 600,
  textAlign: 'center',
};
const CANCEL: CSSProperties = {
  minWidth: 44,
  minHeight: 44,
  paddingInline: 'var(--space-4)',
  color: 'inherit',
  font: 'inherit',
  fontWeight: 600,
  textDecoration: 'underline',
  background: 'none',
  border: 0,
  cursor: 'pointer',
};

interface Check {
  getToken: () => Promise<CheckOutcome>;
  /** Drops a check in progress: its answer is `cancelled`. */
  cancel: () => void;
}

const SignInCheckContext = createContext<Check | null>(null);

/** How the email-code form gets a token; null while the bot check is off, and nothing is asked. */
export const useSignInCheck = (): Check | null =>
  useContext(SignInCheckContext);

const noSubscription = () => () => {};

/**
 * The bot check on sign-in codes, around a page that asks for one (SignInCheckScope draws it only
 * while the switch is on). Most people never see it. When Cloudflare wants a step from the person, its
 * box appears in a small modal card: the page behind is inert and focus stays in the card.
 */
export function SignInCheckProvider({
  siteKey,
  children,
}: {
  siteKey: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const card = useRef<HTMLDialogElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const check = useRef<ReturnType<typeof createSignInCheck> | null>(null);
  const showing = useRef(false);
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );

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
      onInteractive: (on) => {
        showing.current = on;
        // Closed before the answer is given, so the page can take focus as soon as it has it.
        if (!on) card.current?.close();
        setOpen(on);
      },
      onWaiting: setWaiting,
    });
    check.current = current;
    return () => current.cancel();
  }, [siteKey]);

  useEffect(() => {
    const dialog = card.current;
    if (!open || !dialog || !showing.current) return;
    dialog.showModal();
    dialog.focus();
  }, [open]);

  const value = useMemo<Check>(
    () => ({
      getToken: () =>
        check.current?.getToken() ?? Promise.resolve({ why: 'blocked' }),
      cancel: () => check.current?.cancel(),
    }),
    [],
  );

  return (
    <SignInCheckContext value={value}>
      {children}
      <dialog
        ref={card}
        data-signin-check
        style={open ? CARD : PLACE}
        {...(open
          ? { 'aria-modal': true, 'aria-labelledby': titleId, tabIndex: -1 }
          : { 'aria-hidden': true })}
        onCancel={(event) => {
          // Escape: closing is ours, so React's state and the dialog can't disagree.
          event.preventDefault();
          value.cancel();
        }}
        onClose={() => {
          // A browser may close it over our heads (a second Escape).
          if (showing.current) value.cancel();
        }}
      >
        {open && (
          <p id={titleId} style={TITLE}>
            One quick check before we send your code.
          </p>
        )}
        <div ref={host} />
        {open && (
          <button type="button" style={CANCEL} onClick={value.cancel}>
            Cancel
          </button>
        )}
      </dialog>
      {hydrated &&
        createPortal(
          <div role="status" data-signin-check-waiting>
            {waiting && (
              <p style={WAITING}>
                Still running a quick security check. On a slow connection it
                can take up to 45 seconds.
              </p>
            )}
          </div>,
          document.body,
        )}
    </SignInCheckContext>
  );
}
