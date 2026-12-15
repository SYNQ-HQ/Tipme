'use client';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, InputField, StateLine } from '@tipme/ui';
import type { SectionProps } from '../giving-shell';
import { useGivingSettings } from './use-giving-settings';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.settings;

/**
 * The giving page's settings (spec §6.1, §6.3, §8): asking for the giver's name (off by default),
 * the "Other" purpose note, the three quick amounts (each at least the platform minimum, read from
 * the fee policy, never copied), and the weekly summary email (Pro).
 */
export function SettingsSection({ organisation, onChange }: SectionProps) {
  const { id, pro, draft, setDraft, errors, line, busy, minimum, save } =
    useGivingSettings({ organisation, onChange });

  const toggle = (
    key: 'askName' | 'otherAsksPurpose' | 'weeklySummary',
    label: string,
    hint: string,
    disabled = false,
  ) => (
    <div className="giving-toggle">
      <label className="giving-choice">
        <input
          type="checkbox"
          checked={draft[key]}
          disabled={disabled}
          aria-describedby={`${id}-${key}-hint`}
          onChange={(event) =>
            setDraft((d) => ({ ...d, [key]: event.target.checked }))
          }
        />
        <span>{label}</span>
      </label>
      <p id={`${id}-${key}-hint`} className="tm-hint">
        {hint}
      </p>
    </div>
  );

  return (
    <form
      className="business-details__form giving-settings"
      noValidate
      onSubmit={(event) => void save(event)}
    >
      {toggle('askName', WORDS.askName, WORDS.askNameHint)}
      {toggle('otherAsksPurpose', WORDS.otherPurpose, WORDS.otherPurposeHint)}
      <fieldset className="giving-picks">
        <legend>{WORDS.quickPicks}</legend>
        <p className="tm-hint money">{WORDS.quickPicksHint(minimum)}</p>
        <div className="giving-picks__row">
          {draft.picks.map((pick, index) => (
            <InputField
              key={index}
              id={`${id}-pick-${index}`}
              label={WORDS.quickPick(String(index + 1))}
              inputMode="decimal"
              value={pick}
              error={errors[index] || undefined}
              onChange={(event) =>
                setDraft((d) => ({
                  ...d,
                  picks: d.picks.map((p, i) =>
                    i === index ? event.target.value : p,
                  ),
                }))
              }
            />
          ))}
        </div>
      </fieldset>
      {toggle('weeklySummary', WORDS.weekly, WORDS.weeklyHint, !pro)}
      <div className="business-details__send">
        <Button type="submit" variant="secondary" disabled={busy}>
          {busy ? COPY.saving : WORDS.save}
        </Button>
        <StateLine tone={line.tone}>{line.text}</StateLine>
      </div>
    </form>
  );
}
