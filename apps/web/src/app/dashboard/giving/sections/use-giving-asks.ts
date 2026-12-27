'use client';
import { useRef, useState } from 'react';
import type {
  GivingOrganisationDetail,
  GivingOrganisationUpdate,
} from '@tipme/contracts';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { formatNaira } from '@/lib/demo-amount';
import { refusalOf, updateGivingOrganisation } from '@/lib/giving/setup-api';
import { keepTyped } from '@/lib/keep-typed';
import { parseNaira } from '@/lib/money';
import { amountProblems } from '@/lib/redesign-giving-details';
import type { SectionProps } from '../giving-shell';

// What people are asked, in the redesigned Giving (batch 10, approved 27 Dec 2026): today's one
// request, with each switch sent on its own and the amounts on theirs. Today's section sends them
// all together (use-giving-settings.ts).

export type AskSwitch = 'askName' | 'otherAsksPurpose' | 'weeklySummary';

/** Switches that save by themselves, in the order they were pressed. */
export function useGivingSwitches({ organisation, onChange }: SectionProps) {
  // What was pressed and not yet answered: shown until the last of its own answers is in.
  const [asked, setAsked] = useState<Partial<Record<AskSwitch, boolean>>>({});
  const [refused, setRefused] = useState<{
    key: AskSwitch;
    text: string;
  } | null>(null);
  const turns = useRef<Partial<Record<AskSwitch, number>>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** Answers whether it saved. */
  const turn = (key: AskSwitch, on: boolean): Promise<boolean> => {
    const mine = (turns.current[key] ?? 0) + 1;
    turns.current[key] = mine;
    setAsked((was) => ({ ...was, [key]: on }));
    setRefused(null);
    const sent = queue.current.then(async () => {
      const result = await updateGivingOrganisation(organisation.id, {
        [key]: on,
      } satisfies GivingOrganisationUpdate);
      if (result.ok) onChange(result.data);
      else setRefused({ key, text: refusalOf(result).form });
      if (turns.current[key] === mine)
        setAsked((was) => ({ ...was, [key]: undefined }));
      return result.ok;
    });
    queue.current = sent;
    return sent;
  };
  return {
    on: (key: AskSwitch) => asked[key] ?? organisation[key],
    refused,
    turn,
  };
}

/** ₦5,000 → "5,000": the field holds naira as people type it. */
const picksOf = (organisation: GivingOrganisationDetail) =>
  organisation.quickPicksMinor.map((minor) =>
    formatNaira(minor).replace(/^₦/, ''),
  );

/** The three amounts people can tap. The minimum is the fee policy's, read and never copied. */
export function useGivingAmounts({ organisation, onChange }: SectionProps) {
  const [picks, setPicks] = useState(() => picksOf(organisation));
  const [errors, setErrors] = useState<string[]>(['', '', '']);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(organisation);
  if (shown !== organisation) {
    setShown(organisation);
    setPicks((typed) =>
      keepTyped(typed, picksOf(shown), picksOf(organisation)),
    );
  }

  /** Answers whether they saved. */
  const save = async (): Promise<boolean> => {
    if (busy) return false;
    setFailed('');
    const problems = amountProblems(picks, CURRENT_FEE_POLICY.minTipMinor);
    setErrors(problems);
    if (problems.some(Boolean)) return false;
    setBusy(true);
    const result = await updateGivingOrganisation(organisation.id, {
      quickPicksMinor: picks.map((pick) => String(parseNaira(pick.trim()))) as [
        string,
        string,
        string,
      ],
    });
    setBusy(false);
    if (!result.ok) {
      setFailed(refusalOf(result).form);
      return false;
    }
    onChange(result.data);
    setPicks((typed) => keepTyped(typed, picks, picksOf(result.data)));
    return true;
  };
  return {
    picks,
    type: (index: number, value: string) => {
      setPicks((was) => was.map((pick, i) => (i === index ? value : pick)));
      setErrors((was) => was.map((error, i) => (i === index ? '' : error)));
    },
    errors,
    failed,
    busy,
    minimum: formatNaira(CURRENT_FEE_POLICY.minTipMinor.toString()),
    save,
  };
}
