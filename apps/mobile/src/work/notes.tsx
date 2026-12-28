import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  BusinessNoteTag,
  NoteReport,
  WorkNoteView,
} from '@tipme/contracts';
import { reportMyNote } from '@/lib/business/notes-api';
import { tagLabel } from '@/lib/business/insights-api';
import { stageDay } from '@/lib/referral-dates';
import { Retry } from '~/business/parts';
import { FAILED, Flow, SheetActs, Step, useRun } from '~/business/sheets';
import { Quiet } from '~/withdraw/parts';
import { Bones, Card, Choices, Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const REASONS: { id: NoteReport['reason']; label: string }[] = [
  { id: 'abusive', label: 'Abusive or threatening' },
  { id: 'spam', label: 'Spam or advertising' },
  { id: 'other', label: 'Something else' },
];
export const noteDay = (date: string) => stageDay(`${date}T12:00:00Z`);

/** What customers wrote about this person at this place, newest first. */
export function WorkNotes({
  notes,
  onRetry,
  onReported,
}: {
  /** Undefined while they load; null when they didn't. */
  notes: readonly WorkNoteView[] | null | undefined;
  onRetry: () => void;
  onReported: () => void;
}) {
  const t = useTheme();
  const [reporting, setReporting] = useState<WorkNoteView | null>(null);
  return (
    <Card title="Notes about you">
      {notes === undefined ? (
        <Bones label="Loading your notes" heights={[44, 44]} />
      ) : notes === null ? (
        <Retry words="Your notes didn’t load." onRetry={onRetry} />
      ) : notes.length === 0 ? (
        <Txt color={t.cardQuiet}>
          None yet. They show here after someone tips you at this place.
        </Txt>
      ) : (
        notes.map((note, i) => (
          <Note
            key={note.tipId}
            first={i === 0}
            top={noteDay(note.date)}
            body={note.removed ? undefined : note.body}
            tags={note.removed ? [] : note.tags}
            under={
              note.removed
                ? 'TipMe removed this note.'
                : note.reported
                  ? `You reported this. ${note.business} can’t see it while TipMe looks.`
                  : undefined
            }
            report={
              note.canReport
                ? {
                    hint: `The note from ${noteDay(note.date)}`,
                    onPress: () => setReporting(note),
                  }
                : undefined
            }
          />
        ))
      )}
      <Flow
        onClose={() => setReporting(null)}
        step={
          reporting && (
            <ReportNote
              reader={reporting.business}
              send={(reason) => reportMyNote(reporting.tipId, reason)}
              onReported={() => {
                setReporting(null);
                onReported();
              }}
            />
          )
        }
      />
    </Card>
  );
}

/** One note: when (and about whom), the words, what stood out, and reporting it. */
export function Note({
  first,
  top,
  body,
  tags,
  under,
  report,
}: {
  first: boolean;
  top: string;
  body?: string;
  tags: readonly BusinessNoteTag[];
  under?: string;
  report?: { hint: string; onPress: () => void };
}) {
  const t = useTheme();
  return (
    <View
      style={[
        styles.note,
        first
          ? { paddingTop: 2 }
          : { borderTopWidth: 1, borderTopColor: t.cardLine },
      ]}
    >
      <Txt kind="tiny" color={t.cardQuiet}>
        {top}
      </Txt>
      {body && (
        <Txt kind="card" color={t.cardInk}>
          {body}
        </Txt>
      )}
      {tags.length > 0 && (
        <View
          accessible
          accessibilityLabel={`What stood out: ${tags.map(tagLabel).join(', ')}`}
          style={styles.tags}
        >
          {tags.map((tag) => (
            <View key={tag} style={styles.tag}>
              <Txt kind="label" weight={700} color={t.cardInk}>
                {tagLabel(tag)}
              </Txt>
            </View>
          ))}
        </View>
      )}
      {under && (
        <Txt kind="tiny" color={t.cardQuiet}>
          {under}
        </Txt>
      )}
      {report && (
        <Button
          label="Report"
          hint={report.hint}
          kind="card"
          small
          onPress={report.onPress}
          style={{ marginTop: 6 }}
        />
      )}
    </View>
  );
}

/** Why a note should be looked at. `reader`: the business that stops seeing it. */
export function ReportNote({
  reader,
  send,
  onReported,
}: {
  reader: string;
  send: (reason: NoteReport['reason']) => Promise<{ ok: boolean }>;
  onReported: () => void;
}) {
  const [reason, setReason] = useState<NoteReport['reason']>('abusive');
  const { busy, problem, go } = useRun();
  return (
    <Step title="What’s wrong with it?" busy={busy}>
      <Choices
        label="Reason"
        options={REASONS}
        value={reason}
        onChange={setReason}
      />
      <Quiet>
        {`${reader} stops seeing it at once, and TipMe looks at it privately.`}
      </Quiet>
      <Problem>{problem}</Problem>
      <SheetActs
        main="Send report"
        busy={busy}
        onMain={() =>
          void go(async () => {
            if (!(await send(reason)).ok) return FAILED;
            onReported();
          })
        }
      />
    </Step>
  );
}

const styles = StyleSheet.create({
  note: { gap: 5, paddingVertical: 14 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 3 },
  tag: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    backgroundColor: '#ffffff1c',
  },
});
