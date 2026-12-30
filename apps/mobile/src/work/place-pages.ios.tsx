import { useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import {
  SHARE_OPTIONS_BPS,
  SHARE_REPORT_LIMIT,
  SHARE_REPORT_REASONS,
  type MyMembership,
  type MySharedTips,
  type NoteReport,
  type ShareAgreementView,
  type ShareBps,
  type ShareReportReason,
  type WorkNoteView,
} from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { codeUrl, printedLink } from '@/lib/business-sign';
import { saveShareAmounts, tagLabel } from '@/lib/business/insights-api';
import { leaveMembership, updateMembership } from '@/lib/business/members-api';
import { reportMyNote } from '@/lib/business/notes-api';
import {
  acceptShare,
  counterShare,
  declineShare,
  reportBusiness,
  shareDate,
  shareProblem,
} from '@/lib/business/shares-api';
import {
  noCodeWords,
  shareLines,
  shiftWords,
  takesTips,
} from '@/lib/redesign-work';
import { FAILED, useRun } from '~/business/sheets';
import { PlaceCode } from '~/business/sign-picture';
import { WEB_ORIGIN } from '~/native/config';
import {
  PICTURE_FAILED,
  PICTURE_SIDE,
  sendPicture,
  type ViewHandle,
} from '~/qr/files';
import { OutOfSight } from '~/qr/use-card';
import type { FlowPage } from '~/shell/flow';
import { useShell } from '~/shell/session';
import { askDiscard } from '~/studio/leaving';
import { Hold } from '~/ui/hold';
import {
  ListField,
  ListPick,
  ListRow,
  ListSwitch,
  Section,
  ValueRow,
} from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Beside } from './invitation-page';
import { useShift, type useWork } from './use-work';
import { NOTE_REASONS, noteDay } from './words';

export const placeName = ({ business, location }: MyMembership) =>
  `${business.name}, ${location.name}`;
/** "13 January": a split never starts as far off as another year's same day. */
const soon = (iso: string) => shareDate(iso).replace(/ \d+$/, '');

type Part =
  'share' | 'suggest' | 'seen' | 'badge' | 'notes' | 'report-note' | 'report';
type Seen = { name: string; photo: boolean; total: boolean };

/**
 * One place this person works: its list, and what is on it pages of its own. What is typed or picked on them is
 * kept here, so a page knows by its bar whether there is anything to save.
 */
