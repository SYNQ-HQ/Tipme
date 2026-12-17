'use client';
import { GIVING_COPY } from '@tipme/contracts/copy';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import {
  useGivingSettings,
  type SettingsDraft,
} from '@/app/dashboard/giving/sections/use-giving-settings';

// The poster Giving page settings (the Giving board's G21, 15 Dec 2026), the body of its row under
// the Giving home's "Set up.", an L1 calm form on the base scene. Presentation only: the draft, the
// unreadable-amount check, the minimum (the server's to refuse: "Each quick amount must be at least
// NGN 2,000."), the weekly email on Pro only, and the save are today's (useGivingSettings). Styles:
// .dpgset (the fields' frame is Transactions' .dpgt-field).

const COPY = GIVING_COPY.setup;
const WORDS = COPY.settings;

type Toggle = 'askName' | 'otherAsksPurpose' | 'weeklySummary';

/** The board's warning mark (GI.warn), beside a field's error. */
function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  );
}

export function PosterSettings({ organisation, onChange }: SectionHandles) {
  const { id, pro, draft, setDraft, errors, line, busy, minimum, save } =
    useGivingSettings({ organisation, onChange });

  /** A checkbox (board .gchk): the words beside it, its hint under them. */
  const toggle = (
    key: Toggle,
    label: string,
    hint: string,
    disabled = false,
  ) => (
    <div className={`dpgset-chk${disabled ? ' dpgset-off' : ''}`}>
      <input
        id={`${id}-${key}`}
        type="checkbox"
        checked={draft[key]}
        disabled={disabled}
        aria-describedby={`${id}-${key}-hint`}
        onChange={(event) =>
          setDraft((d: SettingsDraft) => ({
            ...d,
            [key]: event.target.checked,
          }))
        }
      />
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <small id={`${id}-${key}-hint`}>{hint}</small>
    </div>
  );

  return (
    <form
      className="dpgset"
      data-testid="giving-poster-settings"
      noValidate
      aria-label={COPY.sections.settings}
      onSubmit={(event) => void save(event)}
    >
      {toggle('askName', WORDS.askName, WORDS.askNameHint)}
      {toggle('otherAsksPurpose', WORDS.otherPurpose, WORDS.otherPurposeHint)}
      <fieldset className="dpgset-fs">
        <legend>{WORDS.quickPicks}</legend>
        <p className="dpgset-hint money" id={`${id}-picks-hint`}>
          {WORDS.quickPicksHint(minimum)}
        </p>
        <div className="dpgset-picks">
          {draft.picks.map((pick, index) => {
            const field = `${id}-pick-${index}`;
            const error = errors[index];
            return (
              <div key={index} className="dpgt-field">
                <label htmlFor={field}>
                  {WORDS.quickPick(String(index + 1))}
                </label>
                <div className={`dpgset-wrap${error ? ' dpgset-bad' : ''}`}>
                  <span aria-hidden="true">₦</span>
                  <input
                    id={field}
                    inputMode="decimal"
                    value={pick}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? `${field}-error` : undefined}
                    onChange={(event) =>
                      setDraft((d: SettingsDraft) => ({
                        ...d,
                        picks: d.picks.map((p, i) =>
                          i === index ? event.target.value : p,
                        ),
                      }))
                    }
                  />
                </div>
                {error && (
                  <p className="dpgset-err" id={`${field}-error`} role="alert">
                    <WarnIcon />
                    {error}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
      {toggle('weeklySummary', WORDS.weekly, WORDS.weeklyHint, !pro)}
      <div className="dpgset-btns">
        <button type="submit" className="dp-pill dpgset-ghost" disabled={busy}>
          {busy ? COPY.saving : WORDS.save}
        </button>
        <p
          className={`dpgset-line${line.tone === 'error' ? ' dpgset-bad-line' : ' dpgset-ok'}`}
          role={line.tone === 'error' ? 'alert' : 'status'}
        >
          {line.text}
        </p>
      </div>
    </form>
  );
}
