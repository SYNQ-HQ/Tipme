'use client';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { TipPaymentView } from '@tipme/contracts';
import { AvatarImage } from '@/components/avatar';
import { CardFeeLine, PaidTotal, TipAmount } from '@/components/charged';
import { Money } from '@/components/money';
import {
  Icon,
  TICK,
  WARN,
} from '@/components/tip-receipt-poster/tip-receipt-parts';
import { hasAvatar } from '@/lib/avatar-source';
import { formatNaira } from '@/lib/demo-amount';
import { formatDollars } from '@/lib/dollars';
import type { TransferDetails } from '@/lib/pay/pay-flow';
import { currentToken, withToken } from '@/lib/receipt-token';
import { safeReturnHref } from '@/lib/return-back';

// The drawn pieces of TipMe's own payment page (boards PY1–PY4). Words and layout are the board's.

/** The board's icons (P.ext, P.lock, P.bank, P.copy, py.js CARD). Decoration. */
export const EXT =
  'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5';
export const LOCK = 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3';
export const BANK = 'M3 10l9-6 9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18';
export const COPY = 'M9 9h11v11H9zM5 15H4V4h11v1';
export const CARD =
  'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18M7 15h3';

const initialOf = (name: string) =>
  Array.from(name.trim())[0]?.toUpperCase() ?? '';

/** The way back: the developer's site the tip was started on, else the page being tipped. */
export function backOf(view: TipPaymentView): {
  href: string;
  site: string | null;
  label: string;
} {
  const site = safeReturnHref(view.returnUrl);
  return site && view.returnHost
    ? { href: site, site: view.returnHost, label: `Back to ${view.returnHost}` }
    : {
        href: `/@${view.recipient.handle}`,
        site: null,
        label: `Back to ${view.recipient.displayName}’s page`,
      };
}

export function BackLink({ view }: { view: TipPaymentView }) {
  const back = backOf(view);
  // A plain link: leaving this page is always a full load.
  return (
    <a className="tpr-glink" href={back.href} rel="noreferrer">
      {back.label}
    </a>
  );
}

/** The tip's receipt with its token, to open on another phone. */
export function receiptLinkOf(tipId: string): string {
  const link = `${location.origin}/tip/${tipId}`;
  const token = currentToken(tipId);
  return token ? `${link}#t=${token}` : link;
}

export function ReceiptLink({
  tipId,
  className,
  children,
}: {
  tipId: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={`/tip/${tipId}`}
      onClick={(event) => {
        // Where this browser keeps nothing, the link carries the receipt's token in its fragment.
        const token = currentToken(tipId);
        if (token)
          event.currentTarget.href = withToken(`/tip/${tipId}`, tipId, token);
      }}
    >
      {children}
    </a>
  );
}

const Bone = ({ style }: { style: CSSProperties }) => (
  <span className="pay-sk" style={style} />
);

/** The page loading (PY1.10): a light tint with a faint glow, said once. */
export function PayLoading() {
  return (
    <div className="tpr-ck pay">
      <div
        className="tpr-r"
        data-tpr="loading"
        data-pay="loading"
        role="status"
        aria-label="Loading your payment"
      >
        <div>
          <div className="tpr-to">
            <Bone
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                flex: '0 0 56px',
              }}
            />
            <Bone style={{ height: 44, width: '55%' }} />
          </div>
        </div>
        <div>
          <section className="tpr-pay">
            <Bone style={{ height: 52, width: '62%' }} />
            <Bone style={{ height: 73 }} />
            <Bone style={{ height: 54, borderRadius: 16 }} />
            <Bone style={{ height: 73 }} />
            <Bone style={{ height: 73 }} />
            <Bone style={{ height: 58, borderRadius: 999 }} />
          </section>
        </div>
      </div>
    </div>
  );
}

