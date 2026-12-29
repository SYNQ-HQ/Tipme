import { useContext, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  MyMembership,
  MySharedTips,
  ShareAgreementView,
  WorkNoteView,
} from '@tipme/contracts';
import { useAccount } from '@/components/account/account-context';
import { RecipientContext } from '@/components/account/recipient-context';
import { useOnline } from '@/components/use-online';
import { API_ORIGIN, businessLogoSource, hasAvatar } from '@/lib/avatar-source';
import { saveShareAmounts } from '@/lib/business/insights-api';
import { shareDate } from '@/lib/business/shares-api';
import {
  setOwnShift,
  shiftClock,
  shiftProblem,
} from '@/lib/business/shifts-api';
import {
  noCodeWords,
  shareLines,
  shiftWords,
  shownLine,
  takesTips,
} from '@/lib/redesign-work';
import { ListPanel } from '~/business/parts';
import { Flow } from '~/business/sheets';
import { StaffBadge } from '~/business/sign-picture';
import { Logo } from '~/ui/avatar';
import { Card, Panel, Problem, Row, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Quiet, useReadOut } from '~/withdraw/parts';
import { WorkNotes } from './notes';
import { ShareProposal, ShareStep } from './share';
import { LeaveStep, ReportStep, ShownStep } from './sheets';

type Open = 'shown' | 'share' | 'report' | 'leave';

/** Whose place this is, over everything about it. */
export function PlaceTop({
  membership: { memberId, business, location },
}: {
  membership: MyMembership;
}) {
  const t = useTheme();
  const { roles } = useAccount();
  const logo = businessLogoSource(
    roles?.works.find((work) => work.memberId === memberId)?.logoPath,
    API_ORIGIN,
  );
  return (
    <View style={styles.top}>
      <Logo name={business.name} src={logo} size={48} onGround />
      <View style={styles.fill}>
        <Txt kind="title" color={t.ink} accessibilityRole="header">
          {business.name}
        </Txt>
        <Txt kind="small" weight={600} color={t.ink}>
          {location.name}
        </Txt>
      </View>
    </View>
  );
}

