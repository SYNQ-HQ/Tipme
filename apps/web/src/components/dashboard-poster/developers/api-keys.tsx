'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  ApiKeyMode,
  ApiKeyRollOld,
  ApiKeyView,
  ApiKeyWithSecret,
  DeveloperUsage,
} from '@tipme/contracts';
import { AccountContext } from '@/components/account/account-context';
import { developerApi } from '@/lib/developers/developer-api';
import { dateTimeOf } from '@/lib/lagos-time';
import {
  keyFieldErrors,
  madeOn,
  maskKey,
  planName,
  refusal,
  whenAt,
  whenUsed,
} from '@/lib/developers/developer-words';
import {
  checkKeyForm,
  defaultKeyForm,
  keyBody,
  keyCounts,
  keyLimit,
  livePause,
  rollEndsAt,
  splitKeys,
  type KeyForm,
} from '@/lib/developers/key-form';
import { PosterSheet } from '../poster-sheet';
import { DevelopersFrame, type DevContext } from './developers-frame';
import {
  CodeStep,
  fieldsStatus,
  KeyReveal,
  MakeKeyForm,
  RollForm,
  type FieldErrors,
} from './key-sheets';
import {
  Card,
  DocLink,
  docs,
  Failed,
  Head,
  Icon,
  LiveClosed,
  LoadingCard,
  Mono,
  Pill,
  Slip,
  Stamp,
  Tag,
  useRevealHold,
  useStepFocus,
} from './parts';

// D2 API keys (board D2, approved 18 Dec 2026): L1 calm, a list; the stamps count keys against the
// plan. Make (a live key after the emailed code, D2.7), shown once (D2.8), details, roll (D2.10; a
// live roll shows the code step first, controller's ruling), revoke, the limit (D2.12) and a pause.
// No key editing (owner's call 4).

export function ApiKeysScreen() {
  return (
    <DevelopersFrame tab="d2" testId="developers-keys">
      {(ctx) => <Keys ctx={ctx} />}
    </DevelopersFrame>
  );
}

type Read<T> =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ok'; data: T };

type Sheet =
  | null
  | { step: 'make' }
  | { step: 'code'; purpose: 'make' }
  | { step: 'code'; purpose: 'roll'; key: ApiKeyView }
  | { step: 'roll'; key: ApiKeyView; code?: string }
  | { step: 'reveal'; made: ApiKeyWithSecret; previous?: ApiKeyView };

