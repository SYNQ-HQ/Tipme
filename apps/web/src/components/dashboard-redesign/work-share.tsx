'use client';
import { useState } from 'react';
import {
  SHARE_OPTIONS_BPS,
  type MySharedTips,
  type ShareAgreementView,
  type ShareBps,
} from '@tipme/contracts';
import {
  acceptShare,
  counterShare,
  declineShare,
  shareDate,
  shareProblem,
} from '@/lib/business/shares-api';
import { shareLines } from '@/lib/redesign-work';
import { Money } from './parts';
import { Main, Problem, SetSheet } from './settings-parts';

type Answer = { ok: true } | { ok: false; code: string };

/** The business asks for a share of the tips there. Nothing changes unless the person says yes. */
export function ShareProposal({
  view,
  say,
  onChanged,
}: {
  view: ShareAgreementView;
  say: (words: string) => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [suggesting, setSuggesting] = useState(false);
  const takes = 100 - view.youKeepPercent;
  const starts = shareDate(view.startsOn);
  const run = async (step: () => Promise<Answer>, done: string) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await step();
    setBusy(false);
    if (!result.ok) return setProblem(shareProblem(result.code));
    setSuggesting(false);
    say(done);
    onChanged();
  };
  if (view.proposedBy === 'member')
    return (
      <section className="dr-panel">
        <h2>You suggested keeping {view.youKeepPercent}%</h2>
        <p className="dr-soft">
          It would start on {starts}. Waiting for {view.businessName}.
        </p>
      </section>
    );
  return (
    <section
      className="dr-panel"
      aria-label={`A share of tips: ${view.businessName}`}
    >
      <h2>
        {view.businessName} asks to keep {takes}% of your tips there
      </h2>
      <p className="dr-soft">
        From {starts} you would keep {view.youKeepPercent}% of what you receive
        there, after TipMe’s fee. If you decline, nothing changes and they
        aren’t told.
      </p>
      <Problem text={suggesting ? '' : problem} />
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--purple"
          aria-busy={busy}
          onClick={() =>
            void run(
              () => acceptShare(view.agreementId),
              `Accepted. It starts on ${starts}`,
            )
          }
        >
          Accept
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet"
          aria-busy={busy}
          onClick={() =>
            void run(
              () => declineShare(view.agreementId),
              'Declined. Nothing changes',
            )
          }
        >
          Decline
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet"
          onClick={() => setSuggesting(true)}
        >
          Suggest another split
        </button>
      </div>
      {suggesting && (
        <Suggest
          view={view}
          busy={busy}
          problem={problem}
          onClose={() => setSuggesting(false)}
          onSend={(bps) =>
            void run(
              () => counterShare(view.agreementId, bps),
              'Sent. Nothing changes until they answer.',
            )
          }
        />
      )}
    </section>
  );
}

function Suggest({
  view,
  busy,
  problem,
  onClose,
  onSend,
}: {
  view: ShareAgreementView;
  busy: boolean;
  problem: string;
  onClose: () => void;
  onSend: (bps: ShareBps) => void;
}) {
  // Every split but the one they asked for.
  const splits = SHARE_OPTIONS_BPS.filter(
    (bps) => bps !== (100 - view.youKeepPercent) * 100,
  );
  const [bps, setBps] = useState<ShareBps>(splits[0]!);
  return (
    <SetSheet title="Suggest another split" busy={busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSend(bps);
        }}
      >
        <fieldset className="dr-choices">
          <legend>You keep, they keep</legend>
          {splits.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="split"
                checked={bps === option}
                onChange={() => setBps(option)}
              />
              {100 - option / 100}%, {option / 100}%
            </label>
          ))}
        </fieldset>
        <Problem text={problem} />
        <Main busy={busy}>Send to {view.businessName}</Main>
      </form>
    </SetSheet>
  );
}

/** What is agreed at this place, what was shared, and how a share works. */
export function ShareSheet({
  agreed,
  shared,
  onClose,
}: {
  agreed: readonly ShareAgreementView[];
  shared: MySharedTips | null;
  onClose: () => void;
}) {
  return (
    <SetSheet title="Share of tips" onClose={onClose}>
      {shareLines(agreed, shareDate).map((line) => (
        <p key={line} className="dr-lead">
          {line}
        </p>
      ))}
      {shared && BigInt(shared.totalMinor) > BigInt(0) && (
        <p className="dr-soft">
          You shared <Money minor={shared.monthMinor} /> this month, from{' '}
          {shared.monthTips} {shared.monthTips === 1 ? 'tip' : 'tips'}.{' '}
          <Money minor={shared.totalMinor} /> in all. If a tip is refunded, its
          share comes back to you.
        </p>
      )}
      <ul className="dr-points">
        <li>A share only starts if you accept it.</li>
        <li>It’s taken after TipMe’s fee.</li>
        <li>Tips on your own page are never shared.</li>
      </ul>
    </SetSheet>
  );
}