/** Who the tip is for, beside the card (.pbto). */
export function Who({ view, back }: { view: TipPaymentView; back: boolean }) {
  const { displayName, handle, avatarPath } = view.recipient;
  return (
    <div>
      {view.returnHost && (
        <p className="tpr-from">
          <Icon d={EXT} />
          <span>
            Started on <b>{view.returnHost}</b>
          </span>
        </p>
      )}
      <div className="tpr-to">
        <span className="tpr-face" aria-hidden="true">
          {hasAvatar(avatarPath) ? (
            <AvatarImage
              className="tpr-ini"
              src={avatarPath}
              name={displayName}
              width={112}
              height={112}
              sizes="112px"
            />
          ) : (
            <span className="tpr-ini">{initialOf(displayName)}</span>
          )}
        </span>
        <div className="tpr-to__n">
          <h1>
            <span className="tpr-k">You’re tipping</span> {displayName}
          </h1>
          <span className="tpr-handle">@{handle}</span>
        </div>
      </div>
      {view.supporterLabel && (
        <p className="tpr-by pay-wide">
          Tip from <b>{view.supporterLabel}</b>
        </p>
      )}
      {back && (
        <span className="pay-wide">
          <BackLink view={view} />
        </span>
      )}
    </div>
  );
}

/** The tip card: what is charged as the giant thing, and an app's fee under it when there is one. */
export function PayCard({
  view,
  children,
}: {
  view: TipPaymentView;
  children: ReactNode;
}) {
  const fee = view.appFee;
  // The giant amount shrinks for a long one instead of leaving the card.
  const figures = (
    view.charge
      ? formatDollars(view.charge.totalMinor)
      : formatNaira(view.totalMinor)
  ).length;
  return (
    <section className="tpr-pay" aria-labelledby="pay-title">
      <h2 id="pay-title" className="tpr-sr" tabIndex={-1} data-pay-heading>
        Pay your tip
      </h2>
      <p
        className="tpr-pay__big"
        style={{ '--figures': figures } as CSSProperties}
      >
        <PaidTotal tip={view} />
      </p>
      {view.charge && <CardFeeLine charge={view.charge} className="pay-p" />}
      {fee && (
        <dl>
          <div>
            <dt>Tip</dt>
            <dd>
              <Money minor={view.amountMinor} />
            </dd>
          </div>
          <div className="tpr-pay__fee">
            <dt>
              {fee.appName}’s fee <small>added by the app, not TipMe</small>
            </dt>
            <dd>
              <Money minor={fee.feeMinor} />
            </dd>
          </div>
          <div className="tpr-pay__tot">
            <dt>Total</dt>
            <dd>
              <Money minor={view.totalMinor} />
            </dd>
          </div>
        </dl>
      )}
      {children}
    </section>
  );
}

/** A screen with no tip card (PY4, and Confirming): the heading, the sentence, the way on. */
export function Quiet({
  view,
  title,
  children,
  pulse = false,
  actions,
}: {
  view: TipPaymentView | null;
  title: string;
  children: ReactNode;
  pulse?: boolean;
  actions?: ReactNode;
}) {
  return (
    <div className="tpr-r tpr-r--one">
      <div>
        <section className="tpr-wait tpr-q">
          <div className="tpr-q__say">
            {pulse && <span className="tpr-pulse" aria-hidden="true" />}
            <h1 tabIndex={-1} data-pay-heading>
              {title}
            </h1>
            {/* Read out when it changes while the heading stays (Confirming, for longer). */}
            <p aria-live="polite">{children}</p>
            {view && (
              <p className="tpr-sum">
                <span className="tpr-ini" aria-hidden="true">
                  {initialOf(view.recipient.displayName)}
                </span>
                <span>
                  <TipAmount tip={view} /> tip to {view.recipient.displayName}
                </span>
              </p>
            )}
          </div>
          {actions && <div className="tpr-acts">{actions}</div>}
        </section>
      </div>
    </div>
  );
}

export function Note({
  tone,
  title,
  children,
}: {
  tone: 'bad' | 'warn';
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={`tpr-msg${tone === 'warn' ? ' tpr-msg--warn' : ''}`}>
      <Icon d={WARN} />
      <span>
        <b>{title}</b>
        {children}
      </span>
    </div>
  );
}

export function FieldError({
  id,
  children,
}: {
  id?: string;
  children: string;
}) {
  return (
    <p className="pay-err" id={id}>
      <Icon d={WARN} />
      <span>{children}</span>
    </p>
  );
}

export function Trust() {
  return (
    <p className="tpr-trust">
      <Icon d={LOCK} />
      <span>
        The account details come from our payment partner. Your tip is confirmed
        once they receive the money.
      </span>
    </p>
  );
}

