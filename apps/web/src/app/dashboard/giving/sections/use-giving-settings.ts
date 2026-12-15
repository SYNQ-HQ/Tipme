'use client';
import { useId, useState, type FormEvent } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { formatNaira } from '@/lib/demo-amount';
import { parseNaira } from '@/lib/money';
import { refusalOf, updateGivingOrganisation } from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_COPY.setup;

/** ₦5,000 → "5,000": the field holds naira as people type it. */
const typed = (minor: string) => formatNaira(minor).replace(/^₦/, '');

const draftOf = (organisation: GivingOrganisationDetail) => ({
  askName: organisation.askName,
  otherAsksPurpose: organisation.otherAsksPurpose,
  weeklySummary: organisation.weeklySummary,
  picks: organisation.quickPicksMinor.map(typed),
});

export type SettingsDraft = ReturnType<typeof draftOf>;

/**
 * The giving page settings' draft, checks and save (spec §6.1, §6.3, §8), shared by today's
 * section and the poster Giving page settings (the Giving board's G21), moved out of
 * sections/settings.tsx unchanged: an unreadable amount is marked here, the minimum (read from the
 * fee policy, never copied) is the server's to refuse, and the weekly email is sent only on Pro.
 */
export function useGivingSettings({ organisation, onChange }: SectionProps) {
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

  return { id, pro, draft, setDraft, errors, line, busy, minimum, save };
}
