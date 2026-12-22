'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  KEY_LOOKUP_STARTS,
  type KeyLookupStart,
  type OpsKeyRevokeReason,
  type OpsKeyRow,
} from '@tipme/contracts';
import { Slip } from '@tipme/ui';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { DevelopersTabs } from '@/components/ops/developers-tabs';
import {
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import {
  lookupKeys,
  maskedKey,
  readKeySearch,
  revokeKey,
  WHOLE_KEY_WORDS,
  type KeySearch,
} from '@/lib/ops-developers-api';
import { peopleHref } from '@/lib/developers/ops-key-search';
import { LockedPage, OwnerReveal } from '../developers-poster-parts';

// Ops → Developers → Key lookup (public API step 10, board O2, approved 20 Dec 2026). Find a key by
// how it starts and its last four, or its key id. Anything shaped like a whole key is cleared here
// and never sent. Revoking is one person with developers.manage, a reason and a fresh code (the
// server asks); the owner is always emailed. REVOKED shows only after the server says so.

type Start = KeyLookupStart | 'key_';
const STARTS: { value: Start; label: string }[] = [
  ...KEY_LOOKUP_STARTS.map((start) => ({ value: start, label: start })),
  { value: 'key_', label: 'key_ (key id)' },
];

const REASONS: { value: OpsKeyRevokeReason; label: string; hint: string }[] = [
  {
    value: 'leaked',
    label: 'Reported leaked',
    hint: 'The owner or someone else says it’s public.',
  },
  {
    value: 'abuse',
    label: 'Abuse',
    hint: 'Card testing, scraping or another misuse.',
  },
  { value: 'other', label: 'Other', hint: 'Say what happened below.' },
];

const REVOKED_WORDS: Record<string, string> = {
  leaked: 'Reported leaked',
  abuse: 'Abuse',
  other: 'Other',
  github: 'Found in public by GitHub',
};

const nf = (n: number) => n.toLocaleString('en');

/** Board O2's revoked line: when, who, why or the note, and whether the owner was told. */
function revokedLine(row: OpsKeyRow): string {
  if (!row.revokedAt) return '';
  const who = row.revokedBy
    ? ` by ${row.revokedBy} (staff)`
    : row.revokedReason === 'github'
      ? ' by GitHub’s report'
      : row.revokedReason
        ? ''
        : ' by its owner';
  const why = row.revokedNote
    ? ` · “${row.revokedNote}”`
    : row.revokedReason
      ? ` · ${REVOKED_WORDS[row.revokedReason]}`
      : '';
  return `${when(row.revokedAt)}${who}${why}${row.revokeEmailed ? ' · Owner emailed' : ''}`;
}

function StateTag({ row }: { row: OpsKeyRow }) {
  if (row.state === 'revoked' || row.state === 'expired')
    return <span className="ops-tag ops-bad">Revoked</span>;
  if (row.state === 'paused' && row.pausedUntil)
    return (
      <span className="ops-tag ops-bad">
        Paused until {when(row.pausedUntil)}
      </span>
    );
  return <span className="ops-tag ops-ok">Working</span>;
}

function KeyCard({
  row,
  manage,
  canReveal,
  onRevoke,
}: {
  row: OpsKeyRow;
  manage: boolean;
  canReveal: boolean;
  onRevoke: () => void;
}) {
  const gone = row.state === 'revoked' || row.state === 'expired';
  return (
    // Board O2's key card has no heading of its own: the key's name leads it.
    <section className="ops-card dp-rv" aria-label={row.name}>
      <div className="ops-key">
        <div className="ops-key-top">
          <span className="ops-key-name">
            <b>{row.name}</b>
            <code>{maskedKey(row.start, row.last4)}</code>
          </span>
          <StateTag row={row} />
        </div>
        <dl className="ops-kv">
          <div>
            <dt>Owner</dt>
            <dd>
              <OwnerReveal
                handle={row.ownerHandle}
                userId={row.ownerUserId}
                maskedEmail={row.ownerEmail}
                canReveal={canReveal}
              />
            </dd>
          </div>
          <div>
            <dt>Kind</dt>
            <dd>
              {row.mode === 'live' ? 'Live' : 'Test'} ·{' '}
              {row.kind === 'secret' ? 'Secret' : 'Publishable'}
            </dd>
          </div>
          <div>
            <dt>Scopes</dt>
            <dd>
              {row.scopes.map((scope) => (
                <code key={scope} className="ops-mono">
                  {scope}{' '}
                </code>
              ))}
            </dd>
          </div>
          <div>
            <dt>Made</dt>
            <dd>{when(row.madeAt)}</dd>
          </div>
          <div>
            <dt>Last used</dt>
            <dd>{row.lastUsedAt ? when(row.lastUsedAt) : 'Never'}</dd>
          </div>
          <div>
            <dt>Last 24 hours</dt>
            <dd>
              {nf(row.calls)} calls · {nf(row.errors)} errors ·{' '}
              {nf(row.checkouts)} checkouts
            </dd>
          </div>
          {row.revokedAt && (
            <div>
              <dt>Revoked</dt>
              <dd>{revokedLine(row)}</dd>
            </div>
          )}
        </dl>
        <div className="ops-acts">
          {!gone && manage && (
            <button
              type="button"
              className="dp-pill ops-pill-bad"
              onClick={onRevoke}
            >
              Revoke key…
            </button>
          )}
          <Link className="ops-link" href={peopleHref(row.ownerHandle)}>
            Open the owner in People
          </Link>
          {gone && row.revokedAt && (
            <Link className="ops-link" href="/ops/audit">
              See it in the audit log
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

export function PosterKeys() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const access = useOpsAccess();
  const allowed =
    can(access, 'developers.view') || can(access, 'developers.manage');
  const manage = can(access, 'developers.manage');
  const [start, setStart] = useState<Start>('tm_live_sk_');
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const [asked, setAsked] = useState<KeySearch | null>(null);
  const [rows, setRows] = useState<OpsKeyRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);

  const find = async (search: KeySearch) => {
    setAsked(search);
    setBusy(true);
    setFailed(false);
    setRows(null);
    const r = await lookupKeys(search);
    setBusy(false);
    if (!r.ok) {
      setFailed(true);
      return null;
    }
    setRows(r.data);
    setPicked(r.data.length === 1 ? (r.data[0]?.keyId ?? null) : null);
    return r.data;
  };

  // Opened from the overview or a leak alert on one key (`?keyId=key_…`); a leak alert's "Revoke
  // key…" adds `revoke=1`, so the same revoke sheet opens on the working key (board O4).
  const [arrivedRevoke, setArrivedRevoke] = useState<OpsKeyRow | null>(null);
  useEffect(() => {
    if (!allowed) return;
    const params = new URLSearchParams(window.location.search);
    const keyId = params.get('keyId');
    const search = keyId ? readKeySearch('key_', keyId) : null;
    if (search && typeof search === 'object') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the link names one key to show
      setStart('key_');
      setText(keyId ?? '');
      void find(search).then((found) => {
        const [only] = found ?? [];
        if (
          params.get('revoke') === '1' &&
          found?.length === 1 &&
          only &&
          only.state !== 'revoked' &&
          only.state !== 'expired'
        )
          setArrivedRevoke(only);
      });
    }
  }, [allowed]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRevoked(false);
    const search = readKeySearch(start, text);
    if (search === 'whole_key') {
      // Cleared and never sent (decision 4).
      setText('');
      setRows(null);
      setAsked(null);
      setProblem(WHOLE_KEY_WORDS);
      return;
    }
    if (search === 'too_short') {
      setProblem(
        start === 'key_'
          ? 'Paste the key id: key_ and 24 letters and digits.'
          : 'Type the key’s last four letters or digits.',
      );
      return;
    }
    setProblem('');
    void find(search);
  };

  // The revoke sheet.
  const [revoking, setRevoking] = useState<OpsKeyRow | null>(null);
  const [reason, setReason] = useState<OpsKeyRevokeReason>('leaked');
  const [note, setNote] = useState('');
  const [noteMissing, setNoteMissing] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendProblem, setSendProblem] = useState('');
  const openRevoke = (row: OpsKeyRow) => {
    setRevoking(row);
    setReason('leaked');
    setNote('');
    setNoteMissing(false);
    setSendProblem('');
  };
  useEffect(() => {
    if (!arrivedRevoke) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the link asked for this key's revoke sheet
    setArrivedRevoke(null);
    if (manage) openRevoke(arrivedRevoke);
  }, [arrivedRevoke, manage]);
  const doRevoke = async () => {
    if (!revoking) return;
    if (!note.trim()) {
      setNoteMissing(true);
      return;
    }
    setSending(true);
    setSendProblem('');
    const r = await revokeKey(revoking.keyId, { reason, note: note.trim() });
    setSending(false);
    if (!r.ok) {
      setSendProblem(r.message ?? 'That didn’t go through. Nothing changed.');
      return;
    }
    setRevoking(null);
    setRevoked(true);
    fire('REVOKED');
    if (asked) void find(asked);
  };

  if (!allowed)
    return (
      <LockedPage
        title="Key lookup"
        chip="Key lookup"
        sticker={{ kind: 'coin', tilt: -12 }}
      />
    );

  const one = rows?.find((row) => row.keyId === picked) ?? null;
  const ends =
    asked && 'last4' in asked
      ? `starts ${asked.start} and ends ${asked.last4}`
      : `has the id ${asked && 'keyId' in asked ? asked.keyId : ''}`;
  return (
    <div ref={root} className="dp ops-now ops-platform-poster ops-dev-poster">
      <PosterHead
        title="Key lookup"
        chip="Key lookup"
        hi="Find a key by how it starts and ends."
        big={
          <form className="ops-keysearch dp-rl" role="search" onSubmit={submit}>
            <label className="dp-sr" htmlFor="ops-key-start">
              How the key starts
            </label>
            <select
              id="ops-key-start"
              value={start}
              onChange={(event) => setStart(event.target.value as Start)}
            >
              {STARTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <label className="dp-sr" htmlFor="ops-key-last4">
              {start === 'key_' ? 'Key id' : 'Last four characters'}
            </label>
            <input
              id="ops-key-last4"
              value={text}
              placeholder={start === 'key_' ? 'key_…' : 'Last four, like x9Qa'}
              autoComplete="off"
              spellCheck={false}
              maxLength={70}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? 'ops-key-err' : 'ops-key-hint'}
              onChange={(event) => {
                const value = event.target.value;
                // A pasted whole key is cleared at once, before anything could send it.
                if (readKeySearch(start, value) === 'whole_key') {
                  setText('');
                  setProblem(WHOLE_KEY_WORDS);
                  return;
                }
                setText(value);
              }}
            />
            <button
              type="submit"
              className="dp-pill dp-pill-black"
              disabled={busy}
            >
              Find
            </button>
          </form>
        }
        say={null}
        sticker={{ kind: 'coin', tilt: -12 }}
      >
        {problem ? (
          <p className="ops-keyerr dp-rl" id="ops-key-err" role="alert">
            {problem}
          </p>
        ) : (
          <p className="ops-keyhint dp-rl" id="ops-key-hint">
            Pick how the key starts, then type its last four characters, or
            paste a key id. Never ask anyone for a whole key, and never paste
            one here.
          </p>
        )}
      </PosterHead>
      {stamp}
      <DevelopersTabs />
      {revoked && (
        <div aria-live="polite">
          <span className="ops-dev-stamp" role="status">
            REVOKED
          </span>
        </div>
      )}
      {!asked && !busy && (
        <OpsCard title="What you’ll see">
          <p className="ops-mute">
            The key’s name, owner, kind, scopes and last use, and its calls in
            the last 24 hours. Never the key itself: TipMe keeps only a
            fingerprint of it.
          </p>
        </OpsCard>
      )}
      {busy && (
        <p className="ops-mute" role="status">
          Finding the key
        </p>
      )}
      {failed && (
        <p role="alert" className="ops-error">
          <strong>The search didn’t finish.</strong>{' '}
          <button
            type="button"
            className="ops-link"
            onClick={() => asked && void find(asked)}
          >
            Try again
          </button>
        </p>
      )}
      {rows && rows.length === 0 && asked && (
        <div className="ops-dps-page ops-today">
          <Slip tone="neutral" title={`No key ${ends}.`} dense>
            Check the start (live or test, secret or publishable) and the last
            four, which are case-sensitive. A key TipMe never made can’t be
            found.
          </Slip>
        </div>
      )}
      {rows && rows.length > 1 && !one && (
        <OpsCard title={`${rows.length} keys end the same way`}>
          <p className="ops-mute">
            Last four can repeat. Pick the one the owner means.
          </p>
          <OpsTable
            label={`Keys that ${ends}.`}
            head={['Key', 'Owner', 'Made', 'State']}
            rows={rows.map((row) => ({
              key: row.keyId,
              cells: [
                <span key="k" className="ops-cell">
                  <b>{row.name}</b>
                  <small>
                    Last used {row.lastUsedAt ? when(row.lastUsedAt) : 'never'}
                  </small>
                </span>,
                row.ownerHandle ? `@${row.ownerHandle}` : 'No page',
                when(row.madeAt),
                <StateTag key="s" row={row} />,
              ],
              onOpen: () => setPicked(row.keyId),
              openLabel: `${row.name}. Open`,
            }))}
          />
        </OpsCard>
      )}
      {one && one.state === 'paused' && (
        <div className="ops-dps-page ops-today">
          <Slip
            tone="error"
            title="Paused for card testing."
            dense
            actions={
              one.issueId ? (
                <Link
                  className="dp-pill dp-pill-black ops-pill-sm"
                  href={`/ops/issues/${encodeURIComponent(one.issueId)}`}
                >
                  Open the issue
                </Link>
              ) : undefined
            }
          >
            Too many failed payments in an hour on its live checkouts. It makes
            no live checkout until the pause ends. Nothing was emailed: this
            raised an issue for staff.
          </Slip>
        </div>
      )}
      {one && (
        <KeyCard
          row={one}
          manage={manage}
          canReveal={can(access, 'private.view')}
          onRevoke={() => openRevoke(one)}
        />
      )}
      {rows && rows.length > 1 && one && (
        <button
          type="button"
          className="ops-link"
          onClick={() => setPicked(null)}
        >
          Back to the {rows.length} keys
        </button>
      )}
      <PosterSheet
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        busy={sending}
        title="Revoke this key?"
        testId="ops-key-revoke"
      >
        {revoking && (
          <div className="ops-dps-page ops-dev-form">
            {(noteMissing || sendProblem) && (
              <p role="alert" className="ops-fielderr">
                {sendProblem || 'Check the field marked below.'}
              </p>
            )}
            <p>
              <b>{revoking.name}</b> ·{' '}
              <code>{maskedKey(revoking.start, revoking.last4)}</code> ·{' '}
              {revoking.ownerHandle ? `@${revoking.ownerHandle}` : 'No page'}
            </p>
            <p>
              It stops working at once, everywhere it’s used. The owner can’t
              turn it back on: they make a new key.
            </p>
            <fieldset>
              <legend>Why?</legend>
              {REASONS.map((option) => (
                <label key={option.value} className="ops-radio">
                  <input
                    type="radio"
                    name="ops-revoke-reason"
                    value={option.value}
                    checked={reason === option.value}
                    onChange={() => setReason(option.value)}
                  />
                  <span>
                    {option.label}
                    <small>{option.hint}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <label className="ops-field" htmlFor="ops-revoke-note">
              <b>What happened</b>
            </label>
            <textarea
              id="ops-revoke-note"
              className="ops-inp"
              rows={3}
              maxLength={500}
              value={note}
              aria-invalid={noteMissing ? true : undefined}
              aria-describedby="ops-revoke-note-help"
              onChange={(event) => {
                setNote(event.target.value);
                if (event.target.value.trim()) setNoteMissing(false);
              }}
            />
            <p
              id="ops-revoke-note-help"
              className={noteMissing ? 'ops-fielderr' : 'ops-mute'}
            >
              {noteMissing
                ? 'Write what happened. It goes in the audit log and the owner’s email.'
                : 'Goes in the audit log and, in plain words, in the owner’s email.'}
            </p>
            <p className="ops-mute">
              The owner is emailed that TipMe staff revoked the key, with your
              words above. It’s recorded as you.
            </p>
            <div className="ops-acts">
              <HoldPill
                label="Hold to revoke"
                name={`Hold to revoke ${revoking.name}`}
                tone="bad"
                onDone={() => void doRevoke()}
              />
              <span className="ops-holdtip">
                Hold for a second, or press Enter
              </span>
              <button
                type="button"
                className="dp-pill ops-pill-chip"
                disabled={sending}
                onClick={() => setRevoking(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