function Keys({ ctx }: { ctx: DevContext }) {
  const { mode, setMode, open, overview, sub } = ctx;
  const email = useContext(AccountContext)?.account?.email ?? null;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [keys, setKeys] = useState<Read<ApiKeyView[]>>({ kind: 'loading' });
  const [usage, setUsage] = useState<DeveloperUsage | null>(null);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);

  useEffect(() => {
    if (!open) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state shows while the read runs
    setKeys({ kind: 'loading' });
    void developerApi.keys(mode).then((r) => {
      if (live)
        setKeys(r.ok ? { kind: 'ok', data: r.data } : { kind: 'failed' });
    });
    return () => {
      live = false;
    };
  }, [mode, open, round]);
  // The plan's numbers and the live keys held, for the live stamps, the limit slip (D2.12) and the
  // pause, whichever mode the list shows. In Live mode the list itself is the live keys, so they
  // aren't read twice (fix round 1, M2).
  const [otherLive, setOtherLive] = useState<ApiKeyView[] | null>(null);
  // The plan's numbers don't change with the mode shown, so a switch doesn't read them again
  // (re-review N3).
  useEffect(() => {
    if (!overview.modes.live) return;
    let live = true;
    void developerApi.usage('live').then((r) => {
      if (live && r.ok) setUsage(r.data);
    });
    return () => {
      live = false;
    };
  }, [overview.modes.live, round]);
  useEffect(() => {
    if (!overview.modes.live || mode === 'live') return;
    let live = true;
    void developerApi.keys('live').then((r) => {
      if (live && r.ok) setOtherLive(r.data);
    });
    return () => {
      live = false;
    };
  }, [overview.modes.live, mode, round]);
  const liveList =
    mode === 'live' ? (keys.kind === 'ok' ? keys.data : null) : otherLive;

  // Sheets and their state.
  const [sheet, setSheet] = useState<Sheet>(null);
  const [form, setForm] = useState<KeyForm>(defaultKeyForm('test'));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [makeRefusal, setMakeRefusal] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [codeNote, setCodeNote] = useState('');
  const [old, setOld] = useState<ApiKeyRollOld>('keep_24h');
  const [rollRefusal, setRollRefusal] = useState('');
  const [busy, setBusy] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  useStepFocus(
    sheet
      ? sheet.step === 'code'
        ? `code-${sheet.purpose}`
        : sheet.step
      : null,
  );

  const openMake = useCallback(
    (forMode: ApiKeyMode) => {
      opener.current = document.activeElement as HTMLElement | null;
      setForm(
        defaultKeyForm(
          forMode === 'live' && overview.modes.live ? 'live' : 'test',
        ),
      );
      setErrors({});
      setMakeRefusal('');
      setSheet({ step: 'make' });
    },
    [overview.modes.live],
  );
  // D1's "Make a test key" and "Make a live key" land here with ?make=.
  const asked = params.get('make');
  useEffect(() => {
    if (asked !== 'test' && asked !== 'live') return;
    if (asked !== mode && overview.modes[asked]) setMode(asked);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a ?make or ?add link opens its sheet once, then the query is dropped
    openMake(asked);
    router.replace(pathname);
  }, [asked, mode, openMake, overview.modes, pathname, router, setMode]);

  const hold = useRevealHold(sheet?.step === 'reveal' ? sheet.made.key : null);
  const close = () => {
    setSheet(null);
    setCode('');
    setCodeError('');
    setCodeNote('');
    // Back to the button that opened the sheet (fix round 1, I2). The dialog does this itself only
    // when that button still had focus when it opened; a live roll's Roll is busy by then.
    const back = opener.current;
    opener.current = null;
    requestAnimationFrame(() => {
      if (back?.isConnected) back.focus();
      // A rolled key's row (and its Roll) is gone by then: the page heading instead.
      else if (back) {
        const heading = document.getElementById('dpd-hi');
        if (heading) {
          heading.tabIndex = -1;
          heading.focus();
        }
      }
    });
  };

  const limit =
    form.mode === 'live' && liveList
      ? keyLimit(liveList, usage, form.kind)
      : null;

  const [listRefusal, setListRefusal] = useState('');

  const make = async (emailCode?: string) => {
    setBusy(true);
    const r = await developerApi.makeKey(keyBody(form, emailCode));
    setBusy(false);
    if (r.ok) {
      setSheet({ step: 'reveal', made: r.data });
      setCode('');
      reload();
      return;
    }
    if (
      r.code === 'CODE_INVALID' ||
      (r.code === 'VALIDATION_FAILED' && r.fields?.includes('emailCode'))
    ) {
      setCodeError(refusal({ code: 'CODE_INVALID' }));
      return;
    }
    if (r.code === 'VALIDATION_FAILED' && r.fields?.length) {
      const placed = keyFieldErrors(r.fields, form.mode, form.origins);
      setErrors(placed);
      // A field the form doesn't show (fix round 1, M4): say the API's words instead.
      setMakeRefusal(Object.keys(placed).length ? '' : refusal(r));
      setSheet({ step: 'make' });
      return;
    }
    if (r.code === 'API_KEY_LIMIT') {
      // The limit slip (D2.12) says it, with the counts, once the lists are read again; the API's
      // words show until then, and stay if the counts still disagree (fix round 1, M3).
      reload();
      setMakeRefusal(refusal(r));
      setSheet({ step: 'make' });
      return;
    }
    if (
      sheet?.step === 'code' &&
      (r.code === 'SIGN_IN_LOCKED' || r.code === 'CODE_EXPIRED')
    ) {
      setCodeError(refusal(r));
      return;
    }
    setMakeRefusal(refusal(r));
    setSheet({ step: 'make' });
  };

  const submitMake = async () => {
    setMakeRefusal('');
    const fields = checkKeyForm(form);
    if (fields.length) {
      setErrors(keyFieldErrors(fields, form.mode, form.origins));
      return;
    }
    setErrors({});
    if (form.mode === 'test') return make();
    setBusy(true);
    const r = await developerApi.keyCode();
    setBusy(false);
    if (!r.ok) return setMakeRefusal(refusal(r));
    setCode('');
    setCodeError('');
    setCodeNote('');
    setSheet({ step: 'code', purpose: 'make' });
  };

  const startRoll = async (key: ApiKeyView, from: HTMLElement | null) => {
    opener.current = from;
    setOld('keep_24h');
    setRollRefusal('');
    setListRefusal('');
    if (key.mode === 'test') return setSheet({ step: 'roll', key });
    setBusy(true);
    const r = await developerApi.keyCode();
    setBusy(false);
    if (!r.ok) return setListRefusal(refusal(r));
    setCode('');
    setCodeError('');
    setCodeNote('');
    setSheet({ step: 'code', purpose: 'roll', key });
  };

  const roll = async (key: ApiKeyView, emailCode?: string) => {
    setBusy(true);
    const r = await developerApi.rollKey(key.id, {
      old,
      ...(emailCode ? { emailCode } : {}),
    });
    setBusy(false);
    if (r.ok) {
      const { previous, ...made } = r.data;
      setSheet({ step: 'reveal', made, previous });
      setCode('');
      reload();
      return;
    }
    if (r.code === 'CODE_INVALID' && key.mode === 'live') {
      setCodeError(refusal(r));
      setSheet({ step: 'code', purpose: 'roll', key });
      return;
    }
    if (
      key.mode === 'live' &&
      r.code === 'VALIDATION_FAILED' &&
      r.fields?.includes('emailCode')
    ) {
      setCodeError(refusal({ code: 'CODE_INVALID' }));
      setSheet({ step: 'code', purpose: 'roll', key });
      return;
    }
    if (
      (r.code === 'SIGN_IN_LOCKED' || r.code === 'CODE_EXPIRED') &&
      key.mode === 'live'
    ) {
      setCodeError(refusal(r));
      setSheet({ step: 'code', purpose: 'roll', key });
      return;
    }
    setRollRefusal(
      refusal(r, {
        endsAt: keys.kind === 'ok' ? rollEndsAt(keys.data, key) : null,
      }),
    );
  };

  const resend = async () => {
    setCodeNote('');
    setBusy(true);
    const r = await developerApi.keyCode();
    setBusy(false);
    setCodeNote(r.ok ? 'We sent a new code.' : refusal(r));
  };

  // Rows: details, revoke confirm.
  const [details, setDetails] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const revoke = async (key: ApiKeyView) => {
    setRevokeBusy(true);
    const r = await developerApi.revokeKey(key.id);
    setRevokeBusy(false);
    if (!r.ok) return setListRefusal(refusal(r));
    setRevoking(null);
    reload();
    // The row that held focus is gone (fix round 1, M11).
    const heading = document.getElementById('dpd-hi');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  };

  const working = keys.kind === 'ok' ? splitKeys(keys.data).working : [];
  const ended = keys.kind === 'ok' ? splitKeys(keys.data).ended : [];
  const counts =
    keys.kind === 'ok' ? keyCounts(keys.data) : { secret: 0, publishable: 0 };
  const plan = usage?.plan ?? null;
  const stamps =
    mode === 'live' ? (
      <>
        <Stamp
          label="Live secret keys"
          value={
            plan
              ? `${counts.secret} of ${usage!.plans[plan].live_secret_keys}`
              : counts.secret
          }
          small={plan ? `${planName(plan)} plan` : undefined}
        />
        <Stamp label="Publishable keys" value={counts.publishable} white />
      </>
    ) : (
      <Stamp
        label="Test keys"
        value={working.length}
        small="Same for every plan"
      />
    );
  // A failed-payment pause holds every live key at once (step 6a, m1): said once (fix round 1, I1).
  const pausedUntil = liveList ? livePause(liveList) : null;

  const head = (
    <Head
      pre={sub}
      chip="Developers"
      hi="API keys"
      say={
        mode === 'live' ? (
          <>
            Live keys take <em>real tips</em>. Each works only for your own
            pages.
          </>
        ) : (
          <>
            Test keys <em>never touch real money</em>. Each works only for your
            own pages.
          </>
        )
      }
      acts={
        open ? (
          <Pill tone="p" icon="plus" onClick={() => openMake(mode)}>
            Make a key
          </Pill>
        ) : undefined
      }
      stamps={open && keys.kind === 'ok' ? stamps : undefined}
    />
  );

  const sheetTitle =
    sheet?.step === 'make'
      ? 'Make a key'
      : sheet?.step === 'code'
        ? 'Check it’s you'
        : sheet?.step === 'reveal'
          ? 'Your new key'
          : sheet?.step === 'roll'
            ? `Roll ${sheet.key.name}`
            : '';

  if (!open)
    return (
      <>
        {head}
        <LiveClosed what="Live keys" onTest={() => setMode('test')} />
      </>
    );

  return (
    <>
      {head}
      {keys.kind === 'loading' && <LoadingCard label="Loading your keys" />}
      {keys.kind === 'failed' && (
        <Failed title="Your keys didn’t load." onRetry={reload} />
      )}
      {keys.kind === 'ok' && (
        <>
          {listRefusal && (
            <>
              <Slip tone="error" alert>
                {listRefusal}
              </Slip>
              <div className="dpd-gap" />
            </>
          )}
          {mode === 'live' && pausedUntil && (
            <>
              <Slip
                tone="waiting"
                title={`Your live keys are paused until ${dateTimeOf(pausedUntil)}.`}
              >
                Many payments from your live checkouts failed in the last hour,
                so TipMe paused your live keys for 24 hours. Until then they
                can’t start live checkouts, and their open checkouts can’t be
                paid. Their other calls still work. A key made now starts paused
                too. If you think this is a mistake,{' '}
                <Link className="dpd-link" href="/dashboard/help">
                  get help
                </Link>
                .
              </Slip>
              <div className="dpd-gap" />
            </>
          )}
          {working.length === 0 ? (
            <Card label={mode === 'live' ? 'Live keys' : 'Test keys'}>
              <div className="dpd-empty">
                {mode === 'live' ? (
                  <>
                    <b>No live keys yet.</b>
                    <p className="dpd-p">
                      Make a live key. We email you a code first.
                    </p>
                    <div className="dpd-btns">
                      <Pill
                        tone="p"
                        sm
                        icon="plus"
                        onClick={() => openMake('live')}
                      >
                        Make a live key
                      </Pill>
                      <DocLink href={docs.keys}>
                        Read: API keys and scopes
                      </DocLink>
                    </div>
                  </>
                ) : (
                  <>
                    <b>No test keys yet.</b>
                    <p className="dpd-p">
                      Make a test secret key, then call <Mono>GET /v1/me</Mono>{' '}
                      with it to check it works.
                    </p>
                    <div className="dpd-btns">
                      <Pill
                        tone="p"
                        sm
                        icon="plus"
                        onClick={() => openMake('test')}
                      >
                        Make a test key
                      </Pill>
                      <DocLink href={docs.keys}>
                        Read: API keys and scopes
                      </DocLink>
                    </div>
                  </>
                )}
              </div>
            </Card>
          ) : (
            <Card label={mode === 'live' ? 'Live keys' : 'Test keys'}>
              {working.map((k) => (
                <KeyRow
                  key={k.id}
                  k={k}
                  open={details === k.id}
                  onDetails={() => setDetails(details === k.id ? null : k.id)}
                  revoking={revoking === k.id}
                  onRevoke={() => setRevoking(k.id)}
                  onRevokeCancel={() => setRevoking(null)}
                  onRevokeYes={() => void revoke(k)}
                  revokeBusy={revokeBusy}
                  onRoll={(from) => void startRoll(k, from)}
                  rollBusy={busy && sheet === null}
                />
              ))}
            </Card>
          )}
          {ended.length > 0 && (
            <Card title="Revoked">
              {ended.map((k) => (
                <div className="dpd-row" key={k.id}>
                  <span className="dpd-ki k" aria-hidden="true">
                    <Icon name="lock" />
                  </span>
                  <span className="dpd-txt">
                    <b>{k.name}</b>
                    <small>
                      <Mono>{maskKey(k.prefix, k.last4)}</Mono> ·{' '}
                      {k.kind === 'secret' ? 'Secret' : 'Publishable'} · Revoked{' '}
                      {madeOn(k.revokedAt ?? k.createdAt)}
                    </small>
                  </span>
                </div>
              ))}
              <p className="dpd-hint">
                Revoked keys don’t count towards your limit.
              </p>
            </Card>
          )}
        </>
      )}
      <PosterSheet
        open={sheet !== null}
        onClose={close}
        title={sheetTitle}
        busy={busy}
        {...hold.sheet}
        className="dpd-sheet"
        testId="dpd-key-sheet"
      >
        {sheet?.step === 'make' && (
          <MakeKeyForm
            form={form}
            setForm={(next) => {
              setForm(next);
              if (next.mode !== form.mode || next.kind !== form.kind)
                setMakeRefusal('');
            }}
            liveOpen={overview.modes.live}
            errors={errors}
            status={fieldsStatus(errors)}
            limit={limit}
            busy={busy}
            refusal={limit?.full ? '' : makeRefusal}
            onSubmit={() => void submitMake()}
            onCancel={close}
          />
        )}
        {sheet?.step === 'code' && (
          <CodeStep
            email={email}
            purpose={sheet.purpose}
            code={code}
            setCode={(c) => {
              setCode(c);
              setCodeError('');
            }}
            error={codeError}
            note={codeNote}
            busy={busy}
            onSubmit={() => {
              if (!/^\d{6}$/.test(code)) {
                setCodeError('Enter the 6-digit code we emailed you.');
                return;
              }
              if (sheet.purpose === 'make') void make(code);
              else setSheet({ step: 'roll', key: sheet.key, code });
            }}
            onResend={() => void resend()}
          />
        )}
        {sheet?.step === 'roll' && (
          <RollForm
            old={old}
            setOld={setOld}
            refusal={rollRefusal}
            busy={busy}
            onSubmit={() => void roll(sheet.key, sheet.code)}
            onCancel={close}
          />
        )}
        {sheet?.step === 'reveal' && (
          <KeyReveal
            made={sheet.made}
            previous={sheet.previous}
            onDone={close}
            hold={hold.reveal}
          />
        )}
      </PosterSheet>
    </>
  );
}