export function usePlacePages({
  membership,
  work,
  onLeft,
}: {
  membership: MyMembership | null;
  work: ReturnType<typeof useWork>;
  /** They don't work there any more. */
  onLeft: () => void;
}) {
  const [parts, setParts] = useState<readonly Part[]>([]);
  const [seen, setSeen] = useState<Seen | null>(null);
  const [wrong, setWrong] = useState(false);
  const [split, setSplit] = useState<ShareBps | null>(null);
  const [why, setWhy] = useState<ShareReportReason>('pressure');
  const [more, setMore] = useState('');
  const [note, setNote] = useState<WorkNoteView | null>(null);
  const [reason, setReason] = useState<NoteReport['reason']>('abusive');
  const { busy, problem, setProblem, go } = useRun();
  const shift = useShift(membership);
  const at = parts.at(-1);

  const open = (part: Part) => {
    setProblem('');
    setParts((now) => [...now, part]);
  };
  const up = () => {
    setProblem('');
    setWrong(false);
    setParts((now) => now.slice(0, -1));
  };
  const home = (words: string) => {
    buzz.done();
    setProblem('');
    setParts([]);
    say(words);
    void work.reload();
  };
  const run = (job: () => Promise<string | void>) =>
    void go(async () => {
      const failed = await job();
      if (failed) buzz.refused();
      return failed;
    });

  const pages: FlowPage[] = [];
  const back = (): boolean => {
    if (parts.length === 0) return false;
    if (at === 'seen' && dirty) askDiscard(up);
    else if (!busy) up();
    return true;
  };
  const dirty =
    membership !== null &&
    seen !== null &&
    (seen.name !== membership.shownName ||
      seen.photo !== membership.showPhoto ||
      seen.total !== membership.shareAmounts);
  if (!membership) return { pages, back };

  const { memberId, business } = membership;
  const here = (work.shares ?? []).filter((one) => one.memberId === memberId);
  const asked = here.find((one) => one.state === 'proposed');
  const agreed = here.filter((one) => one.state !== 'proposed');
  const shared = work.shared.find((one) => one.memberId === memberId) ?? null;
  const notes =
    work.notes && work.notes.filter((one) => one.memberId === memberId);

  const answerShare = (
    step: () => Promise<{ ok: true } | { ok: false; code: string }>,
    done: string,
  ) =>
    run(async () => {
      const result = await step();
      if (!result.ok) return shareProblem(result.code);
      home(done);
    });
  const keep = () => {
    if (!seen) return;
    const shownName = seen.name.trim();
    setWrong(false);
    if (shownName === '' || Array.from(shownName).length > 30) {
      setWrong(true);
      return;
    }
    run(async () => {
      const result = await updateMembership(memberId, {
        shownName,
        showPhoto: seen.photo,
      });
      if (!result.ok) {
        if (!result.fields?.includes('shownName')) return FAILED;
        setWrong(true);
        return;
      }
      if (
        seen.total !== membership.shareAmounts &&
        !(await saveShareAmounts(memberId, seen.total)).ok
      )
        return FAILED;
      home('Saved');
    });
  };
  const leave = () =>
    Alert.alert(
      `Leave ${placeName(membership)}?`,
      'You stop showing there straight away. Your tips stay yours.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: () =>
            run(async () => {
              const result = await leaveMembership(memberId);
              // 404: already gone, which is what was asked for.
              if (!result.ok && result.status !== 404) return FAILED;
              home(`You left ${business.name}`);
              onLeft();
            }),
        },
      ],
    );

  pages.push({
    key: 'place',
    title: placeName(membership),
    small: true,
    held: busy && at === undefined,
    body: (
      <PlaceList
        membership={membership}
        reload={work.reload}
        shift={shift}
        ask={asked}
        agreed={agreed}
        shared={shared}
        sharing={Array.isArray(work.shares)}
        notes={notes}
        busy={busy && at === undefined}
        problem={at === undefined ? problem : ''}
        onOpen={(part) => {
          if (part === 'seen')
            setSeen({
              name: membership.shownName,
              photo: membership.showPhoto,
              total: membership.shareAmounts,
            });
          if (part === 'report') {
            setWhy('pressure');
            setMore('');
          }
          open(part);
        }}
        onLeave={leave}
      />
    ),
  });
  for (const part of parts) {
    const page = { key: part, small: true, held: busy && at === part };
    const wrongHere = at === part ? problem : '';
    if (part === 'share')
      pages.push({
        ...page,
        title: 'Share of tips',
        body: (
          <SharePage
            ask={asked?.proposedBy === 'business' ? asked : undefined}
            agreed={agreed}
            shared={shared}
            busy={page.held}
            problem={wrongHere}
            onAccept={(view) =>
              answerShare(
                () => acceptShare(view.agreementId),
                `Accepted. It starts on ${soon(view.startsOn)}`,
              )
            }
            onDecline={(view) =>
              answerShare(
                () => declineShare(view.agreementId),
                'Declined. Nothing changes',
              )
            }
            onSuggest={() => {
              setSplit(null);
              open('suggest');
            }}
          />
        ),
      });
    if (part === 'suggest' && asked) {
      // Every split but the one they asked for.
      const splits = SHARE_OPTIONS_BPS.filter(
        (bps) => bps !== (100 - asked.youKeepPercent) * 100,
      );
      const chosen = split ?? splits[0]!;
      pages.push({
        ...page,
        title: 'Suggest a split',
        body: (
          <Screen
            testID="work-suggest"
            foot={
              <Button
                full
                kind="purple"
                label="Send"
                busy={page.held}
                onPress={() =>
                  answerShare(
                    () => counterShare(asked.agreementId, chosen),
                    'Sent. Nothing changes until they answer.',
                  )
                }
              />
            }
          >
            <ListPick
              options={splits.map((bps) => ({
                id: String(bps),
                label:
                  bps === 0
                    ? 'You keep it all'
                    : `You keep ${100 - bps / 100}%`,
                small: bps === 0 ? undefined : `They keep ${bps / 100}%`,
                disabled: page.held,
              }))}
              value={String(chosen)}
              onChange={(id) =>
                setSplit(splits.find((bps) => String(bps) === id) ?? null)
              }
              foot={wrongHere || undefined}
            />
          </Screen>
        ),
      });
    }
    if (part === 'seen' && seen)
      pages.push({
        ...page,
        title: 'How customers see you',
        asks: dirty,
        acts: [
          {
            label: 'Save',
            main: true,
            disabled: !dirty || page.held,
            onPress: keep,
          },
        ],
        body: (
          <SeenPage
            seen={seen}
            onChange={(next) => {
              setWrong(false);
              setSeen({ ...seen, ...next });
            }}
            busy={page.held}
            wrong={wrong}
            problem={wrongHere}
          />
        ),
      });
    if (part === 'badge')
      pages.push({
        ...page,
        title: 'Your code there',
        body: <CodePage membership={membership} />,
      });
    if (part === 'notes')
      pages.push({
        ...page,
        title: 'Notes about you',
        body: (
          <NotesPage
            notes={notes}
            onRetry={work.reload}
            onReport={(one) => {
              setNote(one);
              setReason('abusive');
              open('report-note');
            }}
          />
        ),
      });
    if (part === 'report-note' && note)
      pages.push({
        ...page,
        title: 'Report note',
        body: (
          <ReportPage
            options={NOTE_REASONS}
            value={reason}
            onChange={setReason}
            foot={`${note.business} stops seeing it at once, and TipMe looks at it privately.`}
            busy={page.held}
            problem={wrongHere}
            onSend={() =>
              run(async () => {
                if (!(await reportMyNote(note.tipId, reason)).ok) return FAILED;
                buzz.done();
                say('Report sent. Thank you.');
                setParts((now) => now.slice(0, -1));
                await work.reload();
              })
            }
          />
        ),
      });
    if (part === 'report')
      pages.push({
        ...page,
        title: `Report ${business.name}`,
        body: (
          <ReportPage
            options={SHARE_REPORT_REASONS.map((id) => ({
              id,
              label: WHY[id],
            }))}
            value={why}
            onChange={setWhy}
            more={{ value: more, onChange: setMore }}
            foot="Only TipMe reads this. They aren’t told."
            busy={page.held}
            problem={wrongHere}
            onSend={() =>
              run(async () => {
                const body = more.trim();
                const result = await reportBusiness(memberId, {
                  reason: why,
                  ...(body ? { body } : {}),
                });
                if (!result.ok) return FAILED;
                home('Report sent. Thank you.');
              })
            }
          />
        ),
      });
  }
  return { pages, back };
}

