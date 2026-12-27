'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useGivingRoute } from '@/app/dashboard/giving/sections/use-giving-route';
import { routeTold } from '@/lib/redesign-giving-details';
import { whyNot } from '@/lib/redesign-giving-start';
import { Main, Problem, Quiet, SetRow, SetSheet } from './settings-parts';

/**
 * How gifts reach the organisation, a row in Details and its sheet (batch 10, approved 27 Dec 2026).
 * TipMe sets it; its own account's next step is the owner's. The read, the one refresh on the way
 * back from our payment partner, the set-up and Check again are today's (use-giving-route.ts).
 */
export function GivingRoute({
  organisation,
  asked,
  needsYou,
}: {
  organisation: GivingOrganisationDetail;
  /** The address asks for it. */
  asked: boolean;
  needsYou: ReactNode;
}) {
  const { view, line, busy, retry, act } = useGivingRoute(organisation);
  const [open, setOpen] = useState(asked);
  // Asked for again, by another notice, while the page stayed open.
  const [was, setWas] = useState(asked);
  if (was !== asked) {
    setWas(asked);
    if (asked) setOpen(true);
  }
  const [same, setSame] = useState(false);
  const title = 'How gifts reach you';
  if (view === null)
    return (
      <SetRow
        title={title}
        now={busy ? '' : 'That didn’t load. Try again'}
        onClick={retry}
      />
    );
  const told = view ? routeTold(view, organisation.role) : null;
  const close = () => {
    setOpen(false);
    setSame(false);
    // The address asked for it: closed, it is Details again.
    if (location.hash === '#route')
      history.replaceState(
        null,
        '',
        `${location.pathname}${location.search}#details`,
      );
  };
  const again = async () => {
    setSame(false);
    const next = await act('check_again');
    setSame(next?.directAccount?.state === view?.directAccount?.state);
  };
  return (
    <>
      <SetRow
        title={title}
        now={told?.now ?? 'Loading'}
        after={told?.needsYou && needsYou}
        onClick={() => setOpen(true)}
      />
      {open && told && (
        <SetSheet title={told.title} busy={busy} onClose={close}>
          <p className="dr-soft">{told.words}</p>
          {told.also && <p className="dr-soft">{told.also}</p>}
          {told.ownerDoes && (
            <p className="dr-soft">
              <b>The owner sets this up.</b>
            </p>
          )}
          <Problem
            text={line.tone === 'error' && line.text ? whyNot(line.text) : ''}
          />
          {told.go && (
            <Main
              type="button"
              busy={busy}
              onClick={() => {
                setSame(false);
                void act(told.go!.action);
              }}
            >
              {told.go.words}
            </Main>
          )}
          {told.again && (
            <Quiet disabled={busy} onClick={() => void again()}>
              Check again
            </Quiet>
          )}
          {!told.go && (
            <Main type="button" onClick={close}>
              Done
            </Main>
          )}
          {told.again && (
            <p className="dr-fine" role="status">
              {same ? 'Nothing new yet.' : ''}
            </p>
          )}
          <p className="dr-fine">
            TipMe sets this. <Link href="/dashboard/help">Contact TipMe</Link>{' '}
            if you’d like it to change.
          </p>
        </SetSheet>
      )}
    </>
  );
}