function KeyRow({
  k,
  open,
  onDetails,
  revoking,
  onRevoke,
  onRevokeCancel,
  onRevokeYes,
  revokeBusy,
  onRoll,
  rollBusy,
}: {
  k: ApiKeyView;
  open: boolean;
  onDetails: () => void;
  revoking: boolean;
  onRevoke: () => void;
  onRevokeCancel: () => void;
  onRevokeYes: () => void;
  revokeBusy: boolean;
  onRoll: (from: HTMLElement | null) => void;
  rollBusy: boolean;
}) {
  const pk = k.kind === 'publishable';
  const used = whenUsed(k.lastUsedAt);
  const detailsId = `dpd-key-${k.id}`;
  const revokeRef = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <div className="dpd-row" data-key={k.id}>
        <span className={`dpd-ki${pk ? ' k' : ''}`} aria-hidden="true">
          <Icon name={pk ? 'ext' : 'lock'} />
        </span>
        <span className="dpd-txt">
          <b>
            {k.name}{' '}
            {k.pausedUntil && (
              <Tag tone="warn" dot>
                Paused
              </Tag>
            )}
            {k.status === 'expiring' && k.expiresAt && (
              <Tag tone="warn" dot>
                Stops {whenAt(k.expiresAt)}
              </Tag>
            )}
          </b>
          <small>
            <Mono>{maskKey(k.prefix, k.last4)}</Mono> ·{' '}
            {pk ? 'Publishable' : 'Secret'} · {k.scopes.length}{' '}
            {k.scopes.length === 1 ? 'scope' : 'scopes'}
          </small>
          <small>
            Made {madeOn(k.createdAt)} ·{' '}
            {k.lastUsedAt
              ? `Last used ${used.charAt(0).toLowerCase() + used.slice(1)}`
              : used}
          </small>
        </span>
        <div className="dpd-btns">
          <Pill
            tone="ghost"
            sm
            onClick={onDetails}
            aria-expanded={open}
            aria-controls={detailsId}
          >
            {open ? 'Hide details' : 'Details'}
          </Pill>
          {k.status === 'active' && (
            <Pill
              tone="ghost"
              sm
              onClick={(event) => onRoll(event.currentTarget)}
              busy={rollBusy}
            >
              Roll
            </Pill>
          )}
          <button
            ref={revokeRef}
            type="button"
            className="dpd-pill danger sm"
            onClick={onRevoke}
          >
            Revoke
          </button>
        </div>
      </div>
      {open && (
        <div id={detailsId}>
          <dl className="dpd-kv">
            <div>
              <dt>Scopes</dt>
              <dd className="dpd-meta">
                {k.scopes.map((s) => (
                  <Mono key={s}>{s}</Mono>
                ))}
              </dd>
            </div>
            <div>
              <dt>{pk ? 'Allowed websites' : 'Works from'}</dt>
              <dd className="dpd-meta">
                {pk
                  ? k.allowedOrigins.map((o) => <Mono key={o}>{o}</Mono>)
                  : 'Servers only. Refused from a browser.'}
              </dd>
            </div>
            <div>
              <dt>Return URLs</dt>
              <dd className="dpd-meta">
                {k.returnUrls.length
                  ? k.returnUrls.map((u) => <Mono key={u}>{u}</Mono>)
                  : 'None'}
              </dd>
            </div>
          </dl>
          <p className="dpd-hint" style={{ marginBottom: 14 }}>
            A key can’t be changed. To change its scopes, websites or return
            URLs, make a new key and revoke this one.
          </p>
        </div>
      )}
      {revoking && (
        <RevokeSlip
          k={k}
          busy={revokeBusy}
          onYes={onRevokeYes}
          onCancel={() => {
            onRevokeCancel();
            requestAnimationFrame(() => revokeRef.current?.focus());
          }}
        />
      )}
    </>
  );
}

function RevokeSlip({
  k,
  busy,
  onYes,
  onCancel,
}: {
  k: ApiKeyView;
  busy: boolean;
  onYes: () => void;
  onCancel: () => void;
}) {
  const yes = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    yes.current?.querySelector('button')?.focus();
  }, []);
  return (
    <div
      ref={yes}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) onCancel();
      }}
    >
      <Slip
        tone="error"
        label={`Revoke ${k.name}`}
        title={`Revoke ${k.name}?`}
        actions={
          <>
            <Pill tone="k" sm onClick={onYes} busy={busy}>
              Yes, revoke it
            </Pill>
            <Pill tone="ghost" sm onClick={onCancel} disabled={busy}>
              Cancel
            </Pill>
          </>
        }
      >
        It stops working at once, everywhere it’s used. This can’t be undone.
        {k.mode === 'live'
          ? ' Live events are recorded only while you hold a live key that isn’t revoked.'
          : ''}
      </Slip>
    </div>
  );
}
