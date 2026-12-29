'use client';
import { useState, type ReactNode, type RefObject } from 'react';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import type { GivingInside } from '@/lib/redesign-giving';
import {
  askedLine,
  insideTitle,
  lookLine,
} from '@/lib/redesign-giving-details';
import { detailsLine } from '@/lib/redesign-giving-start';
import { GivingAsks } from './giving-asks';
import { GivingCheck } from './giving-check';
import { GivingLook } from './giving-look';
import { GivingProfile } from './giving-profile';
import { GivingRoute } from './giving-route';
import { SetRow } from './settings-parts';

const NeedsYou = () => (
  <i className="dr-need">
    <span className="sr-only">Needs your attention</span>
  </i>
);

/**
 * Details (batch 10, approved 27 Dec 2026): where TipMe's check stands, the look of the page, what
 * people are asked and how gifts reach them, then the page's picture, words and contact. The first
 * three are pages inside it; once opened each stays, so what was typed or chosen in it is there on
 * the way back.
 */
export function GivingDetails({
  inside,
  toRoute,
  shown,
  wide,
  headingRef,
  say,
  refresh,
  organisation,
  onChange,
}: SectionHandles & {
  /** The page inside that is open; null for Details itself. */
  inside: GivingInside | null;
  /** The address asks how gifts reach them: a notice, or the way back from our payment partner. */
  toRoute: boolean;
  shown: boolean;
  /** A computer keeps the organisation's name on top, so the page inside has its own. */
  wide: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  say: (words: string) => void;
  /** Reads the organisation again, behind what is shown. */
  refresh: () => Promise<void>;
}) {
  const [opened, setOpened] = useState<readonly GivingInside[]>([]);
  if (inside && !opened.includes(inside)) setOpened([...opened, inside]);
  // Each time the address asks how gifts reach them, it is read again.
  const [asks, setAsks] = useState(0);
  const [wasAsked, setWasAsked] = useState(toRoute);
  if (wasAsked !== toRoute) {
    setWasAsked(toRoute);
    if (toRoute) setAsks((n) => n + 1);
  }
  const line = detailsLine(organisation);
  const section = { organisation, onChange, say };
  const pages: Record<GivingInside, () => ReactNode> = {
    check: () => (
      <GivingCheck
        {...section}
        shown={shown && inside === 'check'}
        refresh={refresh}
      />
    ),
    look: () => <GivingLook {...section} shown={shown && inside === 'look'} />,
    ask: () => <GivingAsks {...section} />,
  };
  return (
    <>
      <div hidden={inside !== null}>
        <section className="dr-panel dr-setlist">
          {line.opens ? (
            <SetRow
              title={line.title}
              now={line.now}
              href="#verification"
              after={line.needsYou && <NeedsYou />}
            />
          ) : (
            <div className="dr-row dr-row--told">
              <span className="dr-row__words">
                <b>{line.title}</b>
                <small>{line.now}</small>
              </span>
            </div>
          )}
          <SetRow
            title="The look of your page"
            now={lookLine(organisation)}
            href="#look"
          />
          <SetRow
            title="What people are asked"
            now={askedLine(organisation.plan)}
            href="#settings"
          />
          {organisation.status === 'verified' && (
            <GivingRoute
              key={asks}
              organisation={organisation}
              asked={toRoute}
              shown={shown && inside === null}
              needsYou={<NeedsYou />}
            />
          )}
        </section>
        <GivingProfile {...section} />
      </div>
      {opened.map((page) => (
        <div key={page} hidden={page !== inside}>
          {wide && (
            <header className="dr-inside">
              <a className="dr-setback" href="#details">
                <NavIcon name="chev" />
                Details
              </a>
              <h2 ref={page === inside ? headingRef : undefined} tabIndex={-1}>
                {insideTitle(page, organisation)}
              </h2>
            </header>
          )}
          {pages[page]()}
        </div>
      ))}
    </>
  );
}
