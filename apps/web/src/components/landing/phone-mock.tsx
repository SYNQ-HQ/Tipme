'use client';
import { useEffect, useRef, useState } from 'react';
import { NAIRA_CHIPS, PHONE_CHIPS } from '@/lib/landing/copy';
import { fmtWithSymbol } from '@/lib/landing/money';
import { HandleText } from './handle-text';

type Phase = 'idle' | 'wait' | 'done';

/**
 * The example tip page in a phone. While nobody touches it, it follows the live feed (its amount
 * and preset chips change with each tip that arrives). The first touch freezes it on the amount
 * it shows. Pick a preset or type a custom amount (the smallest tip is ₦2,000 in naira, 1 in the
 * others), add a message, and "send": a short pretend wait, then "Sent". Demo only, no money moves.
 */
export function PhoneMock({ feed = '₦5,000' }: { feed?: string }) {
  const [frozen, setFrozen] = useState<string | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [cusOpen, setCusOpen] = useState(false);
  const [cus, setCus] = useState('');
  const [msgOpen, setMsgOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const cusIn = useRef<HTMLInputElement>(null);
  const msgIn = useRef<HTMLInputElement>(null);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const t = timers.current;
    return () => t.forEach((id) => window.clearTimeout(id));
  }, []);
  useEffect(() => {
    if (cusOpen) cusIn.current?.focus();
  }, [cusOpen]);
  useEffect(() => {
    if (msgOpen) msgIn.current?.focus();
  }, [msgOpen]);

  const shown = frozen ?? feed;
  const sym = shown.charAt(0) in PHONE_CHIPS ? shown.charAt(0) : '₦';
  const set = PHONE_CHIPS[sym] ?? NAIRA_CHIPS;
  const hit = set.indexOf(shown);
  const on = sel ?? (hit < 0 ? 3 : hit);
  const min = sym === '₦' ? 2000 : 1;
  const typed = Number(cus.replace(/\D/g, '')) || 0;
  const tooSmall = cusOpen && typed < min;
  const amount = cusOpen
    ? fmtWithSymbol(tooSmall ? min : typed, sym)
    : sel !== null && sel < 3
      ? set[sel]
      : shown;
  const touch = () => setFrozen((f) => f ?? feed);
  const busy = phase !== 'idle';

  const pickChip = (i: number) => {
    if (busy) return;
    touch();
    setSel(i);
    setCusOpen(false);
    setCus('');
  };
  const openCustom = () => {
    if (busy) return;
    touch();
    setSel(3);
    setCusOpen(true);
  };
  const send = () => {
    if (busy || tooSmall) return;
    touch();
    setPhase('wait');
    timers.current.push(
      window.setTimeout(() => setPhase('done'), 1100),
      window.setTimeout(() => setPhase('idle'), 1100 + 2600),
    );
  };

  return (
    <div className="phone rs" role="group" aria-label="Example tip page">
      <div className="scr">
        <div className="isl"></div>
        <div className="cov">
          <span className="me" aria-hidden="true">
            me
          </span>
          <div className="sbar" aria-hidden="true">
            <span>9:41</span>
            <span className="sic">
              <svg
                width="17"
                height="11"
                viewBox="0 0 17 11"
                fill="currentColor"
                aria-hidden="true"
              >
                <rect x="0" y="7" width="3" height="4" rx="1" />
                <rect x="4.5" y="5" width="3" height="6" rx="1" />
                <rect x="9" y="2.5" width="3" height="8.5" rx="1" />
                <rect x="13.5" y="0" width="3" height="11" rx="1" />
              </svg>
              <svg
                width="25"
                height="12"
                viewBox="0 0 25 12"
                aria-hidden="true"
              >
                <rect
                  x=".5"
                  y=".5"
                  width="21"
                  height="11"
                  rx="3.5"
                  fill="none"
                  stroke="currentColor"
                  opacity=".45"
                />
                <rect
                  x="2"
                  y="2"
                  width="16"
                  height="8"
                  rx="2"
                  fill="currentColor"
                />
                <path
                  d="M23 4v4a2 2 0 0 0 0-4z"
                  fill="currentColor"
                  opacity=".45"
                />
              </svg>
            </span>
          </div>
          <div className="url">
            <svg
              width="9"
              height="11"
              viewBox="0 0 9 11"
              fill="currentColor"
              aria-hidden="true"
            >
              <rect x="0" y="4.5" width="9" height="6.5" rx="1.5" />
              <path
                d="M2 4.5V3a2.5 2.5 0 0 1 5 0v1.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
              />
            </svg>
            <span>
              usetipme.xyz/
              <HandleText kind="h" />
            </span>
          </div>
        </div>
        <div className="tcard">
          <div className="av">
            <HandleText kind="i" />
          </div>
          <div className="nm">
            <HandleText kind="h" />
          </div>
          <div className="bio">Tips welcome</div>
          <div className="chips" id="phChips">
            {set.map((t, i) => (
              <button
                key={t}
                type="button"
                className={on === i ? 'ch on money' : 'ch money'}
                onClick={() => pickChip(i)}
              >
                {t}
              </button>
            ))}
            <button
              type="button"
              className={on === 3 ? 'ch on' : 'ch'}
              hidden={cusOpen}
              onClick={openCustom}
            >
              Custom
            </button>
            <input
              ref={cusIn}
              className="phin"
              id="phCus"
              type="text"
              inputMode="numeric"
              aria-label="Custom tip amount"
              placeholder={`${sym} amount`}
              hidden={!cusOpen}
              value={cus}
              onChange={(e) => setCus(e.target.value.replace(/\D/g, ''))}
              onBlur={() => {
                if (cus) return;
                setCusOpen(false);
                setSel(1);
              }}
            />
          </div>
          <button
            type="button"
            className="msg"
            id="phMsgB"
            hidden={msgOpen}
            onClick={() => {
              touch();
              setMsgOpen(true);
            }}
          >
            <span>Add a message, reason or your name</span>
            <b>+</b>
          </button>
          <input
            ref={msgIn}
            className="msgin"
            id="phMsg"
            type="text"
            maxLength={280}
            placeholder="Your message (optional)"
            aria-label="Message"
            hidden={!msgOpen}
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            onBlur={() => {
              if (!msg) setMsgOpen(false);
            }}
          />
          <button
            type="button"
            id="phGo"
            className={
              phase === 'wait'
                ? 'go wait'
                : phase === 'done'
                  ? 'go done pop'
                  : 'go'
            }
            disabled={tooSmall}
            onClick={send}
          >
            {phase === 'wait' ? (
              'Verifying payment…'
            ) : phase === 'done' ? (
              'Sent. Thank you.'
            ) : (
              <>
                Send a{' '}
                <span id="phAmt" className="money">
                  {amount}
                </span>{' '}
                tip
              </>
            )}
          </button>
          <div className="pay" id="phPay" aria-live="polite">
            {phase === 'done' ? (
              'Demo only. No money moved.'
            ) : tooSmall ? (
              <>
                The smallest tip is{' '}
                <span className="money">{fmtWithSymbol(min, sym)}</span>
              </>
            ) : (
              'You pay exactly this'
            )}
          </div>
          <div className="hbar"></div>
        </div>
      </div>
    </div>
  );
}