const WHY: Record<ShareReportReason, string> = {
  pressure: 'I’m being pressured to share my tips',
  wrong_share: 'The share isn’t what we agreed',
  other: 'Something else',
};

/** What is agreed there, in a few words: the split that is coming, or the one in force. */
function shareValue(agreed: readonly ShareAgreementView[]): string {
  const next = agreed.find((one) => one.state !== 'in_force') ?? agreed[0];
  if (!next || (next.state === 'in_force' && next.youKeepPercent === 100))
    return 'You keep all';
  const kept = `You keep ${next.youKeepPercent}%`;
  return next.state === 'in_force'
    ? kept
    : `${kept} from ${soon(next.startsOn)}`;
}
const hasShared = (shared: MySharedTips | null) =>
  shared !== null && BigInt(shared.totalMinor) > 0n;

function PlaceList({
  membership,
  reload,
  shift,
  ask,
  agreed,
  shared,
  sharing,
  notes,
  busy,
  problem,
  onOpen,
  onLeave,
}: {
  membership: MyMembership;
  reload: () => Promise<void>;
  shift: ReturnType<typeof useShift>;
  ask: ShareAgreementView | undefined;
  agreed: readonly ShareAgreementView[];
  shared: MySharedTips | null;
  /** Sharing tips with a business is open. */
  sharing: boolean;
  notes: readonly WorkNoteView[] | null | undefined;
  busy: boolean;
  problem: string;
  onOpen: (part: Part) => void;
  onLeave: () => void;
}) {
  const online = useOnline();
  const { business, shownName } = membership;
  const stopped = shiftWords(membership, { on: false, since: null });
  const row = (title: string, part: Part, value?: string) => (
    <ListRow
      key={part}
      title={title}
      value={value}
      label={value ? `${title}, ${value}` : title}
      chev
      role="button"
      onPress={() => onOpen(part)}
    />
  );
  const share = shareValue(agreed);
  return (
    <Screen testID="work-place" reads={[{ reload }]}>
      {shift.on || takesTips(membership) ? (
        <Section foot={shift.problem || undefined} bad>
          <ListSwitch
            label="On shift"
            small={
              shift.on
                ? [
                    shift.since && `Since ${shift.since}`,
                    'Ends by itself after 14 hours',
                  ]
                    .filter(Boolean)
                    .join('. ')
                : 'Customers see people on shift first'
            }
            // What they pressed, until the server says otherwise.
            value={shift.busy ? !shift.on : shift.on}
            busy={shift.busy}
            disabled={!online}
            onChange={() => void shift.press()}
          />
        </Section>
      ) : (
        <Notice quiet icon="clock" title={stopped.title} body={stopped.small} />
      )}
      {ask && (
        <Section inset="icon">
          {ask.proposedBy === 'member' ? (
            <ListRow
              icon="clock"
              title={`You suggested keeping ${ask.youKeepPercent}%`}
              small={`Waiting for ${ask.businessName}. It would start on ${soon(ask.startsOn)}.`}
            />
          ) : (
            <ListRow
              icon="warn"
              title={`They ask to keep ${100 - ask.youKeepPercent}% of your tips`}
              small="Nothing changes unless you accept"
              label={`They ask to keep ${100 - ask.youKeepPercent}% of your tips. Nothing changes unless you accept`}
              chev
              role="button"
              onPress={() => onOpen('share')}
            />
          )}
        </Section>
      )}
      <Section>
        {[
          row('How customers see you', 'seen', shownName),
          row('Your code there', 'badge'),
          row(
            'Notes about you',
            'notes',
            notes?.length ? String(notes.length) : undefined,
          ),
          sharing &&
            (agreed.length > 0 || hasShared(shared) ? (
              row('Share of tips', 'share', share)
            ) : (
              <ValueRow key="share" label="Share of tips">
                {share}
              </ValueRow>
            )),
        ]}
      </Section>
      <Section
        foot={problem || (sharing ? 'Only TipMe sees a report.' : undefined)}
        bad={problem !== ''}
      >
        {[
          sharing && (
            <ListRow
              key="report"
              title={`Report ${business.name}`}
              role="button"
              onPress={() => onOpen('report')}
            />
          ),
          <ListRow
            key="leave"
            title="Leave"
            ink="bad"
            role="button"
            busy={busy}
            disabled={busy || !online}
            onPress={onLeave}
          />,
        ]}
      </Section>
    </Screen>
  );
}

