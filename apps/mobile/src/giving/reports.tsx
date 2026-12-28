import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useGivingReports } from '@/app/dashboard/giving/reports/use-giving-reports';
import { useOnline } from '@/components/use-online';
import type { PeriodKind } from '@/lib/giving/dashboard-period';
import { givenRange } from '@/lib/redesign-giving-given';
import { REPORT_WORDS, reportDates } from '@/lib/redesign-giving-running';
import { Chips, Panel, Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { DayField } from './choose';
import { useLagosToday } from './lagos-day';
import { Caption, PRESSED, Soft, WithPro } from './parts';

const R = GIVING_COPY.dashboard.reports;
const LENGTHS: { id: PeriodKind; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: '3 months' },
  { id: 'custom', label: 'Dates' },
];
const FILES = [
  ['pdf', 'PDF'],
  ['xlsx', 'Excel'],
] as const;

/** Giving as PDF or Excel, to print or keep. "3 months" is the last three, as in Given. */
export function GivingReports({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const t = useTheme();
  const online = useOnline();
  const today = useLagosToday();
  const reports = useGivingReports(organisation, { today, range: givenRange });
  const { kind, draft, setDraft, tooLong, period, status } = reports;
  const dates = reportDates(period);
  /** The dates the last file was for: over other dates, only a failure is said, with its own. */
  const [askedFor, setAskedFor] = useState('');
  const [asked, setAsked] = useState('');

  if (!reports.allowed || !reports.pro)
    return (
      <Screen title="Reports" testID="giving-reports">
        {reports.allowed ? (
          <WithPro
            organisation={organisation}
            title="Reports come with Giving Pro"
          >
            Print or save your giving as PDF or Excel, for your records and
            meetings. You can still download your gifts from Gifts.
          </WithPro>
        ) : (
          <Panel>
            <Soft>{R.noRole}</Soft>
          </Panel>
        )}
      </Screen>
    );

  const busy = status === R.preparing;
  const failed = status === R.failed;
  return (
    <Screen title="Reports" testID="giving-reports">
      <Chips
        label="How long"
        on="ground"
        bleed={16}
        options={LENGTHS}
        value={kind}
        onChange={reports.choose}
      />
      {kind === 'custom' && (
        <Panel style={styles.dates}>
          <DayField
            label="From"
            value={draft.from}
            max={today}
            onChange={(from) => setDraft({ ...draft, from })}
          />
          <DayField
            label="To"
            value={draft.to}
            min={draft.from}
            max={today}
            onChange={(to) => setDraft({ ...draft, to })}
          />
          <Button
            label="Use these"
            kind="purple"
            full
            disabled={draft.from > draft.to}
            onPress={() => reports.showCustom(PRESSED)}
            style={styles.use}
          />
          <Problem>
            {tooLong ? 'Choose up to three years at a time.' : null}
          </Problem>
        </Panel>
      )}
      <Panel title={dates}>
        {reports.branchAdmin && <Soft>Only the branch you look after.</Soft>}
        {reports.kinds.map((report, i) => {
          const { title, small } = REPORT_WORDS[report];
          return (
            <View
              key={report}
              style={[
                styles.report,
                i > 0 && { borderTopWidth: 1, borderTopColor: t.sheetLine },
              ]}
            >
              <Txt kind="strong" color={t.sheetInk}>
                {title}
              </Txt>
              <Txt kind="tiny" color={t.sheetQuiet}>
                {small}
              </Txt>
              <View style={styles.files}>
                {FILES.map(([format, words]) => (
                  <Button
                    key={format}
                    label={words}
                    hint={`Download ${title}`}
                    kind="quiet"
                    small
                    disabled={!online || (busy && asked !== report + format)}
                    busy={busy && asked === report + format}
                    onPress={() => {
                      setAskedFor(dates);
                      setAsked(report + format);
                      void reports.download(report, format);
                    }}
                  />
                ))}
              </View>
            </View>
          );
        })}
        <View accessibilityLiveRegion="polite">
          {(busy || (status !== '' && !failed && askedFor === dates)) && (
            <Soft>{busy ? R.preparing : 'Downloaded.'}</Soft>
          )}
        </View>
        <Problem>
          {!failed
            ? null
            : askedFor === dates
              ? R.failed
              : `We couldn’t prepare the report for ${askedFor}. Please try again.`}
        </Problem>
      </Panel>
      <Caption>
        {`Only gifts that were paid. ${
          organisation.role === 'viewer'
            ? 'Your reports don’t show how to reach people.'
            : 'A name or email is there only if the person chose to share it.'
        }`}
      </Caption>
      {reports.branchesOffLine && (
        <Caption>
          Turn on “People choose a branch” in Branches to get a report for each
          one.
        </Caption>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  dates: { paddingTop: 6 },
  use: { marginTop: 18 },
  report: { paddingVertical: 14, gap: 2 },
  files: { flexDirection: 'row', gap: 8, marginTop: 10 },
});