/** One place this person works: the shift first, then their code and choices there. */
export function WorkPlace({
  membership,
  notes,
  shares,
  shared,
  reload,
}: {
  membership: MyMembership;
  notes: readonly WorkNoteView[] | null | undefined;
  /** Null while sharing tips with a business isn't open. */
  shares: readonly ShareAgreementView[] | null | undefined;
  shared: readonly MySharedTips[];
  reload: () => void;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const hasPhoto = hasAvatar(useContext(RecipientContext)?.profile.avatarPath);
  const { memberId, business, location } = membership;
  const here = (shares ?? []).filter((view) => view.memberId === memberId);
  const proposal = here.find((view) => view.state === 'proposed');
  const agreed = here.filter((view) => view.state !== 'proposed');
  const close = () => setOpen(null);
  const done = (words: string) => {
    close();
    say(words);
    reload();
  };
  return (
    <>
      {proposal && <ShareProposal view={proposal} onChanged={reload} />}
      <Shift membership={membership} />
      <ListPanel>
        <Row
          on="sheet"
          first
          title="How customers see you"
          small={shownLine(membership, hasPhoto)}
          onPress={() => setOpen('shown')}
        />
        <ShowTotal membership={membership} />
        {shares && (
          <>
            <Row
              on="sheet"
              title="Share of tips"
              small={shareLines(agreed, shareDate).join('. ')}
              onPress={() => setOpen('share')}
            />
            <Row
              on="sheet"
              title={`Report ${business.name}`}
              small="Only TipMe sees it"
              onPress={() => setOpen('report')}
            />
          </>
        )}
        <Row
          on="sheet"
          title={`Leave ${location.name}`}
          small="Your tips and balance stay yours"
          onPress={() => setOpen('leave')}
        />
      </ListPanel>
      <Badge membership={membership} />
      <WorkNotes
        notes={notes && notes.filter((note) => note.memberId === memberId)}
        onRetry={reload}
        onReported={() => {
          say('Report sent. Thank you.');
          reload();
        }}
      />
      <Flow
        onClose={close}
        step={
          open === 'shown' ? (
            <ShownStep membership={membership} onDone={done} />
          ) : open === 'share' ? (
            <ShareStep
              agreed={agreed}
              shared={shared.find((row) => row.memberId === memberId) ?? null}
            />
          ) : open === 'report' ? (
            <ReportStep membership={membership} onDone={done} />
          ) : (
            open === 'leave' && (
              <LeaveStep
                membership={membership}
                onClose={close}
                onDone={done}
              />
            )
          )
        }
      />
    </>
  );
}

function Shift({ membership }: { membership: MyMembership }) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // This press's answer, until the page reads the membership again (a manager may end a shift too).
  const [answer, setAnswer] = useState<{
    of: MyMembership;
    on: boolean;
    startedAt: string | null;
  } | null>(null);
  const now =
    answer?.of === membership
      ? answer
      : {
          on: membership.onShift,
          startedAt: membership.shiftStartedAt ?? null,
        };
  const words = shiftWords(membership, {
    on: now.on,
    since: now.startedAt && shiftClock(now.startedAt),
  });
  useReadOut(answer ? words.title : '');
  const press = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await setOwnShift(membership.memberId, !now.on);
    setBusy(false);
    if (result.ok)
      setAnswer({
        of: membership,
        on: result.data.onShift,
        startedAt: result.data.startedAt ?? null,
      });
    else setProblem(shiftProblem(result));
  };
  return (
    <Panel title={words.title} testID="work-shift">
      <Quiet>{words.small}</Quiet>
      {(now.on || takesTips(membership)) && (
        <Button
          full
          kind={now.on ? 'quiet' : 'purple'}
          label={now.on ? 'I’m done for today' : 'Start my shift'}
          busy={busy}
          disabled={!online}
          onPress={() => void press()}
          style={{ marginTop: 14 }}
        />
      )}
      <Problem>{problem}</Problem>
    </Panel>
  );
}

/** The business sees counts only, unless the person shows it their week's total. */
function ShowTotal({ membership }: { membership: MyMembership }) {
  const [on, setOn] = useState(membership.shareAmounts);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const change = async (next: boolean) => {
    if (busy) return;
    // Shown at once; put back if the save fails.
    setOn(next);
    setBusy(true);
    setFailed(false);
    const result = await saveShareAmounts(membership.memberId, next);
    setBusy(false);
    if (result.ok) {
      setOn(result.data.shareAmounts);
      say('Saved');
    } else {
      setOn(!next);
      setFailed(true);
    }
  };
  return (
    <>
      <SwitchRow
        on="sheet"
        label="Show them my tip total"
        small="Your week’s total, in weeks with 3 tips or more. It includes past weeks."
        value={on}
        busy={busy}
        onChange={(next) => void change(next)}
      />
      <Problem>
        {failed ? 'We couldn’t save that. Please try again.' : ''}
      </Problem>
    </>
  );
}

/** This person's badge there, opening their tip page there. */
function Badge({ membership }: { membership: MyMembership }) {
  const t = useTheme();
  const { business, location, shownName, staffCodePath } = membership;
  return (
    <Card title="Your code here">
      {takesTips(membership) ? (
        <StaffBadge
          path={staffCodePath}
          name={shownName}
          business={business.name}
          label={`Your badge at ${business.name}`}
          fileName={`tipme-${business.slug}-${location.slug}-badge.png`}
          on="card"
        >
          <Txt color={t.cardQuiet} style={{ marginTop: 12 }}>
            {`Opens your tip page at ${business.name}. If you leave, it opens your own page.`}
          </Txt>
        </StaffBadge>
      ) : (
        <Txt color={t.cardQuiet}>{noCodeWords(membership)}</Txt>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  fill: { flex: 1, minWidth: 0 },
});
