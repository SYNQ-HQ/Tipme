'use client';
import {
  SECTIONS,
  SECTION_TITLES,
  type SectionHandles,
} from '@/app/dashboard/giving/giving-shell';
import type { GivingPart } from '@/lib/redesign-giving';

/** Which of today's setup sections each part holds until its own screen is built. */
const HOLDS: Partial<
  Record<GivingPart, readonly (keyof typeof SECTION_TITLES)[]>
> = {
  money: ['settlement', 'bank'],
  cats: ['categories'],
  branches: ['branches'],
  codes: ['codes'],
  people: ['admins'],
  plan: ['plan'],
  details: ['verification', 'profile', 'look', 'route', 'settings'],
};

/**
 * Today's setup sections inside the new frame, working exactly as they do now. Setting up has its own
 * drawings (batch 10); each part leaves here when the owner approves its screen and it is built.
 */
export function GivingToday({
  part,
  ...handles
}: SectionHandles & { part: GivingPart }) {
  const shown = SECTIONS.filter(
    ({ id, shows }) => HOLDS[part]?.includes(id) && shows(handles.organisation),
  );
  const several = shown.length > 1;
  return (
    <div className="dr-give__today">
      {shown.map(({ id, Card }) => (
        <section
          key={id}
          // Alone, it is the part: the part's own link must not also be a place inside it, or the
          // browser goes there and takes the focus off the heading.
          id={several ? id : undefined}
          className="dr-panel"
          aria-labelledby={several ? `${id}-title` : undefined}
        >
          <h2
            id={several ? `${id}-title` : undefined}
            className={several ? undefined : 'sr-only'}
          >
            {SECTION_TITLES[id]}
          </h2>
          <Card {...handles} />
        </section>
      ))}
    </div>
  );
}
