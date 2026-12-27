'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useOwnerVerification } from '@/app/dashboard/giving/sections/use-verification';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { setupSteps, type GivingNotice } from '@/lib/redesign-giving';

/** Where the owner sends TipMe the organisation's details; HQ admins can't. */
const SEND = '#verification';

/** What stands in the way of taking gifts, or that nothing does: said once, above every part. */
export function GivingNotices({
  notice,
  organisation,
  showing,
  taking,
  onShare,
}: {
  notice: GivingNotice | null;
  organisation: GivingOrganisationDetail;
  /** Purposes people can choose now; null until read. */
  showing: number | null;
  /** Whether the giving page takes gifts now; null until read. */
  taking: boolean | null;
  onShare: () => void;
}) {
  const owner = organisation.role === 'owner';
  const { name } = organisation;
  switch (notice) {
    case null:
      return null;
    case 'paused':
      return (
        <section className="dr-panel dr-biz__slip" role="alert">
          <p>
            <b>TipMe paused {name}.</b> Your page doesn’t take gifts for now.{' '}
            <Link className="dr-biz__link" href="/dashboard/help">
              Contact TipMe
            </Link>
          </p>
        </section>
      );
    case 'more':
      return owner ? (
        <OwnersMore organisation={organisation} />
      ) : (
        <More>
          <p className="dr-soft">The owner can see what, and send it.</p>
        </More>
      );
    case 'setup':
    case 'checking':
      return (
        <section className="dr-panel dr-biz__wait">
          <h2>
            {notice === 'checking'
              ? 'We’re checking your details'
              : 'Before you can take gifts'}
          </h2>
          <Setup
            verification={organisation.verification}
            showing={showing}
            owner={owner}
          />
        </section>
      );
    case 'bank':
      return (
        <Good
          title={`${name} is verified`}
          words={
            taking
              ? 'Add the bank account your gifts are paid out to.'
              : 'Add your bank account to start taking gifts.'
          }
        >
          <a className="dr-btn dr-btn--black dr-btn--small" href="#bank">
            Add it
          </a>
        </Good>
      );
    case 'naming':
      return (
        <section className="dr-panel dr-biz__slip" role="status">
          <p>
            <b>We’re checking your bank account’s name.</b> Your page takes
            gifts once that’s done. We’ll tell you here.
          </p>
        </section>
      );
    case 'fresh':
      return (
        <Good
          title="You can take gifts now"
          words="Share your page or print your code."
        >
          <button
            type="button"
            className="dr-btn dr-btn--black dr-btn--small"
            onClick={onShare}
          >
            Share your giving page
          </button>
          <a className="dr-btn dr-btn--quiet dr-btn--small" href="#codes">
            Print your code
          </a>
        </Good>
      );
  }
}

const Good = ({
  title,
  words,
  children,
}: {
  title: string;
  words: string;
  children: ReactNode;
}) => (
  <section className="dr-panel dr-give__good" role="status">
    <i aria-hidden="true">
      <NavIcon name="check" />
    </i>
    <p>
      <b>{title}</b>
      {words}
    </p>
    <div className="dr-acts">{children}</div>
  </section>
);

const More = ({ children }: { children: ReactNode }) => (
  <section className="dr-panel dr-biz__wait" role="status">
    <h2>TipMe needs one more thing</h2>
    {children}
  </section>
);

/** Only the owner may read what TipMe asked for. */
function OwnersMore({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const { view } = useOwnerVerification(organisation, () => {});
  return (
    <More>
      {view?.staffNote && (
        <p className="dr-slip dr-give__note">{view.staffNote}</p>
      )}
      <div className="dr-acts">
        <a className="dr-btn dr-btn--purple" href={SEND}>
          Send it again
        </a>
      </div>
    </More>
  );
}

const STEP = {
  purposes: 'Choose what people can give to',
  send: 'Send TipMe your details',
  check: 'TipMe checks them',
  bank: 'Add your bank account',
} as const;

function Setup({
  verification,
  showing,
  owner,
}: {
  verification: GivingOrganisationDetail['verification'];
  showing: number | null;
  owner: boolean;
}) {
  const small = {
    purposes: showing === null ? '' : `${showing} ready`,
    send: 'Your registered name and number',
    check: 'We may email you a question',
    bank: 'In your registered name',
  };
  return (
    <ol className="dr-steps5">
      {setupSteps(verification).map(({ id, state }, i) => (
        <li key={id} data-state={state === 'later' ? 'next' : state}>
          <i aria-hidden="true">
            {state === 'done' ? <NavIcon name="check" /> : i + 1}
          </i>
          <div>
            <b>
              {STEP[id]}
              {state === 'done' && <span className="sr-only">. Done</span>}
            </b>
            <small>{small[id]}</small>
            {id === 'send' && state === 'now' && (
              <p className="dr-give__send">
                {owner ? (
                  <a
                    className="dr-btn dr-btn--purple dr-btn--small"
                    href={SEND}
                  >
                    Send them
                  </a>
                ) : (
                  <small>Only the owner can send them.</small>
                )}
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
