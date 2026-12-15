'use client';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  TAKE_BACK_CATEGORY_WORDS,
  type OpsReservation,
  type OpsTakeBack,
  type OpsUsernameCheck,
  type OpsUsernamesList,
  type UsernameHandedOver,
} from '@tipme/contracts';
import Link from 'next/link';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  GiveToAccount,
  HandoverLinkPanel,
} from '@/components/ops/username-handover';
import {
  TakeBackForm,
  type TakeBackAnswer,
} from '@/components/ops/take-back-form';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { outcomeIsUnknown, refusalWords } from '@/lib/ops-answers';
import { takeBackStateWords } from '@/lib/take-back-words';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

// Usernames (usernames.manage), lifted unchanged out of app/ops/usernames/page.tsx so today's page
// and the poster (plan 2026-12-14-ops-poster-people) share one path: the check, reserve, release,
// take-back and handover (claim link and give to account), with today's words for every answer.

export type Said = {
  tone: 'success' | 'error' | 'neutral';
  title: string;
  text: string;
};

export const SOURCE_WORDS: Record<OpsReservation['source'], string> = {
  staff: 'Staff',
  take_back: 'Take-back',
};

// A deletion hold's end, written out in Lagos time ("10 November 2026").
const day = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeZone: 'Africa/Lagos',
});

const reserve = (name: string, reason: string) =>
  opsAct<OpsReservation>('/v1/ops/usernames', {
    method: 'POST',
    body: { name, reason },
  });
const release = (name: string, reason: string) =>
  opsAct<{ name: string }>(
    `/v1/ops/usernames/${encodeURIComponent(name)}/release`,
    { method: 'POST', body: { reason } },
  );
const check = (name: string) =>
  opsFetch<OpsUsernameCheck>(
    `/v1/ops/usernames/check/${encodeURIComponent(name)}`,
  );

/** What the checked name is, in words, with the one action that fits. */
export function CheckAnswer({
  answer,
  onReserve,
  onRelease,
  onTakeBack,
  onCancelTakeBack,
  onHandoverChanged,
  onHandoverRefused,
  onGiven,
}: {
  answer: OpsUsernameCheck;
  onReserve: (reason: string) => Promise<string | null>;
  onRelease: (reason: string) => Promise<string | null>;
  onTakeBack: (answer: TakeBackAnswer) => void;
  onCancelTakeBack: (id: string, reason: string) => Promise<string | null>;
  onHandoverChanged: () => void;
  onHandoverRefused: (result: {
    status: number;
    code: string;
    message?: string;
  }) => Promise<string | null>;
  onGiven: (given: UsernameHandedOver) => void;
}) {
  const id = useId();
  const heading = <h3 id={id}>@{answer.name}</h3>;
  switch (answer.state) {
    case 'invalid':
      return (
        <article aria-labelledby={id} className="ops-row">
          <h3 id={id}>{answer.name || 'That name'}</h3>
          <p>
            <strong>Not a username.</strong> A username is 3 to 30 letters,
            numbers or underscores.
          </p>
        </article>
      );
    case 'built_in':
      return (
        <article aria-labelledby={id} className="ops-row">
          {heading}
          <p>
            <strong>Built in.</strong> TipMe’s own list reserves this. It can’t
            be reserved or released here.
          </p>
        </article>
      );
    case 'free':
      return (
        <article aria-labelledby={id} className="ops-row">
          {heading}
          <p>
            <strong>Free.</strong>{' '}
            {answer.heldUntil
              ? `A deleted page’s username, held until ${day.format(new Date(answer.heldUntil))}. A reservation keeps it after that.`
              : 'Anyone can claim it now.'}
          </p>
          <div className="ops-actions">
            <ReasonAction
              open="Reserve…"
              field="Why reserve this username?"
              submit="Reserve this username"
              onSubmit={onReserve}
            />
          </div>
        </article>
      );
    case 'reserved':
      return (
        <article aria-labelledby={id} className="ops-row">
          {heading}
          <p>
            <strong>Reserved.</strong> Nobody can claim it or change to it.
          </p>
          <Facts reservation={answer.reservation} />
          <div className="ops-actions">
            <ReasonAction
              open="Release…"
              field="Why release this username?"
              submit="Release this username"
              onSubmit={onRelease}
            />
          </div>
          {/* Handover (18 Nov 2026): the name stays reserved until it moves to one account. */}
          <HandoverLinkPanel
            name={answer.name}
            link={answer.handoverLink}
            onChanged={onHandoverChanged}
            onRefused={onHandoverRefused}
          />
          <div className="ops-actions">
            <GiveToAccount
              name={answer.name}
              onGiven={onGiven}
              onRefused={onHandoverRefused}
            />
          </div>
        </article>
      );
    case 'page':
      return (
        <article aria-labelledby={id} className="ops-row">
          {heading}
          <p>
            <strong>
              {answer.kind === 'current'
                ? `@${answer.page.handle}’s username.`
                : `An old username of @${answer.page.handle}, which still leads to their page.`}
            </strong>{' '}
            {answer.page.displayName},{' '}
            {answer.page.plan === 'pro' ? 'Pro' : 'Free'}.
          </p>
          {answer.openTakeBack ? (
            <>
              <p>
                <strong>Take-back:</strong>{' '}
                {takeBackStateWords(answer.openTakeBack)} (
                {TAKE_BACK_CATEGORY_WORDS[answer.openTakeBack.category]},{' '}
                {answer.openTakeBack.noticeDays} days’ notice).
              </p>
              <div className="ops-actions">
                <ReasonAction
                  open="Cancel the take-back…"
                  field="Why cancel this take-back?"
                  submit="Cancel the take-back"
                  onSubmit={(reason) =>
                    onCancelTakeBack(answer.openTakeBack!.id, reason)
                  }
                />
              </div>
            </>
          ) : answer.pendingRequestId ? (
            <p>
              <strong>Take-back:</strong> Waiting for approval.{' '}
              <Link href="/ops/approvals">Open Approvals</Link>
            </p>
          ) : (
            <div className="ops-actions">
              <TakeBackForm
                name={answer.name}
                kind={answer.kind}
                page={answer.page}
                facts={answer.facts}
                onDone={onTakeBack}
              />
            </div>
          )}
        </article>
      );
  }
}

