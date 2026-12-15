import { staffWord } from '@/lib/ops-client';

/**
 * Who set a Giving fee or limit, as today's history says it: the staff member, and who approved
 * it or "alone"; the starting row when nobody did.
 */
export function settingWho(
  row: { setBy: string | null; approvedBy: string | null },
  starting: string,
): string {
  return row.setBy
    ? `${staffWord(row.setBy)}${row.approvedBy ? `, approved by ${staffWord(row.approvedBy)}` : ', alone'}`
    : starting;
}