/** What they ask, what is agreed, what was shared, and how a share works. */
function SharePage({
  ask,
  agreed,
  shared,
  busy,
  problem,
  onAccept,
  onDecline,
  onSuggest,
}: {
  ask: ShareAgreementView | undefined;
  agreed: readonly ShareAgreementView[];
  shared: MySharedTips | null;
  busy: boolean;
  problem: string;
  onAccept: (view: ShareAgreementView) => void;
  onDecline: (view: ShareAgreementView) => void;
  onSuggest: () => void;
}) {
  const t = useTheme();
  const some = agreed.length > 0 || hasShared(shared);
  return (
    <Screen
      testID="work-share"
      foot={
        ask && (
          <Beside>
            <Button
              full
              kind="quiet"
              label="Decline"
              disabled={busy}
              onPress={() => onDecline(ask)}
            />
            <Button
              full
              kind="purple"
              label="Accept"
              disabled={busy}
              onPress={() => onAccept(ask)}
            />
          </Beside>
        )
      }
    >
      {ask && (
        <>
          <Alone
            top
            title={`They ask to keep ${100 - ask.youKeepPercent}%`}
            body={`You’d keep ${ask.youKeepPercent}% of tips there from ${soon(ask.startsOn)}, after TipMe’s fee. If you say no, nothing changes and they aren’t told.`}
          />
          {problem ? <Notice body={problem} /> : null}
          <Section>
            <ListRow
              title="Suggest another split"
              chev
              role="button"
              disabled={busy}
              onPress={onSuggest}
            />
          </Section>
        </>
      )}
      {(some || !ask) && (
        <Section foot="A share only starts if you accept it. It’s taken after TipMe’s fee. Tips on your own page are never shared.">
          {[
            ...shareLines(agreed, shareDate).map((line) => (
              <ListRow key={line} title={line} />
            )),
            hasShared(shared) && shared && (
              <View key="shared" style={styles.said}>
                <Txt color={t.cardInk}>
                  You shared <Money minor={shared.monthMinor} />
                  {` this month, from ${shared.monthTips} ${shared.monthTips === 1 ? 'tip' : 'tips'}. `}
                  <Money minor={shared.totalMinor} /> in all.
                </Txt>
                <Txt kind="small" color={t.cardQuiet}>
                  If a tip is refunded, its share comes back to you.
                </Txt>
              </View>
            ),
          ]}
        </Section>
      )}
    </Screen>
  );
}

