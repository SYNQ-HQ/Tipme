'use client';
/* eslint-disable @next/next/no-img-element -- the API's own logo address, already sized */
import { useEffect, useRef, useState } from 'react';
import type {
  MyMembership,
  MySharedTips,
  ShareAgreementView,
  WorkNoteView,
} from '@tipme/contracts';
import { useAccount } from '@/components/account/account-context';
import { useOnline } from '@/components/use-online';
import { API_ORIGIN, businessLogoSource } from '@/lib/avatar-source';
import {
  codeUrl,
  drawStaffBadge,
  printedLink,
  SIGN_STYLES,
} from '@/lib/business-sign';
import { downloadCanvas, useWebOrigin } from '@/lib/business/codes-api';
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
  takesTips,
} from '@/lib/redesign-work';
import { Problem, SetRow, Switch } from './settings-parts';
import { WorkNotes } from './work-notes';
import { ShareProposal, ShareSheet } from './work-share';
import { LeaveSheet, ReportBusinessSheet, ShownSheet } from './work-sheets';

type Sheet = 'shown' | 'share' | 'report' | 'leave';

/** One place this person works: the shift first, then their code and choices there. */
export function WorkPlace({
  membership,
  alone,
  notes,
  shares,
  shared,
  say,
  reload,
}: {
  membership: MyMembership;
  /** The only place, so its name is the page's title. */
  alone: boolean;
  notes: readonly WorkNoteView[] | null | undefined;
  /** Null while sharing tips with a business isn't open. */
  shares: readonly ShareAgreementView[] | null | undefined;
  shared: readonly MySharedTips[];
  say: (words: string) => void;
  reload: () => void;
}) {
  const { roles } = useAccount();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const { memberId, business, location } = membership;
  const here = (shares ?? []).filter((view) => view.memberId === memberId);
  const proposal = here.find((view) => view.state === 'proposed');
  const agreed = here.filter((view) => view.state !== 'proposed');
  const logo = businessLogoSource(
    roles?.works.find((work) => work.memberId === memberId)?.logoPath ?? null,
    API_ORIGIN,
  );
  const Title = alone ? 'h1' : 'h2';
  const close = () => setSheet(null);
  const done = (words: string) => {
    close();
    say(words);
    reload();
  };
  return (
    <section
      className="dr-place"
      id={`work-${memberId}`}
      aria-labelledby={`work-${memberId}-name`}
    >
      <header className="dr-place__top">
        <span className="dr-place__mark" aria-hidden="true">
          {logo ? (
            <img src={logo} alt="" width={48} height={48} />
          ) : (
            Array.from(business.name)[0]?.toUpperCase()
          )}
        </span>
        <span>
          <Title id={`work-${memberId}-name`}>{business.name}</Title>
          <small>{location.name}</small>
        </span>
      </header>
      {proposal && (
        <ShareProposal view={proposal} say={say} onChanged={reload} />
      )}
      <div className="dr-two">
        <div className="dr-setcol">
          <Shift membership={membership} />
          <div className="dr-panel dr-setlist">
            <SetRow
              title="How customers see you"
              now={`${membership.shownName}, ${membership.showPhoto ? 'with your photo' : 'without your photo'}`}
              onClick={() => setSheet('shown')}
            />
            <ShowTotal membership={membership} say={say} />
            {shares && (
              <>
                <SetRow
                  title="Share of tips"
                  now={shareLines(agreed, shareDate).join('. ')}
                  onClick={() => setSheet('share')}
                />
                <SetRow
                  title={`Report ${business.name}`}
                  now="Only TipMe sees it"
                  onClick={() => setSheet('report')}
                />
              </>
            )}
            <SetRow
              title={`Leave ${location.name}`}
              now="Your tips and balance stay yours"
              onClick={() => setSheet('leave')}
            />
          </div>
        </div>
        <div className="dr-setcol">
          <Badge membership={membership} />
          <WorkNotes
            notes={notes && notes.filter((note) => note.memberId === memberId)}
            onRetry={reload}
            onReported={() => {
              say('Report sent. Thank you.');
              reload();
            }}
          />
        </div>
      </div>
      {sheet === 'shown' && (
        <ShownSheet membership={membership} onClose={close} onDone={done} />
      )}
      {sheet === 'share' && (
        <ShareSheet
          agreed={agreed}
          shared={shared.find((row) => row.memberId === memberId) ?? null}
          onClose={close}
        />
      )}
      {sheet === 'report' && (
        <ReportBusinessSheet
          membership={membership}
          onClose={close}
          onDone={done}
        />
      )}
      {sheet === 'leave' && (
        <LeaveSheet membership={membership} onClose={close} onDone={done} />
      )}
    </section>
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
    <div className="dr-panel" data-testid="work-shift">
      <h2 role="status">{words.title}</h2>
      <p className="dr-soft">{words.small}</p>
      {(now.on || takesTips(membership)) && (
        <button
          type="button"
          className={`dr-btn ${now.on ? 'dr-btn--quiet' : 'dr-btn--purple'}`}
          aria-busy={busy}
          disabled={!online}
          onClick={() => void press()}
        >
          {now.on ? 'I’m done for today' : 'Start my shift'}
        </button>
      )}
      <Problem text={problem} />
    </div>
  );
}

/** The business sees counts only, unless the person shows it their week's total. */
function ShowTotal({
  membership,
  say,
}: {
  membership: MyMembership;
  say: (words: string) => void;
}) {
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
      <Switch
        title="Show them my tip total"
        small="Your week’s total, in weeks with 3 tips or more. It includes past weeks."
        on={on}
        onChange={(next) => void change(next)}
      />
      <Problem
        text={failed ? 'We couldn’t save that. Please try again.' : ''}
      />
    </>
  );
}

const NIGHT = SIGN_STYLES[0]!;

/** This person's badge there: exactly the picture that is saved, opening their tip page there. */
function Badge({ membership }: { membership: MyMembership }) {
  const origin = useWebOrigin();
  const canvas = useRef<HTMLCanvasElement>(null);
  const { business, location, shownName: name, staffCodePath } = membership;
  const ready = takesTips(membership);
  const path = staffCodePath.includes('?')
    ? staffCodePath
    : `${staffCodePath}?src=qr`;
  const url = origin ? codeUrl(origin, path) : '';
  useEffect(() => {
    if (ready && url && canvas.current)
      drawStaffBadge(canvas.current, {
        url,
        name,
        business: business.name,
        style: NIGHT,
        width: 680,
      });
  }, [ready, url, name, business.name]);
  const download = () => {
    const big = document.createElement('canvas');
    drawStaffBadge(big, {
      url,
      name,
      business: business.name,
      style: NIGHT,
      width: 1020,
    });
    void downloadCanvas(
      big,
      `tipme-${business.slug}-${location.slug}-badge.png`,
    );
  };
  return (
    <section className="dr-card" aria-label="Your code here">
      <div className="dr-card__top">
        <h2>Your code here</h2>
      </div>
      {ready ? (
        <>
          <canvas
            ref={canvas}
            className="dr-workbadge"
            role="img"
            aria-label={`Your badge at ${business.name}: QR code for ${printedLink(url)}`}
          />
          <p className="dr-quiet">
            Opens your tip page at {business.name}. If you leave, it opens your
            own page.
          </p>
          <div className="dr-acts">
            <button
              type="button"
              className="dr-btn dr-btn--white dr-btn--small"
              onClick={download}
            >
              Download<span className="sr-only"> your badge</span>
            </button>
          </div>
        </>
      ) : (
        <p className="dr-quiet">{noCodeWords(membership)}</p>
      )}
    </section>
  );
}
