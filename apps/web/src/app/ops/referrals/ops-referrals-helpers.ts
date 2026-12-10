import type { OpsReferralRow } from '@tipme/contracts';
import {
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { opsAct } from '@/lib/ops-staff-api';
import {
  lastDays,
  referralRefusal,
  type ReferralAsk,
} from '@/lib/referral-ops-words';

export const BASE = '/v1/ops/referrals';
export type Outcome = (state: ActionOutcomeState) => void;
export type Referrer = { id: string; label: string };

export const today = () => lastDays(1).to;
export const personName = (row: OpsReferralRow) =>
  row.name === null
    ? 'No page yet'
    : row.kind === 'person'
      ? `@${row.name}`
      : row.name;
export const text = (data: FormData, name: string) =>
  String(data.get(name) ?? '').trim();

/** Sends one change and says what it came to: done, done alone, or waiting for a second person. */
export async function act(
  path: string,
  body: object,
  ask: ReferralAsk,
  done: string,
  onOutcome: Outcome,
): Promise<string | null> {
  const answer = await opsAct(path, { method: 'POST', body });
  if (answer.kind === 'refused') return referralRefusal(answer, ask);
  onOutcome(outcomeOf(answer, done));
  return null;
}
