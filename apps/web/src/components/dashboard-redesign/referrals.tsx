'use client';
import { useEffect, useRef, useState } from 'react';
import type { MyReferrals } from '@tipme/contracts';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useReferrals } from '@/app/dashboard/referrals/use-referrals';
import { downloadReferralQr, paintReferralQr } from '@/lib/referral-qr';
import { SHARE_WORDS, shareOrCopy } from '@/lib/referral-share';
import {
  peopleNone,
  peopleSay,
  STAGE_PICKS,
  stageCounts,
  withStage,
  type StagePick,
} from '@/lib/referral-stages';
import {
  referredLines,
  referredName,
  type ReferredPerson,
} from '@/lib/redesign-extras';
import { Bone, LoadFailedCard } from './parts';
import { copyLink, Toast, useToast } from './toast';

/** The four counts, each with what it means. */
const COUNTS = [
  ['signedUp', 'Signed up', 'Made a TipMe account'],
  ['pageLive', 'Page live', 'Their page or business went live'],
  ['firstTip', 'First tip', 'Got their first tip'],
  ['qualified', 'Qualified', 'Reached the tipping milestone'],
] as const;

/**
 * The redesigned Referrals (approved on the review board, 24 Dec 2026). Drawing only: the read is
 * use-referrals.ts, which today's page calls too. Counts and stages, never an amount.
 */
export function RedesignReferrals() {
  const { read, load } = useReferrals();
  return (
    <>
      <div className="dr-title">
        <h1>Referrals</h1>
      </div>
      {read.kind === 'loading' ? (
        <div role="status" className="dr-panel dr-bones">
          <span className="sr-only">Loading your referrals</span>
          <Bone height={26} width="40%" />
          <Bone height={56} width="min(360px, 100%)" />
          <Bone height={48} width="200px" />
        </div>
      ) : read.kind === 'failed' ? (
        <LoadFailedCard onRetry={load} />
      ) : read.kind === 'off' ? (
        <section className="dr-card">
          <p className="dr-lead">Referral links aren’t on yet</p>
          <p className="dr-quiet">
            When they are, your link and its counts show here.
          </p>
        </section>
      ) : (
        <Ready data={read.data} />
      )}
    </>
  );
}

function Ready({ data }: { data: MyReferrals }) {
  const { text, say } = useToast();
  // Shown without https://, as the board has it; copied, shared and scanned whole.
  const short = data.link.replace(/^https?:\/\//, '');
  return (
    <>
      {!data.codeActive && (
        <div className="dr-notice" role="status">
          <span>
            <b>Your link is switched off</b>
            TipMe switched it off, so new sign-ups through it aren’t counted.
            The people already counted stay counted.
          </span>
        </div>
      )}
      <section
        className={data.codeActive ? 'dr-panel dr-invite' : 'dr-panel'}
        aria-labelledby="dr-invite"
      >
        <div>
          <h2 id="dr-invite">Your invite link</h2>
          <p className="dr-invite__say">
            Everyone who makes a TipMe account through it is counted here.
          </p>
          {data.codeActive ? (
            <>
              <div className="dr-copyrow">
                <span>{short}</span>
                <button
                  type="button"
                  className="dr-btn dr-btn--small"
                  onClick={() => void copyLink(data.link, say)}
                >
                  Copy<span className="sr-only"> your invite link</span>
                </button>
              </div>
              <div className="dr-acts">
                <button
                  type="button"
                  className="dr-btn dr-btn--purple"
                  onClick={() =>
                    void shareOrCopy(data.link, navigator).then((answer) => {
                      // The phone's own list says when it was shared.
                      if (answer === 'copied' || answer === 'failed')
                        say(SHARE_WORDS[answer]);
                    })
                  }
                >
                  <NavIcon name="share" />
                  Share
                </button>
              </div>
            </>
          ) : (
            // It records nothing now, so there is nothing to copy, share or scan.
            <p className="dr-invite__off">
              <s>{short}</s>
            </p>
          )}
        </div>
        {data.codeActive && (
          <Code
            link={data.link}
            onSave={() => {
              downloadReferralQr(data.link, data.code);
              say('QR code saved');
            }}
          />
        )}
      </section>
      <dl className="dr-tiles">
        {COUNTS.map(([key, name, means]) => (
          <div key={key} className="dr-card dr-tile">
            <dt>{name}</dt>
            <dd>
              <b>{data.counts[key].toLocaleString('en-NG')}</b>
              <small>{means}</small>
            </dd>
          </div>
        ))}
      </dl>
      {data.people && <People people={data.people} />}
      <Toast text={text} />
    </>
  );
}

function Code({ link, onSave }: { link: string; onSave: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) paintReferralQr(canvas.current, link, 6);
  }, [link]);
  return (
    <div className="dr-invite__code">
      <canvas
        ref={canvas}
        role="img"
        aria-label="QR code for your invite link"
      />
      <button
        type="button"
        className="dr-btn dr-btn--quiet dr-btn--small"
        onClick={onSave}
      >
        Download QR code
      </button>
    </div>
  );
}

/** Who a brand rep brought in. Each shows once, at the furthest stage reached. */
function People({ people }: { people: ReferredPerson[] }) {
  // Not remembered: every visit starts on All (owner, 18 Dec 2026).
  const [pick, setPick] = useState<StagePick>('all');
  const all = useRef<HTMLButtonElement>(null);
  const counts = stageCounts(people);
  const shown = withStage(people, pick);
  return (
    <section className="dr-card" aria-labelledby="dr-people">
      <div className="dr-card__top">
        <h2 id="dr-people">People you brought in</h2>
      </div>
      {people.length === 0 ? (
        <p className="dr-quiet">
          People who sign up through your link show here.
        </p>
      ) : (
        <>
          <div
            className="dr-filters"
            role="group"
            aria-label="Show people by stage"
          >
            {STAGE_PICKS.map((stage) => (
              <button
                key={stage.value}
                ref={stage.value === 'all' ? all : undefined}
                type="button"
                aria-pressed={pick === stage.value}
                onClick={() => setPick(stage.value)}
              >
                {stage.chip} {counts[stage.value]}
                <span className="sr-only">
                  {counts[stage.value] === 1 ? ' person' : ' people'}
                </span>
              </button>
            ))}
          </div>
          <p role="status" className="dr-people__say">
            {pick !== 'all' && shown.length === 0
              ? peopleNone(pick)
              : peopleSay(pick, shown.length)}
          </p>
          {shown.length === 0 && pick !== 'all' ? (
            <div className="dr-acts">
              <button
                type="button"
                className="dr-btn dr-btn--white dr-btn--small"
                onClick={() => {
                  setPick('all');
                  all.current?.focus();
                }}
              >
                Show everyone
              </button>
            </div>
          ) : (
            <ul className="dr-people">
              {shown.map((person, index) => {
                const lines = referredLines(person);
                return (
                  // The answer carries no ids; the order is the server's.
                  <li key={index} className="dr-row">
                    <span className="dr-row__words">
                      <b>{referredName(person)}</b>
                      <small>{lines.now}</small>
                      {lines.before && <small>{lines.before}</small>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
