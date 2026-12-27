'use client';
import { useState, type RefObject } from 'react';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { checkTitle, detailsLine } from '@/lib/redesign-giving-start';
import { GivingCheck } from './giving-check';
import { GivingToday } from './giving-today';
import { SetRow } from './settings-parts';

/**
 * Details, with sending them to TipMe a page inside it (`#verification`). Once opened that page stays,
 * so what was typed in it is there on the way back. The rest is today's until its own screens are
 * built.
 */
export function GivingDetails({
  inside,
  shown,
  wide,
  headingRef,
  say,
  refresh,
  ...handles
}: SectionHandles & {
  /** The page inside is the one open. */
  inside: boolean;
  shown: boolean;
  /** A computer keeps the organisation's name on top, so the page inside has its own. */
  wide: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  say: (words: string) => void;
  /** Reads the organisation again, behind what is shown. */
  refresh: () => Promise<void>;
}) {
  const [opened, setOpened] = useState(inside);
  if (inside && !opened) setOpened(true);
  const { organisation, onChange } = handles;
  const line = detailsLine(organisation);
  return (
    <>
      <div hidden={inside}>
        <section className="dr-panel dr-setlist">
          {line.opens ? (
            <SetRow
              title={line.title}
              now={line.now}
              href="#verification"
              after={
                line.needsYou && (
                  <i className="dr-need">
                    <span className="sr-only">Needs your attention</span>
                  </i>
                )
              }
            />
          ) : (
            <div className="dr-row dr-row--told">
              <span className="dr-row__words">
                <b>{line.title}</b>
                <small>{line.now}</small>
              </span>
            </div>
          )}
        </section>
        <GivingToday part="details" {...handles} />
      </div>
      {opened && (
        <div hidden={!inside}>
          {wide && (
            <header className="dr-inside">
              <a className="dr-setback" href="#details">
                <NavIcon name="chev" />
                Details
              </a>
              <h2 ref={headingRef} tabIndex={-1}>
                {checkTitle(organisation)}
              </h2>
            </header>
          )}
          <GivingCheck
            organisation={organisation}
            onChange={onChange}
            shown={shown && inside}
            say={say}
            refresh={refresh}
          />
        </div>
      )}
    </>
  );
}