const Dots = () => (
  <span className="tpr-dots" aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
);

/**
 * The card's main button. Working, it keeps its place and the keyboard's focus (aria-disabled, not
 * disabled); when it can't work yet it is disabled, never hidden.
 */
export function MainButton({
  children,
  busy,
  disabled = false,
  onPress,
}: {
  children: ReactNode;
  /** The words while it works. */
  busy?: string | false;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <button
      type="button"
      className="tpr-pill tpr-paybtn"
      disabled={disabled}
      aria-busy={busy ? 'true' : undefined}
      aria-disabled={busy ? 'true' : undefined}
      onClick={() => {
        if (!busy) onPress?.();
      }}
    >
      {busy ? (
        <>
          <Dots />
          {busy}
        </>
      ) : (
        children
      )}
    </button>
  );
}

export function GhostButton({
  children,
  busy = false,
  onPress,
}: {
  children: ReactNode;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      className="tpr-pill pay-ghost"
      aria-disabled={busy ? 'true' : undefined}
      onClick={() => {
        if (!busy) onPress();
      }}
    >
      {children}
    </button>
  );
}

/** Copies, and says so for a few seconds. */
export function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    copied,
    (text) => {
      window.clearTimeout(timer.current);
      navigator.clipboard.writeText(text).then(
        () => {
          setCopied(true);
          timer.current = window.setTimeout(() => setCopied(false), 4000);
        },
        // Refused: the number is still on screen to select, and the button doesn't claim it.
        () => setCopied(false),
      );
    },
  ];
}

export function CopyLinkButton({ link }: { link: () => string }) {
  const [copied, copy] = useCopied();
  return (
    <MainButton onPress={() => copy(link())}>
      <span aria-live="polite">
        {copied ? 'Copied' : 'Copy your receipt link'}
      </span>
    </MainButton>
  );
}

/** 0000 000 000, as bank apps group it. */
export const grouped = (account: string) =>
  /^\d{10}$/.test(account)
    ? `${account.slice(0, 4)} ${account.slice(4, 7)} ${account.slice(7)}`
    : account;

/** Where to send the money (.pyacc). */
export function AccountDetails({ details }: { details: TransferDetails }) {
  const [copied, copy] = useCopied();
  return (
    <dl className="pay-acc">
      {/* Only names and values may sit in a list's row, so the button is in a value of its own. */}
      <div className="pay-acc__num">
        <dt>Account number</dt>
        <dd>{grouped(details.accountNumber)}</dd>
        <dd className="pay-acc__copy">
          <button
            type="button"
            className={`pay-copy${copied ? ' pay-copy--ok' : ''}`}
            onClick={() => copy(details.accountNumber)}
          >
            <Icon d={copied ? TICK : COPY} />
            <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
            <span className="tpr-sr"> account number</span>
          </button>
        </dd>
      </div>
      <div>
        <dt>Bank</dt>
        <dd>{details.bank}</dd>
      </div>
      <div>
        <dt>Account name</dt>
        <dd>{details.accountName}</dd>
      </div>
    </dl>
  );
}

const LOW_MS = 2 * 60_000;

/** The time left, once a second. */
export function useTimeLeft(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  return until === null ? 0 : Math.max(0, until - now);
}

export const isLow = (left: number) => left < LOW_MS;

/** The clock's figures. Screen readers hear it at 5 minutes and at 1 minute, never every second. */
export function clockOf(left: number): { time: string; said: string } {
  const seconds = Math.ceil(left / 1000);
  return {
    time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
    said:
      seconds <= 60
        ? 'Less than 1 minute left to send it.'
        : seconds <= 300
          ? 'Less than 5 minutes left to send it.'
          : '',
  };
}

export function TimeLeft({ left }: { left: number }) {
  const { time, said } = clockOf(left);
  const low = isLow(left);
  return (
    <>
      <p className={`pay-left${low ? ' pay-left--low' : ''}`}>
        <span>{low ? 'Almost out of time' : 'Time left to send it'}</span>
        <b role="timer">{time}</b>
      </p>
      <span className="tpr-sr" aria-live="polite">
        {said}
      </span>
    </>
  );
}
