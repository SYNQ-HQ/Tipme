import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import type { StudioIssue } from '@tipme/contracts';
import {
  numberFindings,
  showWords,
  type NumberedFinding,
} from '@/app/dashboard/studio/check-spots';
import {
  fixesInput,
  fixesLinks,
  fixesNow,
  passingWords,
} from '@/app/dashboard/studio/studio-editor-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { PRO } from '@/lib/dashboard-nav';
import { passingLine } from '@/lib/redesign-studio';
import { Icon } from '~/ui/icon';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Head, Hint, Sub, Thumb } from './bits';

export type OnInput = (issue: StudioIssue, fixId: string) => void;

export const issueKey = (issue: StudioIssue) =>
  `${issue.rule}:${issue.at.row}:${issue.at.block ?? ''}`;

/** One finding's buttons: what fixes it at once, what needs the person, and the way to Pro. */
export function Fixes({
  issue,
  onNow,
  onInput,
}: {
  issue: StudioIssue;
  onNow: (fixId: string, label: string) => void;
  onInput: OnInput;
}) {
  const now = fixesNow(issue);
  return (
    <>
      {now.map((f) => (
        <Button
          key={f.id}
          small
          label={f.label}
          onPress={() => onNow(f.id, f.label)}
        />
      ))}
      {fixesInput(issue).map((f, i) => (
        <Button
          key={f.id}
          small
          kind={i === 0 && now.length === 0 ? 'black' : 'quiet'}
          label={f.label}
          onPress={() => onInput(issue, f.id)}
        />
      ))}
      {fixesLinks(issue).map((f) => (
        <Button key={f.id} small kind="quiet" label={f.label} href={PRO} />
      ))}
    </>
  );
}

/** One line of what was found: its spot on the preview, the words, and what to press. */
export function Finding({
  words,
  detail,
  spot,
  children,
}: {
  words: string;
  detail?: string | undefined;
  spot?: ReactNode;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={[styles.finding, { borderTopColor: t.sheetLine }]}>
      <View style={styles.said}>
        {spot}
        <View accessible style={styles.words}>
          <Txt kind="strong" color={t.sheetInk}>
            {words}
          </Txt>
          {detail && (
            <Txt kind="small" color={t.sheetQuiet}>
              {detail}
            </Txt>
          )}
        </View>
      </View>
      <View style={styles.acts}>{children}</View>
    </View>
  );
}

/** Check: what to fix before publishing, what is good to know, and what passes. */
export function Check({
  editor,
  onInput,
  onAddPhoto,
  toTop,
}: {
  editor: StudioEditorModel;
  onInput: OnInput;
  onAddPhoto: () => void;
  /** Up to the preview, where a spot is shown. */
  toTop: () => void;
}) {
  const t = useTheme();
  const { studio, draft, count, shown } = editor;
  const { check } = studio;
  // The preview's answer to "Show me", until something else happens. Only "not yet" needs drawing.
  const [past, setPast] = useState(shown?.round ?? 0);
  const answer =
    shown && shown.round > past ? showWords(shown.n, shown.found) : '';
  const round = shown?.round;
  useEffect(() => {
    if (answer) AccessibilityInfo.announceForAccessibility(answer);
  }, [answer, round]);
  const numbered = numberFindings(check, draft);
  const passing = passingWords(check).map(passingLine);
  const spot = (found: NumberedFinding | null | undefined) =>
    found && (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.spot}
      >
        <View style={styles.number}>
          <Txt
            kind="label"
            weight={700}
            color="#3d2600"
            maxFontSizeMultiplier={1.3}
          >
            {found.n}
          </Txt>
        </View>
        {found.thumb && (
          <Thumb imageId={found.thumb} images={studio.images} size={44} />
        )}
      </View>
    );
  const showMe = (found: NumberedFinding | null | undefined) =>
    found && (
      <Button
        small
        kind="quiet"
        label="Show me"
        hint={`Shows spot ${found.n} on the preview`}
        onPress={() => {
          editor.showSpot(found.spot);
          toTop();
        }}
      />
    );
  return (
    <>
      <Head>
        {count ? `${count} to fix before you publish` : 'Everything looks good'}
      </Head>
      <Hint>These run on every change.</Hint>
      {answer !== '' && shown?.found === 'none' && <Hint>{answer}</Hint>}
      {check.issues.map((issue, k) => (
        <Finding
          key={issueKey(issue)}
          words={issue.message}
          detail={issue.detail}
          spot={spot(numbered.issues[k])}
        >
          <Fixes
            issue={issue}
            onNow={(fixId, label) => {
              studio.fix(issue, fixId);
              setPast(round ?? 0);
              AccessibilityInfo.announceForAccessibility(
                `Done: ${label.toLowerCase()}.`,
              );
            }}
            onInput={onInput}
          />
          {showMe(numbered.issues[k])}
        </Finding>
      ))}
      {check.notices.length > 0 && (
        <>
          <Sub>Good to know</Sub>
          {check.notices.map((notice, k) => (
            <Finding
              key={notice.message}
              words={notice.message}
              spot={spot(numbered.notices[k])}
            >
              {notice.rule === 'cover-photo' ? (
                <Button
                  small
                  kind="quiet"
                  label="Add a photo"
                  onPress={onAddPhoto}
                />
              ) : (
                showMe(numbered.notices[k])
              )}
            </Finding>
          ))}
        </>
      )}
      {passing.length > 0 && (
        <>
          <Sub>{count ? 'Passing' : 'What we checked'}</Sub>
          <View style={styles.passing}>
            {passing.map((words) => (
              <View key={words} accessible style={styles.pass}>
                <Icon
                  name="check"
                  width={3}
                  color={t.look === 'dark' ? '#7be0a5' : '#177245'}
                />
                <Txt weight={600} color={t.sheetInk} style={styles.words}>
                  {words}
                </Txt>
              </View>
            ))}
          </View>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  finding: { gap: 8, paddingVertical: 12, borderTopWidth: 1, marginTop: 4 },
  said: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { flex: 1, minWidth: 0 },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  spot: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  number: {
    minWidth: 26,
    minHeight: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffd48a',
  },
  passing: { marginTop: 8 },
  pass: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 7,
  },
});
