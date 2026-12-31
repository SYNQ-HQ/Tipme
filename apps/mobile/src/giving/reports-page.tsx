import { useEffect, useEffectEvent, useState } from 'react';
import type { GivingReportFormat, GivingReportKind } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useGivingReports } from '@/app/dashboard/giving/reports/use-giving-reports';
import { useOnline } from '@/components/use-online';
import type { PeriodKind } from '@/lib/giving/dashboard-period';
import { givenRange, periodWords } from '@/lib/redesign-giving-given';
import { REPORT_WORDS } from '@/lib/redesign-giving-running';
import { PRESSED } from '~/account/form';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Alone, Notice } from '~/ui/parts';
import { Pull, PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { DateRows } from './date-rows';
import { useLagosToday } from './lagos-day';
import { inGiving, type InGiving } from './place';

const R = GIVING_COPY.dashboard.reports;
const LENGTHS: { id: PeriodKind; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: '3 months' },
  { id: 'custom', label: 'Choose dates' },
];
const FILES: { id: GivingReportFormat; label: string }[] = [
  { id: 'pdf', label: 'PDF' },
  { id: 'xlsx', label: 'Excel' },
];
/** What is in each, as short as a row is. */
const IN_IT: Record<GivingReportKind, string> = {
  summary: 'Totals, and every gift',
  category: 'What each one was given',
  branch: 'What each one was given',
  settlement: 'Given, fees, and each withdrawal',
};

/** Giving as PDF or Excel, to print or keep. Part of Giving Pro, which the app only names. */
export const Reports = inGiving(
  'Reports',
  (here) =>
    here.organisation.plan === 'pro' ? (
      <Files {...here} />
    ) : (
      <Screen title="Reports" small middle testID="giving-reports">
        <Alone
          icon="doc"
          title="Reports come with Giving Pro"
          body="Print or save your giving as PDF or Excel. You can still download your gifts from Gifts."
        />
      </Screen>
    ),
  { part: 'reports' },
);

function Files({ organisation }: InGiving) {
  const t = useTheme();
  const online = useOnline();
  const today = useLagosToday();
  const reports = useGivingReports(organisation, { today, range: givenRange });
  const { kind, draft, setDraft, tooLong, period, status } = reports;
  const dates = periodWords('custom', period, today).replace(/^on /, '');
  const [asked, setAsked] = useState<{
    report: GivingReportKind;
    dates: string;
  } | null>(null);
  const busy = status === R.preparing;
  // Dates picked are in force at once.
  const use = useEffectEvent(() => reports.showCustom(PRESSED));
  useEffect(() => {
    if (kind === 'custom') use();
  }, [kind, draft]);
  // The file itself opens the phone's own sheet: only a failure needs words, with the dates it was for.
  const failed = useEffectEvent(() =>
    say(
      `We couldn’t prepare the report for ${asked?.dates}. Please try again.`,
    ),
  );
  useEffect(() => {
    if (status === R.failed) failed();
  }, [status]);
  const under = [
    'Only gifts that were paid.',
    organisation.role === 'viewer'
      ? 'Your reports don’t show how to reach people.'
      : 'Names show only if people shared them.',
    reports.branchAdmin && 'Only the branch you look after.',
    reports.branchesOffLine &&
      'Turn on “People choose a branch” in Branches to get a report for each one.',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <Screen title="Reports" small testID="giving-reports">
      <Section>
        <PullRow
          title="Dates"
          value={dates}
          options={LENGTHS.map(({ id, label }) => ({
            label,
            on: kind === id,
            onPress: () => {
              // They start as what is on screen.
              if (id === 'custom') setDraft(period);
              reports.choose(id);
            },
          }))}
        />
      </Section>
      {kind === 'custom' && (
        <DateRows {...draft} today={today} onChange={setDraft} />
      )}
      {tooLong ? (
        <Notice body="Choose up to three years at a time." />
      ) : (
        <Section foot={under}>
          {reports.kinds.map((report) => {
            const { title } = REPORT_WORDS[report];
            const making = busy && asked?.report === report;
            return (
              <Pull
                key={report}
                groups={[
                  FILES.map(({ id, label }) => ({
                    label,
                    icon: 'doc' as const,
                    off: busy || !online,
                    onPress: () => {
                      setAsked({ report, dates });
                      void reports.download(report, id);
                    },
                  })),
                ]}
              >
                <ListRow
                  title={title}
                  small={IN_IT[report]}
                  label={`Download ${title}`}
                  role="button"
                  busy={making}
                  end={
                    making ? undefined : (
                      <Icon name="share" color={t.link} size={20} />
                    )
                  }
                />
              </Pull>
            );
          })}
        </Section>
      )}
    </Screen>
  );
}
