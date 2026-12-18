import { useRef, useState, type ReactNode, type RefObject } from 'react';
import type { MyReferrals } from '@tipme/contracts';
import { Button, Card, EmptyWell, Slip } from '@tipme/ui';
import { stageDay } from '@/lib/referral-dates';
import {
  STAGE_PICKS,
  peopleNone,
  peopleSay,
  stageCounts,
  withStage,
  type StagePick,
} from '@/lib/referral-stages';

type Person = NonNullable<MyReferrals['people']>[number];

const KIND_WORDS: Record<Person['kind'], string> = {
  person: 'Person',
  business: 'Business',
};

/** A page's handle (@ada_bakes), a business's name, or that they haven't set one up. */
const nameOf = (person: Person) =>
  person.name === null
    ? 'No page yet'
    : person.kind === 'person'
      ? `@${person.name}`
      : person.name;

/**
 * Dashboard → Referrals (spec 2026-12-08-referral-links-design §8): the link with Copy, Share and
 * its QR code (none of them while staff have switched the link off), and four counts (First tip,
 * owner 18 Dec 2026, never an amount). A BRM also sees who they brought in: name, kind and the date of
 * each stage. Only the fields named here are drawn, so an amount or a flag never reaches the page
 * whatever an answer holds. No imports beyond the design system and the date and stage helpers, so
 * it can be rendered in tests.
 */
export function ReferralsPanel({
  data,
  status,
  onCopy,
  onShare,
  qr,
}: {
  data: MyReferrals;
  /** What Copy or Share just did ("Link copied"), read out politely. */
  status: string;
  onCopy: () => void;
  onShare: () => void;
  /** The QR code and its download, drawn in the browser. */
  qr: ReactNode;
}) {
  const { counts } = data;
  return (
    <div className="dashboard-section referrals">
      <header className="referrals__head">
        <h1>Referrals</h1>
        <p className="tm-hint">
          Share your link. Everyone who makes a TipMe account through it is
          counted here.
        </p>
      </header>
      {!data.codeActive && (
        <Slip tone="neutral" title="Your link is switched off">
          TipMe switched this link off, so new sign-ups through it aren’t
          counted. The people already counted stay counted.
        </Slip>
      )}
      <Card className="referrals__share">
        <div className="referrals__link">
          <h2>Your link</h2>
          <p
            className={
              data.codeActive
                ? 'referrals__url'
                : 'referrals__url referrals__url--off'
            }
          >
            {data.link}
          </p>
          {/* A switched-off link records nothing, so there is nothing to copy, share or scan. */}
          {data.codeActive ? (
            <>
              <div className="referrals__actions">
                <Button variant="secondary" onClick={onCopy}>
                  Copy link
                </Button>
                <Button variant="secondary" onClick={onShare}>
                  Share
                </Button>
              </div>
              <p role="status" className="tm-hint referrals__status">
                {status}
              </p>
            </>
          ) : (
            <p className="tm-hint">
              Switched off, so there’s nothing to copy or share.
            </p>
          )}
        </div>
        {data.codeActive && qr}
      </Card>
      <section aria-labelledby="referrals-counts" className="referrals__counts">
        <h2 id="referrals-counts">Your referrals</h2>
        <dl className="earnings-tiles">
          <div>
            <dt>Signed up</dt>
            <dd>{counts.signedUp}</dd>
            <dd className="tm-hint">Made a TipMe account</dd>
          </div>
          <div>
            <dt>Page live</dt>
            <dd>{counts.pageLive}</dd>
            <dd className="tm-hint">Their page or business went live</dd>
          </div>
          <div>
            <dt>First tip</dt>
            <dd>{counts.firstTip}</dd>
            <dd className="tm-hint">Got their first tip</dd>
          </div>
          <div>
            <dt>Qualified</dt>
            <dd>{counts.qualified}</dd>
            <dd className="tm-hint">Reached the tipping milestone</dd>
          </div>
        </dl>
      </section>
      {data.people && <People people={data.people} />}
    </div>
  );
}

function People({ people }: { people: Person[] }) {
  // Not remembered: every visit starts on All (owner, 18 Dec 2026).
  const [pick, setPick] = useState<StagePick>('all');
  const allChip = useRef<HTMLButtonElement>(null);
  return (
    <section aria-labelledby="referrals-people" className="referrals__people">
      <h2 id="referrals-people">People you brought in</h2>
      {people.length === 0 ? (
        <EmptyWell title="No one yet" headingLevel={3}>
          <p>People who sign up through your link appear here.</p>
        </EmptyWell>
      ) : (
        <PeopleAtStage
          people={people}
          pick={pick}
          onPick={setPick}
          allChip={allChip}
        />
      )}
    </section>
  );
}

/**
 * The stage filter (owner approved 18 Dec 2026, board F1): the Tips chips, each with how many people
 * sit at that stage, each person once, under the furthest stage reached, so the chips add up to
 * All. The count tiles above still count everyone who reached each stage.
 */
export function PeopleAtStage({
  people,
  pick,
  onPick,
  allChip,
}: {
  people: Person[];
  pick: StagePick;
  onPick: (pick: StagePick) => void;
  /** Where focus goes after Show everyone, which leaves the page as it is pressed. */
  allChip: RefObject<HTMLButtonElement | null>;
}) {
  const counts = stageCounts(people);
  const shown = withStage(people, pick);
  return (
    <>
      <div
        className="referrals-chips"
        role="group"
        aria-label="Show people by stage"
      >
        {STAGE_PICKS.map((stage) => (
          <button
            key={stage.value}
            ref={stage.value === 'all' ? allChip : undefined}
            type="button"
            className="referrals-chip"
            aria-pressed={pick === stage.value}
            onClick={() => onPick(stage.value)}
          >
            {stage.chip}{' '}
            <span className="referrals-chip__n">{counts[stage.value]}</span>
            {/* Heard as "First tip 2 people"; the board shows only the number. */}
            <span className="sr-only">
              {counts[stage.value] === 1 ? ' person' : ' people'}
            </span>
          </button>
        ))}
      </div>
      <p role="status" className="tm-hint referrals__say">
        {peopleSay(pick, shown.length)}
      </p>
      {pick !== 'all' && shown.length === 0 ? (
        <div className="referrals__none">
          <h3>No one here yet</h3>
          <p className="tm-hint">{peopleNone(pick)}</p>
          <Button
            variant="secondary"
            onClick={() => {
              onPick('all');
              allChip.current?.focus();
            }}
          >
            Show everyone
          </Button>
        </div>
      ) : (
        <Card className="referrals__table-card">
          <div className="referrals-table-wrap">
            <table
              className="referrals-table"
              aria-labelledby="referrals-people"
            >
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Signed up</th>
                  <th scope="col">Page live</th>
                  <th scope="col">First tip</th>
                  <th scope="col">Qualified</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((person, index) => (
                  // The answer carries no ids (BRMs never see one); the order is the server's.
                  <tr key={index}>
                    <th scope="row" data-label="Name">
                      {nameOf(person)}
                    </th>
                    <td data-label="Kind">{KIND_WORDS[person.kind]}</td>
                    <td data-label="Signed up">
                      {stageDay(person.signedUpAt)}
                    </td>
                    <td data-label="Page live">
                      {stageDay(person.pageLiveAt)}
                    </td>
                    <td data-label="First tip">
                      {stageDay(person.firstTipAt)}
                    </td>
                    <td data-label="Qualified">
                      {stageDay(person.qualifiedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
