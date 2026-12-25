'use client';
import { useId, useState, type InputHTMLAttributes } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { useBusinessProRead } from '@/components/business/use-business-pro-read';
import { keptLine, limitCopy } from '@/lib/business/pro-plan';
import { Main, Problem, Quiet, SetSheet, Words } from './settings-parts';

export const FAILED = 'That didn’t go through. Please try again.';

/** A question before something that can't be put back. `run` answers why it failed, or nothing. */
export function Ask({
  title,
  words,
  yes,
  no,
  run,
  onClose,
}: {
  title: string;
  words: string;
  yes: string;
  no: string;
  run: () => Promise<string | void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const go = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const failed = await run();
    setBusy(false);
    if (failed) setProblem(failed);
  };
  return (
    <SetSheet title={title} busy={busy} onClose={onClose}>
      <p className="dr-soft">{words}</p>
      <Problem text={problem} />
      <Main type="button" busy={busy} onClick={() => void go()}>
        {yes}
      </Main>
      <Quiet disabled={busy} onClick={onClose}>
        {no}
      </Quiet>
    </SetSheet>
  );
}

/** A TipMe address: what comes before it stays in the field and is never typed. */
export function AddressField({
  label,
  before,
  hint,
  error,
  ...input
}: {
  label: string;
  before: string;
  hint?: string;
  error?: string;
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <>
      <label className="dr-field" htmlFor={id}>
        {label}
      </label>
      <div className="dr-input dr-input--link" data-off={input.disabled}>
        <span aria-hidden="true">{before}</span>
        <input
          {...input}
          id={id}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint ${id}-problem`}
        />
      </div>
      {hint && (
        <p id={`${id}-hint`} className="dr-hint">
          {hint}
        </p>
      )}
      <Problem id={`${id}-problem`} text={error} />
    </>
  );
}

/** The plan has no room for one more: what Business Pro allows, and a way back. */
export function PlanFull({
  kind,
  business,
  keptEmail,
  onClose,
  onInviteManager,
}: {
  kind: 'staff' | 'place';
  business: BusinessDetail;
  /** The address typed, only when this tab did keep it. */
  keptEmail?: string;
  onClose: () => void;
  /** A manager or an owner takes no staff spot. */
  onInviteManager?: () => void;
}) {
  const owner = business.you.role === 'owner';
  const pro = useBusinessProRead(business.id);
  if (!business.usage) return null;
  const copy = limitCopy({
    kind,
    owner,
    usage: business.usage,
    pro: pro ?? null,
    places: business.locations
      .filter((place) => !place.closed)
      .map((place) => place.name),
    free: business.freeLimits,
  });
  return (
    <SetSheet title={copy.title} onClose={onClose}>
      {/* Held back until the plan is read, so the sentence never changes under a reader. */}
      <p className="dr-soft" aria-busy={pro === undefined || undefined}>
        {pro === undefined ? ' ' : <Words of={copy.body} />}
      </p>
      {keptEmail && owner && (
        <p className="dr-soft">{keptLine(keptEmail, copy.act, pro)}</p>
      )}
      {copy.act === 'plan' && (
        <a
          className="dr-btn dr-btn--black dr-btn--full"
          href="#plan"
          onClick={onClose}
        >
          See Business Pro
        </a>
      )}
      {owner && onInviteManager && (
        <Quiet onClick={onInviteManager}>Invite a manager or owner</Quiet>
      )}
      <Quiet onClick={onClose}>Not now</Quiet>
    </SetSheet>
  );
}
