import { useState } from 'react';
import {
  SHARE_OPTIONS_BPS,
  type BusinessDetail,
  type BusinessShareRow,
  type ShareBps,
} from '@tipme/contracts';
import { lagosDateOf, shareStartsAt } from '@tipme/domain';
import { useStaff } from '@/components/dashboard-poster/business/use-business-poster';
import {
  answerSuggestedShare,
  proposeShare,
  shareDate,
  shareProblem,
} from '@/lib/business/shares-api';
import { shareLine } from '@/lib/redesign-business';
import { Choices, Problem, Row, Tag } from '~/ui/parts';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Quiet } from '~/withdraw/parts';
import { usePull } from './again';
import type { PartProps } from './page';
import { Lead, Legend, ListPanel, PanelBones, Points } from './parts';
import { Flow, SheetActs, Step, useRun } from './sheets';

/** What each person keeps. A new split starts only if the person accepts it. */
export function BusinessShare({ business }: PartProps) {
  const t = useTheme();
  const { shares, reload } = useStaff(business);
  usePull(reload);
  const [open, setOpen] = useState<BusinessShareRow | null>(null);
  const close = () => setOpen(null);
  if (shares === undefined)
    return <PanelBones label="Loading shares of tips" heights={[44, 44]} />;
  if (!shares?.length)
    return (
      <Lead
        title={shares ? 'Nobody has joined yet' : 'Sharing isn’t open yet'}
        body={
          shares
            ? 'You can suggest a share once someone joins.'
            : 'Staff keep all their tips for now.'
        }
      />
    );
  const done = (words: string) => {
    close();
    say(words);
  };
  const props = open && { business, row: open, onDone: done };
  return (
    <>
      <ListPanel>
        {shares.map((row, i) => {
          const { text, tag } = shareLine(row, business.name, shareDate);
          return (
            <Row
              key={row.memberId}
              on="sheet"
              first={i === 0}
              title={row.shownName}
              small={text}
              end={
                tag && (
                  <Tag tone="wait" on="sheet">
                    {tag}
                  </Tag>
                )
              }
              chev
              onPress={() => setOpen(row)}
            />
          );
        })}
      </ListPanel>
      <Points
        color={t.ink}
        points={[
          'A share starts only if the person accepts.',
          'It’s taken after TipMe’s fee. Tips on their own page are never shared.',
          'You can ask each person once a month.',
        ]}
      />
      <Flow
        onClose={close}
        step={
          props &&
          (props.row.state !== 'pending' ? (
            <AskStep key={props.row.memberId} {...props} />
          ) : props.row.proposedBy === 'member' ? (
            <AnswerStep key={props.row.memberId} {...props} />
          ) : (
            <Step title={props.row.shownName}>
              <Quiet>
                {`${shareLine(props.row, business.name, shareDate).text}. You’ll see on that date if it applies.`}
              </Quiet>
              <SheetActs main="Done" onMain={close} />
            </Step>
          ))
        }
      />
    </>
  );
}

type StepProps = {
  business: BusinessDetail;
  row: BusinessShareRow;
  onDone: (words: string) => void;
};

function AskStep({ business, row, onDone }: StepProps) {
  const now = row.state === 'in_force' ? (row.businessPercent ?? 0) * 100 : 0;
  // Every split but the one they have.
  const splits = SHARE_OPTIONS_BPS.filter((bps) => bps !== now);
  const [bps, setBps] = useState<ShareBps>(splits[0]!);
  const { busy, problem, go } = useRun();
  const send = async () => {
    const result = await proposeShare(business.id, row.memberId, bps);
    if (!result.ok) return shareProblem(result.code);
    onDone('Sent. Nothing changes until they answer.');
  };
  return (
    <Step title={row.shownName} busy={busy}>
      <Quiet>{`Now: ${shareLine(row, business.name, shareDate).text}`}</Quiet>
      <Legend>They keep, you keep</Legend>
      <Choices
        label="They keep, you keep"
        options={splits.map((option) => ({
          id: String(option),
          label:
            option === 0
              ? 'Staff keep it all'
              : `${100 - option / 100}%, ${option / 100}%`,
        }))}
        value={String(bps)}
        onChange={(id) => {
          const next = splits.find((option) => String(option) === id);
          if (next !== undefined && !busy) setBps(next);
        }}
      />
      <Quiet small>
        {`If they accept, it starts on ${shareDate(lagosDateOf(shareStartsAt(new Date())))}.`}
      </Quiet>
      <Problem>{problem}</Problem>
      <SheetActs main="Ask them" busy={busy} onMain={() => void go(send)} />
    </Step>
  );
}

function AnswerStep({ business, row, onDone }: StepProps) {
  const { busy, problem, go } = useRun();
  const starts = row.startsOn ? shareDate(row.startsOn) : '';
  const takes = row.businessPercent ?? 0;
  const answer = (choice: 'accept' | 'decline') =>
    go(async () => {
      if (!row.agreementId) return;
      const result = await answerSuggestedShare(
        business.id,
        row.agreementId,
        choice,
      );
      if (!result.ok) return shareProblem(result.code);
      onDone(
        choice === 'decline'
          ? 'Nothing changes'
          : `Accepted${starts && `. It starts on ${starts}`}`,
      );
    });
  return (
    <Step title={`${row.shownName} suggests a split`} busy={busy}>
      <Quiet>
        {`They keep ${100 - takes}% and ${business.name} gets ${takes}%${starts && `, from ${starts}`}.`}
      </Quiet>
      <Problem>{problem}</Problem>
      <SheetActs
        main="Accept"
        other="Keep today’s split"
        busy={busy}
        onMain={() => void answer('accept')}
        onOther={() => void answer('decline')}
      />
    </Step>
  );
}
