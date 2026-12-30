import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NoteReport } from '@tipme/contracts';
import { reportBusinessNote } from '@/lib/business/insights-api';
import { Hold } from '~/ui/hold';
import { ListPick, Section } from '~/ui/list';
import { Alone, Bone, LoadFailed } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { NOTE_REASONS } from '~/work/words';
import { CustomerNote } from './note-card';
import { inBusiness, type InBusiness } from './place';
import { FAILED, useRun } from './sheets';
import { notesOf } from './use-week';

const REPORT = '/dashboard/business/report';

/** What customers wrote this week, the newest first. */
export const Customers = inBusiness('From customers', Said);

function Said({ business, week }: InBusiness) {
  const router = useRouter();
  const notes = week.read && notesOf(business, week.read);
  const failed = week.read === null || notes === null;
  return (
    <Screen
      title="From customers"
      small
      testID="business-customers"
      reads={[week]}
      middle={notes?.length === 0}
    >
      {week.read === undefined ? (
        <View accessible accessibilityLabel="Loading notes" style={styles.list}>
          <Bone height={86} />
          <Bone height={86} />
        </View>
      ) : failed ? (
        <LoadFailed onRetry={week.reload} />
      ) : notes?.length === 0 ? (
        <Alone
          icon="tips"
          title="No notes this week"
          body="What customers write about your team shows here."
        />
      ) : (
        <Section foot="Touch and hold a note to report it." bare>
          <View style={styles.list}>
            {notes?.map((note) => {
              const report = `${REPORT}?${new URLSearchParams({ note: note.tipId })}`;
              if (note.reported)
                return <CustomerNote key={note.tipId} note={note} />;
              const open = () => router.push(report as never);
              return (
                <Hold
                  key={note.tipId}
                  href={report}
                  groups={[
                    [
                      {
                        label: 'Report note',
                        icon: 'flag',
                        bad: true,
                        onPress: open,
                      },
                    ],
                  ]}
                >
                  <CustomerNote note={note} onReport={open} />
                </Hold>
              );
            })}
          </View>
        </Section>
      )}
    </Screen>
  );
}

/** What is wrong with a note about someone at the business. */
export const ReportCustomerNote = inBusiness('Report note', Report);

function Report({ business, week }: InBusiness) {
  const { note } = useLocalSearchParams<{ note?: string }>();
  const navigation = useNavigation();
  const [reason, setReason] = useState<NoteReport['reason']>('abusive');
  const { busy, problem, go } = useRun();
  const send = () =>
    void go(async () => {
      const result = await reportBusinessNote(business.id, note ?? '', reason);
      if (!result.ok) {
        buzz.refused();
        return FAILED;
      }
      buzz.done();
      say('Report sent. Thank you.');
      navigation.getParent()?.goBack();
      void week.reload();
    });
  return (
    <Screen
      title="Report note"
      small
      held={busy}
      testID="business-report-note"
      foot={
        <Button
          full
          kind="purple"
          label="Send report"
          busy={busy}
          onPress={send}
        />
      }
    >
      <ListPick
        options={NOTE_REASONS.map((one) => ({ ...one, disabled: busy }))}
        value={reason}
        onChange={setReason}
        foot={
          problem ||
          'TipMe looks at it privately. The person who wrote it isn’t told.'
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: 12 } });
