'use client';
import { useId, useState, type FormEvent } from 'react';
import {
  GIVING_REPORT_KINDS,
  type GivingOrganisationDetail,
  type GivingReportFormat,
  type GivingReportKind,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  GIVING_PRO_RANGE_DAYS,
  branchesInForce,
  givingMay,
} from '@tipme/domain';
import { reportPath } from '@/lib/giving/dashboard-api';
import {
  lagosToday,
  periodDays,
  periodRange,
  type PeriodKind,
} from '@/lib/giving/dashboard-period';
import { apiDownload } from '@/lib/session-client';

const R = GIVING_COPY.dashboard.reports;

export const KINDS = ['week', 'month', 'quarter', 'custom'] as const;
export const FORMATS: { format: GivingReportFormat; label: string }[] = [
  { format: 'pdf', label: R.pdf },
  { format: 'xlsx', label: R.xlsx },
];

/**
 * Reports' period, role checks and downloads (Task 15, spec §6.5), shared by today's page and the
 * poster Reports (the Giving board's G5), moved out of reports-view.tsx unchanged: the period (a
 * custom one up to three years), who may see reports and which, and the PDF and Excel downloads.
 */
export function useGivingReports(
  organisation: GivingOrganisationDetail,
  {
    today: named,
    range = periodRange,
  }: {
    /** The Lagos day it is; the day the page was opened without it. */
    today?: string;
    /** What a week, a month and a quarter are. */
    range?: typeof periodRange;
  } = {},
) {
  const id = useId();
  const [opened] = useState(() => lagosToday());
  const today = named ?? opened;
  const [kind, setKind] = useState<PeriodKind>('month');
  const [custom, setCustom] = useState(() => range('month', today));
  const [draft, setDraft] = useState(custom);
  const [tooLong, setTooLong] = useState(false);
  const [status, setStatus] = useState('');
  const period = kind === 'custom' ? custom : range(kind, today);
  const pro = organisation.plan === 'pro';
  const allowed = givingMay(organisation.role, 'reports', { ownBranch: true });
  const branchAdmin = organisation.role === 'branch_admin';
  // Contacts in the Excel summary need export, as the CSV does (the API holds to it).
  const exports = givingMay(organisation.role, 'export', { ownBranch: true });
  const settles = ['owner', 'hq_admin', 'finance'].includes(organisation.role);
  const kinds = GIVING_REPORT_KINDS.filter(
    (report) =>
      (report !== 'branch' || branchesInForce(organisation)) &&
      (report !== 'settlement' || settles),
  );

  const showCustom = (event: FormEvent) => {
    event.preventDefault();
    const days = periodDays(draft.from, draft.to);
    if (days === 0) return;
    if (days > GIVING_PRO_RANGE_DAYS) {
      setTooLong(true);
      return;
    }
    setTooLong(false);
    setCustom(draft);
  };
  const choose = (option: PeriodKind) => {
    setTooLong(false);
    setKind(option);
  };
  const download = async (
    report: GivingReportKind,
    format: GivingReportFormat,
  ) => {
    setStatus(R.preparing);
    const result = await apiDownload(
      reportPath(organisation.id, report, format, period),
      `tipme-giving-${report}-${period.from}-to-${period.to}.${format}`,
    );
    setStatus(
      result.ok ? (exports ? R.downloaded : R.downloadedNoContact) : R.failed,
    );
  };

  return {
    id,
    today,
    kind,
    choose,
    draft,
    setDraft,
    tooLong,
    status,
    period,
    pro,
    allowed,
    branchAdmin,
    kinds,
    /** Today's "turn branches on" line: branches are off and this role could turn them on. */
    branchesOffLine:
      !branchesInForce(organisation) &&
      givingMay(organisation.role, 'manage_branches_admins'),
    showCustom,
    download,
  };
}
