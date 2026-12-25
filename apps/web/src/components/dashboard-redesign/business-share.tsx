'use client';
import { useState } from 'react';
import {
  SHARE_OPTIONS_BPS,
  type BusinessDetail,
  type BusinessShareRow,
  type ShareBps,
} from '@tipme/contracts';
import { lagosDateOf, shareStartsAt } from '@tipme/domain';
import {
  answerSuggestedShare,
  proposeShare,
  shareDate,
  shareProblem,
} from '@/lib/business/shares-api';
import { shareLine } from '@/lib/redesign-business';
import { Bone } from './parts';
import { Main, Problem, Quiet, SetRow, SetSheet } from './settings-parts';

/** What each person keeps. A new split starts only if the person accepts it. */
export function BusinessShare({
  business,
  shares,
  say,
}: {
  business: BusinessDetail;
  /** Undefined while they load; null while sharing tips isn't open. */
  shares: BusinessShareRow[] | null | undefined;
  say: (words: string) => void;
}) {
  const [open, setOpen] = useState<BusinessShareRow | null>(null);
  const close = () => setOpen(null);
  if (shares === undefined)
    return (
      <div role="status" className="dr-panel dr-bones">
        <span className="sr-only">Loading shares of tips</span>
        <Bone height={44} />
        <Bone height={44} />
      </div>
    );
  if (!shares?.length)
    return (
      <section className="dr-card">
        <p className="dr-lead">
          {shares ? 'Nobody has joined yet' : 'Sharing isn’t open yet'}
        </p>
        <p className="dr-quiet">
          {shares
            ? 'You can suggest a share once someone joins.'
            : 'Staff keep all their tips for now.'}
        </p>
      </section>
    );
  const done = (words: string) => {
    close();
    say(words);
  };
  const suggested = open?.state === 'pending' && open.proposedBy === 'member';
  return (
    <div className="dr-setcol">
      <section className="dr-panel dr-setlist" aria-label="Each person’s share">
        {shares.map((row) => {
          const { text, tag } = shareLine(row, business.name, shareDate);
          return (
            <SetRow
              key={row.memberId}
              title={row.shownName}
              now={text}
              after={tag && <span className="dr-tag dr-tag--wait">{tag}</span>}
              onClick={() => setOpen(row)}
            />
          );
        })}
      </section>
      <ul className="dr-points dr-biz__points">
        <li>A share starts only if the person accepts.</li>
        <li>
          It’s taken after TipMe’s fee. Tips on their own page are never shared.
        </li>
        <li>You can ask each person once a month.</li>
      </ul>
      {open &&
        (suggested ? (
          <AnswerSheet
            business={business}
            row={open}
            onClose={close}
            onDone={done}
          />
        ) : open.state === 'pending' ? (
          <SetSheet title={open.shownName} onClose={close}>
            <p className="dr-soft">
              {shareLine(open, business.name, shareDate).text}. You’ll see on
              that date if it applies.
            </p>
            <Main type="button" onClick={close}>
              Done
            </Main>
          </SetSheet>
        ) : (
          <AskSheet
            business={business}
            row={open}
            onClose={close}
            onDone={done}
          />
        ))}
    </div>
  );
}

type SheetProps = {
  business: BusinessDetail;
  row: BusinessShareRow;
  onClose: () => void;
  onDone: (words: string) => void;
};

function AskSheet({ business, row, onClose, onDone }: SheetProps) {
  const now = row.state === 'in_force' ? (row.businessPercent ?? 0) * 100 : 0;
  // Every split but the one they have.
  const splits = SHARE_OPTIONS_BPS.filter((bps) => bps !== now);
  const [bps, setBps] = useState<ShareBps>(splits[0]!);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await proposeShare(business.id, row.memberId, bps);
    setBusy(false);
    if (result.ok) onDone('Sent. Nothing changes until they answer.');
    else setProblem(shareProblem(result.code));
  };
  return (
    <SetSheet title={row.shownName} busy={busy} onClose={onClose}>
      <p className="dr-soft">
        Now: {shareLine(row, business.name, shareDate).text}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <fieldset className="dr-choices">
          <legend>They keep, you keep</legend>
          {splits.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="split"
                checked={bps === option}
                onChange={() => setBps(option)}
              />
              {option === 0
                ? 'Staff keep it all'
                : `${100 - option / 100}%, ${option / 100}%`}
            </label>
          ))}
        </fieldset>
        <p className="dr-hint">
          If they accept, it starts on{' '}
          {shareDate(lagosDateOf(shareStartsAt(new Date())))}.
        </p>
        <Problem text={problem} />
        <Main busy={busy}>Ask them</Main>
      </form>
    </SetSheet>
  );
}

function AnswerSheet({ business, row, onClose, onDone }: SheetProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const starts = row.startsOn ? shareDate(row.startsOn) : '';
  const takes = row.businessPercent ?? 0;
  const answer = async (choice: 'accept' | 'decline') => {
    if (busy || !row.agreementId) return;
    setBusy(true);
    setProblem('');
    const result = await answerSuggestedShare(
      business.id,
      row.agreementId,
      choice,
    );
    setBusy(false);
    if (!result.ok) return setProblem(shareProblem(result.code));
    onDone(
      choice === 'decline'
        ? 'Nothing changes'
        : `Accepted${starts && `. It starts on ${starts}`}`,
    );
  };
  return (
    <SetSheet
      title={`${row.shownName} suggests a split`}
      busy={busy}
      onClose={onClose}
    >
      <p className="dr-soft">
        They keep {100 - takes}% and {business.name} gets {takes}%
        {starts && `, from ${starts}`}.
      </p>
      <Problem text={problem} />
      <Main type="button" busy={busy} onClick={() => void answer('accept')}>
        Accept
      </Main>
      <Quiet disabled={busy} onClick={() => void answer('decline')}>
        Keep today’s split
      </Quiet>
    </SetSheet>
  );
}