export function Facts({ reservation }: { reservation: OpsReservation }) {
  return (
    <dl className="ops-facts">
      <div>
        <dt>Reserved by</dt>
        <dd>{reservation.reservedBy ?? 'TipMe, at the end of a take-back'}</dd>
      </div>
      <div>
        <dt>When</dt>
        <dd>{when(reservation.reservedAt)}</dd>
      </div>
      <div>
        <dt>Why</dt>
        <dd>{reservation.reason}</dd>
      </div>
      <div>
        <dt>Source</dt>
        <dd>{SOURCE_WORDS[reservation.source]}</dd>
      </div>
    </dl>
  );
}

/** Staff reserve and release usernames (usernames.manage). The server checks every call. */
export function useUsernames() {
  const access = useOpsAccess();
  const allowed = can(access, 'usernames.manage');
  const [name, setName] = useState('');
  const [answer, setAnswer] = useState<OpsUsernameCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkFailed, setCheckFailed] = useState('');
  const [list, setList] = useState<OpsUsernamesList | null>(null);
  const [listFailed, setListFailed] = useState('');
  const [filters, setFilters] = useState({ q: '', state: '' });
  const [said, setSaid] = useState<Said | null>(null);
  const saidAt = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);

  const load = useCallback(async (next: { q: string; state: string }) => {
    const query = new URLSearchParams();
    if (next.q.trim()) query.set('q', next.q.trim());
    if (next.state) query.set('state', next.state);
    const text = query.toString();
    const result = await opsFetch<OpsUsernamesList>(
      `/v1/ops/usernames${text ? `?${text}` : ''}`,
    );
    setNow(Date.now());
    if (result.ok) {
      setList(result.data);
      setListFailed('');
    } else setListFailed(refusalWords(result));
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing is set before the await
    if (allowed) void load({ q: '', state: '' });
  }, [allowed, load]);

  const say = (next: Said) => {
    setSaid(next);
    // The form that was open has gone, so focus goes to what happened.
    requestAnimationFrame(() => saidAt.current?.focus());
  };

  const recheck = async (raw: string) => {
    const result = await check(raw);
    if (result.ok) {
      setAnswer(result.data);
      setCheckFailed('');
    } else {
      setAnswer(null);
      setCheckFailed(refusalWords(result));
    }
    return result.ok ? result.data : null;
  };

  const submitCheck = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setChecking(true);
    setSaid(null);
    await recheck(name);
    setChecking(false);
  };

  // A refusal means the name changed under you (someone reserved or released it, a page took it),
  // so the card re-reads it and redraws, closing the form. The words therefore go to the notice at
  // the top, never into the form that is about to go, and never as a success (review I1). A
  // refused reason (400) is the exception: nothing changed, so it stays in the form to be fixed.
  const refused = async (
    raw: string,
    result: { status: number; code: string; message?: string },
  ) => {
    if (result.status === 400) return refusalWords(result);
    const current = answer?.name === raw ? await recheck(raw) : null;
    void load(filters);
    say({
      tone: 'error',
      title: outcomeIsUnknown(result)
        ? 'We can’t say what happened'
        : 'Not done',
      text: refusalWords(
        result,
        current?.state === 'page' ? { handle: current.page.handle } : undefined,
      ),
    });
    return null;
  };

  const onReserve = async (raw: string, reason: string) => {
    const result = await reserve(raw, reason);
    if (result.kind === 'refused') return refused(raw, result);
    if (result.kind === 'waiting') {
      say({
        tone: 'neutral',
        title: 'Waiting for a second person',
        text: 'It happens once someone approves it in Approvals.',
      });
      return null;
    }
    setAnswer({
      name: result.data.name,
      state: 'reserved',
      reservation: result.data,
    });
    say({
      tone: 'success',
      title: 'Reserved',
      text: `Nobody can claim @${result.data.name} or change to it now. Nobody else is told.`,
    });
    void load(filters);
    return null;
  };

  const onRelease = async (raw: string, reason: string) => {
    const result = await release(raw, reason);
    if (result.kind === 'refused') return refused(raw, result);
    if (result.kind === 'waiting') {
      say({
        tone: 'neutral',
        title: 'Waiting for a second person',
        text: 'It happens once someone approves it in Approvals.',
      });
      return null;
    }
    say({
      tone: 'success',
      title: 'Released',
      text: `@${result.data.name} is free again, unless a deleted page’s hold is still running.`,
    });
    if (answer?.name === result.data.name) void recheck(result.data.name);
    void load(filters);
    return null;
  };

  const onTakeBack = (raw: string, outcome: TakeBackAnswer) => {
    say(
      outcome.kind === 'waiting'
        ? {
            tone: 'neutral',
            title: 'Waiting for approval',
            text: 'The take-back starts once someone else approves it in Approvals.',
          }
        : {
            tone: 'success',
            title: outcome.actedAlone ? 'Done alone' : 'Take-back started',
            text: outcome.actedAlone
              ? 'Nobody else could approve it, so it started now, and the owners were alerted. The notice is on its way.'
              : 'The notice is on its way.',
          },
    );
    void recheck(raw);
    void load(filters);
  };

  const onCancelTakeBack = async (
    raw: string,
    takeBackId: string,
    reason: string,
  ) => {
    const result = await opsAct<OpsTakeBack>(
      `/v1/ops/usernames/take-backs/${encodeURIComponent(takeBackId)}/cancel`,
      { method: 'POST', body: { reason } },
    );
    if (result.kind === 'refused') return refused(raw, result);
    say({
      tone: 'success',
      title: 'Take-back cancelled',
      text: 'The username stays with the page. If they had the notice, they are told they can keep it.',
    });
    void recheck(raw);
    void load(filters);
    return null;
  };

  const onGiven = (given: UsernameHandedOver) => {
    say({
      tone: 'success',
      title: 'Given',
      text: given.previous
        ? `The page that was @${given.previous} is now @${given.name}. @${given.previous} keeps leading to their page.`
        : `@${given.name} is now this account’s page. It isn’t live until they set it up.`,
    });
    void recheck(given.name);
    void load(filters);
  };

  const applyFilters = (event: FormEvent) => {
    event.preventDefault();
    void load(filters);
  };

  return {
    allowed,
    name,
    setName,
    answer,
    checking,
    checkFailed,
    list,
    listFailed,
    filters,
    setFilters,
    said,
    saidAt,
    now,
    submitCheck,
    refused,
    onReserve,
    onRelease,
    onTakeBack,
    onCancelTakeBack,
    onGiven,
    applyFilters,
    recheck,
  };
}