/** The name and photo customers see there, and the one thing the business can be shown. */
function SeenPage({
  seen,
  onChange,
  busy,
  wrong,
  problem,
}: {
  seen: Seen;
  onChange: (next: Partial<Seen>) => void;
  busy: boolean;
  wrong: boolean;
  problem: string;
}) {
  const { profile } = useShell();
  return (
    <Screen testID="work-seen">
      <Section
        foot={wrong ? 'Use 1 to 30 characters.' : problem || undefined}
        bad
      >
        <ListField
          label="Name"
          value={seen.name}
          autoComplete="off"
          autoCapitalize="words"
          editable={!busy}
          onChangeText={(name) => onChange({ name })}
        />
        <ListSwitch
          label="Show my photo"
          small={
            profile && !profile.avatarPath
              ? 'There is none on your page yet'
              : undefined
          }
          value={seen.photo}
          disabled={busy}
          onChange={(photo) => onChange({ photo })}
        />
      </Section>
      <Section foot="Your week’s total, once it has 3 tips. It includes past weeks.">
        <ListSwitch
          label="Show them my tip total"
          value={seen.total}
          disabled={busy}
          onChange={(total) => onChange({ total })}
        />
      </Section>
    </Screen>
  );
}

/** Their code there on its card, and that card as a picture. */
function CodePage({ membership }: { membership: MyMembership }) {
  const t = useTheme();
  const { staffCodePath: path, shownName, business, location } = membership;
  const url = useMemo(
    () => codeUrl(WEB_ORIGIN, path.includes('?') ? path : `${path}?src=qr`),
    [path],
  );
  const view = useRef<ViewHandle>(null);
  const [busy, setBusy] = useState(false);
  if (!takesTips(membership))
    return (
      <Screen middle testID="work-code">
        <Alone
          icon="clock"
          title="Not working yet"
          body={noCodeWords(membership)}
        />
      </Screen>
    );
  const share = async () => {
    if (busy) return;
    setBusy(true);
    const how = await sendPicture(view, {
      file: `tipme-${business.slug}-${location.slug}-badge.png`,
      save: false,
      link: url,
    });
    setBusy(false);
    if (how === 'failed') say(PICTURE_FAILED);
  };
  const card = (side: number, square = false) => (
    <View style={[styles.card, square ? null : styles.round]}>
      <Txt kind="lead" color={BRAND.white} center maxFontSizeMultiplier={1.3}>
        {`Tip ${shownName}`}
      </Txt>
      <View style={[styles.white, { borderRadius: side * 0.1 }]}>
        <PlaceCode
          text={url}
          side={side}
          label={`Your code at ${placeName(membership)}: QR code for ${printedLink(url)}`}
        />
      </View>
      <Txt weight={600} color={BRAND.white} center maxFontSizeMultiplier={1.3}>
        {placeName(membership)}
      </Txt>
    </View>
  );
  return (
    <Screen testID="work-code">
      {card(236)}
      <Button
        full
        kind="purple"
        label="Share"
        busy={busy}
        onPress={() => void share()}
      />
      <Txt kind="small" color={t.cardQuiet} center style={styles.under}>
        If you leave, it opens your own page.
      </Txt>
      <OutOfSight>
        <View ref={view} collapsable={false} style={{ width: PICTURE_SIDE }}>
          {card(PICTURE_SIDE * 0.7, true)}
        </View>
      </OutOfSight>
    </Screen>
  );
}

const INK = '#0b0b0b';
const QUIET = '#4a4456';

