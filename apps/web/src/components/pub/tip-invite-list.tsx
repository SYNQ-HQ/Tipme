'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { MyTipInvite } from '@tipme/contracts';
import { Money } from '@/components/money';
import { formatNaira } from '@/lib/demo-amount';
import { dayMonthOf } from '@/lib/tip-invites/words';
import { PubFace } from './pub-face';
import { pubButton } from './pub-parts';

/** The person's page with the amount filled in: an ordinary tip, with all of its own checks. */
export const tipHref = (handle: string, amountMinor: string): string =>
  `/@${handle}?amount=${amountMinor.slice(0, -2)}`;

/** Their own invites, the ready ones first. An invite that ended isn't here. */
export function TipInviteList({
  invites,
  shareLink,
  children,
}: {
  invites: MyTipInvite[];
  shareLink: (invite: MyTipInvite, label: string) => ReactNode;
  /** The way on, under the list. */
  children: ReactNode;
}) {
  return (
    <div className="pub-inv-list">
      <section className="pub-card">
        <h1 tabIndex={-1}>Your invites</h1>
        <ul className="pub-inv-rows" role="list">
          {invites.map((invite) => {
            const { id, recipientName, amountMinor, status, handle } = invite;
            const ready = status === 'ready';
            return (
              <li key={id} data-ready={(ready && handle) || undefined}>
                <PubFace name={recipientName} size={44} />
                <span>
                  <b>{recipientName}</b>
                  <small>
                    {!ready ? (
                      <>
                        <Money minor={amountMinor} />, ends{' '}
                        {dayMonthOf(invite.endsAt)}
                      </>
                    ) : handle ? (
                      'Their page is ready'
                    ) : (
                      'Their page isn’t open right now'
                    )}
                  </small>
                </span>
                {!ready
                  ? shareLink(invite, `Share ${recipientName}’s invite`)
                  : handle && (
                      <Link
                        className={pubButton('go')}
                        href={tipHref(handle, amountMinor)}
                        aria-label={`Tip ${formatNaira(amountMinor)} to ${recipientName}`}
                      >
                        <span>
                          Tip <Money minor={amountMinor} />
                        </span>
                      </Link>
                    )}
              </li>
            );
          })}
        </ul>
        <div className="pub-acts">{children}</div>
      </section>
    </div>
  );
}
