'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { GivingIcon, GivingOrganisationDetail } from '@tipme/contracts';
import { CategoryIcon } from '@/components/giving/category-grid';
import { Quiet, SetSheet } from './settings-parts';
import { Bone, LoadFailedCard } from './parts';

// Shared by What people give to, Branches, Codes and People (batch 10, approved 27 Dec 2026).

/** A part stays open behind the others: what they changed is read when it is shown again. */
export function useReadAgain(shown: boolean, read: () => void) {
  const latest = useRef(read);
  const was = useRef(shown);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    if (shown && !was.current) latest.current();
    was.current = shown;
  }, [shown]);
}

/** Where the focus goes when the line it was on has gone. */
export function useLanding<T extends HTMLElement>() {
  const place = useRef<T>(null);
  const [times, setTimes] = useState(0);
  useEffect(() => {
    if (times > 0) place.current?.focus();
  }, [times]);
  return { place, land: () => setTimes((n) => n + 1) };
}

export const Picture = ({ icon }: { icon: GivingIcon }) => (
  <i className="dr-purpose__pic" aria-hidden="true">
    <CategoryIcon icon={icon} />
  </i>
);

/** Still reading, or the read failed: what stands in for a list. */
export function ListWait({
  failed,
  label,
  onRetry,
}: {
  failed: boolean;
  /** "Loading your branches" */
  label: string;
  onRetry: () => void;
}) {
  return failed ? (
    <LoadFailedCard onRetry={async () => onRetry()} />
  ) : (
    <div role="status" className="dr-panel dr-bones">
      <span className="sr-only">{label}</span>
      <Bone height={44} />
      <Bone height={52} />
      <Bone height={52} />
    </div>
  );
}

export const Paused = ({ what, name }: { what: string; name: string }) => (
  <div className="dr-slip" role="status">
    <b>
      You can’t change {what} while TipMe has paused {name}.
    </b>
  </div>
);

/** Something only Giving Pro has. Only the owner can get it. */
export const WithPro = ({
  role,
  title,
  children,
}: Pick<GivingOrganisationDetail, 'role'> & {
  title: string;
  children: ReactNode;
}) => (
  <section className="dr-panel">
    <h2>{title}</h2>
    <p className="dr-soft">{children}</p>
    {role === 'owner' ? (
      <div className="dr-setacts">
        <a className="dr-btn dr-btn--purple" href="#plan">
          See Giving Pro
        </a>
      </div>
    ) : (
      <p className="dr-soft">
        <b>Only the owner can get Giving Pro.</b>
      </p>
    )}
  </section>
);

/** Giving Free has no room for one more: what makes room, and what Giving Pro covers. */
export const Full = ({
  role,
  owner,
  title,
  children,
  onClose,
}: Pick<GivingOrganisationDetail, 'role'> & {
  /** The owner's name, when it is known. */
  owner?: string;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) => (
  <SetSheet title={title} onClose={onClose}>
    <p className="dr-soft">{children}</p>
    {role === 'owner' ? (
      <a
        className="dr-btn dr-btn--black dr-btn--full"
        href="#plan"
        onClick={onClose}
      >
        See Giving Pro
      </a>
    ) : (
      <p className="dr-soft">Ask the owner{owner && `, ${owner}`}.</p>
    )}
    <Quiet onClick={onClose}>Not now</Quiet>
  </SetSheet>
);
