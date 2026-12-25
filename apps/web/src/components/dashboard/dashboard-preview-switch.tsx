'use client';
import { useId, useState } from 'react';

const PREVIEW_WORDS = {
  label: 'Try the new dashboard (preview)',
  hint: 'You’re one of a few people trying it while it’s being built. Turn it off to go back to today’s dashboard.',
};

/**
 * "Try the new dashboard (preview)" (owner, 13 Dec 2026), presentation only: no app imports, so its
 * test renders it as it is. The shell decides whether it shows (lib/dashboard-preview
 * previewToggleShown); `choose` saves the choice and answers whether it saved.
 */
export function DashboardPreviewSwitch({
  useNew,
  choose,
  className,
  words = PREVIEW_WORDS,
}: {
  useNew: boolean;
  choose: (useNew: boolean) => Promise<boolean>;
  className?: string;
  /** Another choice's own words (the redesigned dashboard's trial, lib/dashboard-trial.ts). */
  words?: { label: string; hint: string };
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div
      className={['dashboard-preview-toggle', className]
        .filter(Boolean)
        .join(' ')}
      data-testid="dashboard-preview-toggle"
    >
      <label className="tip-remember" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={useNew}
          aria-busy={busy}
          aria-describedby={failed ? `${id}-failed` : undefined}
          onChange={(event) => {
            if (busy) return;
            const next = event.target.checked;
            setBusy(true);
            setFailed(false);
            void choose(next).then((ok) => {
              setBusy(false);
              setFailed(!ok);
            });
          }}
        />
        <span>
          {words.label}
          <small>{words.hint}</small>
        </span>
      </label>
      {failed && (
        <p id={`${id}-failed`} className="tm-hint" role="alert">
          That didn’t save. Please try again.
        </p>
      )}
    </div>
  );
}