/** What customers wrote about them there, newest first. */
function NotesPage({
  notes,
  onRetry,
  onReport,
}: {
  /** Undefined while they load; null when they didn't. */
  notes: readonly WorkNoteView[] | null | undefined;
  onRetry: () => Promise<void>;
  onReport: (note: WorkNoteView) => void;
}) {
  if (!notes?.length)
    return (
      <Screen testID="work-notes" middle={notes !== undefined}>
        {notes === undefined ? (
          <Section>
            <RowBones rows={2} label="Loading your notes" />
          </Section>
        ) : notes === null ? (
          <LoadFailed
            title="Your notes didn’t load"
            body="Check your connection and try again."
            onRetry={onRetry}
          />
        ) : (
          <Alone
            icon="tips"
            title="No notes yet"
            body="They show here after someone tips you at this place."
          />
        )}
      </Screen>
    );
  return (
    <Screen testID="work-notes" reads={[{ reload: onRetry }]}>
      {notes.map((note) =>
        note.canReport ? (
          <Hold
            key={note.tipId}
            href="/dashboard/work"
            groups={[
              [
                {
                  label: 'Report note',
                  icon: 'flag',
                  bad: true,
                  onPress: () => onReport(note),
                },
              ],
            ]}
          >
            <Note note={note} onReport={() => onReport(note)} />
          </Hold>
        ) : (
          <Note key={note.tipId} note={note} />
        ),
      )}
      {notes.some((note) => note.canReport) && (
        <Foot>Touch and hold a note to report it.</Foot>
      )}
    </Screen>
  );
}
function Foot({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.cardQuiet} style={styles.foot}>
      {children}
    </Txt>
  );
}

function Note({
  note,
  onReport,
}: {
  note: WorkNoteView;
  onReport?: () => void;
}) {
  const t = useTheme();
  const day = noteDay(note.date);
  const tags = note.removed ? '' : note.tags.map(tagLabel).join(', ');
  const wrote = note.removed ? undefined : note.body;
  const main = note.removed ? 'TipMe removed this note.' : (wrote ?? tags);
  const under = wrote ? tags : '';
  const after = note.reported
    ? `You reported this. ${note.business} can’t see it while TipMe looks.`
    : '';
  return (
    <View
      accessible
      accessibilityLabel={[main, under, day, after].filter(Boolean).join(' ')}
      accessibilityActions={
        onReport ? [{ name: 'report', label: 'Report note' }] : undefined
      }
      onAccessibilityAction={onReport && (() => onReport())}
      style={[styles.note, { backgroundColor: t.lilac }]}
    >
      <Txt
        kind={wrote ? 'note' : 'body'}
        color={INK}
        style={wrote ? styles.wrote : null}
      >
        {main}
      </Txt>
      <View style={styles.noteFoot}>
        <Txt kind="small" color={QUIET} style={styles.fill}>
          {under}
        </Txt>
        <Txt kind="small" color={QUIET}>
          {day}
        </Txt>
      </View>
      {after ? (
        <Txt kind="small" color={QUIET}>
          {after}
        </Txt>
      ) : null}
    </View>
  );
}

/** Why, a word more if there is one, and sending it. */
function ReportPage<T extends string>({
  options,
  value,
  onChange,
  more,
  foot,
  busy,
  problem,
  onSend,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  more?: { value: string; onChange: (next: string) => void };
  foot: string;
  busy: boolean;
  problem: string;
  onSend: () => void;
}) {
  return (
    <Screen
      testID="work-report"
      foot={
        <Button
          full
          kind="purple"
          label="Send report"
          busy={busy}
          onPress={onSend}
        />
      }
    >
      <ListPick
        options={options.map((one) => ({ ...one, disabled: busy }))}
        value={value}
        onChange={onChange}
        foot={more ? undefined : foot}
      />
      {more && (
        <Section foot={foot}>
          <ListField
            label="Tell us more, if you like"
            hideLabel
            multiline
            placeholder="Tell us more, if you like"
            value={more.value}
            maxLength={SHARE_REPORT_LIMIT}
            room={SHARE_REPORT_LIMIT - more.value.length}
            editable={!busy}
            onChangeText={more.onChange}
          />
        </Section>
      )}
      {problem ? <Notice body={problem} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  said: { gap: 4, paddingHorizontal: 16, paddingVertical: 14 },
  card: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 24,
    paddingHorizontal: 20,
    backgroundColor: BRAND.purple,
  },
  round: {
    marginBottom: 16,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  // The white around it is part of the code: without it a camera can't find its edges on purple.
  white: { padding: 12, backgroundColor: '#ffffff', borderCurve: 'continuous' },
  under: { marginTop: 14 },
  foot: { paddingHorizontal: 16 },
  note: {
    gap: 10,
    marginBottom: 12,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  wrote: { fontSize: 20, lineHeight: 26, letterSpacing: -0.4 },
  noteFoot: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fill: { flex: 1 },
});
