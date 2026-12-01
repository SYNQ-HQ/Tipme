'use client';
import { useId, useState, type FormEvent } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { Button, InputField, StateLine } from '@tipme/ui';
import { formatNaira } from '@/lib/demo-amount';
import { parseNaira } from '@/lib/money';
import { refusalOf, updateGivingOrganisation } from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.settings;

/** ₦5,000 → "5,000": the field holds naira as people type it. */
const typed = (minor: string) => formatNaira(minor).replace(/^₦/, '');

const draftOf = (organisation: GivingOrganisationDetail) => ({
  askName: organisation.askName,
  otherAsksPurpose: organisation.otherAsksPurpose,
  weeklySummary: organisation.weeklySummary,
  picks: organisation.quickPicksMinor.map(typed),
});

/**
 * The giving page's settings (spec §6.1, §6.3, §8): asking for the giver's name (off by default),
 * the "Other" purpose note, the three quick amounts (each at least the platform minimum, read from
 * the fee policy, never copied), and the weekly summary email (Pro).
 */
export function SettingsSection({ organisation, onChange }: SectionProps) {
  const id = useId();
  const pro = organisation.plan === 'pro';
  const [draft, setDraft] = useState(() => draftOf(organisation));
  const [errors, setErrors] = useState<string[]>(['', '', '']);
  const [line, setLine] = useState<{ tone: 'error' | 'status'; text: string }>({
    tone: 'status',
    text: '',
  });
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(organisation);
  if (shown !== organisation) {
    setShown(organisation);
    setDraft(draftOf(organisation));
  }
  const minimum = formatNaira(CURRENT_FEE_POLICY.minTipMinor.toString());

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setLine({ tone: 'status', text: '' });
    const minor = draft.picks.map((pick) => parseNaira(pick.trim()));
    const unreadable = minor.map((m) =>
      m === null ? COPY.fields.quickPick : '',
    );
    setErrors(unreadable);
    if (unreadable.some(Boolean)) {
      setLine({ tone: 'error', text: COPY.checkFields });
      return;
    }
    setBusy(true);
    const result = await updateGivingOrganisation(organisation.id, {
      askName: draft.askName,
      otherAsksPurpose: draft.otherAsksPurpose,
      quickPicksMinor: minor.map(String) as [string, string, string],
      ...(pro ? { weeklySummary: draft.weeklySummary } : {}),
    });
    setBusy(false);
    if (result.ok) {
      onChange(result.data);
      setLine({ tone: 'status', text: COPY.saved });
      return;
    }
    setLine({ tone: 'error', text: refusalOf(result).form });
  };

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
