'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  ApiKeyMode,
  WebhookDeliveryView,
  WebhookEndpointView,
  WebhookEndpointWithSecret,
} from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import {
  deliveryTag,
  eventsLabel,
  hostPath,
  lastAnswer,
  madeOn,
  maskSecret,
  offSince,
  refusal,
  triesOf,
  whenAt,
} from '@/lib/developers/developer-words';
import { PosterSheet } from '../poster-sheet';
import type { DevContext } from './developers-frame';
import {
  endpointBody,
  EndpointFormBody,
  endpointErrors,
  endpointFormOf,
  type EndpointErrors,
  type EndpointForm,
} from './endpoint-form';
import { CodeStep } from './key-sheets';
import { isCodeRefusal, useAppCode } from './use-emailed-code';
import {
  Card,
  Failed,
  Head,
  Icon,
  LoadingCard,
  Mono,
  Pill,
  Reveal,
  useRevealHold,
  Slip,
  SubNav,
  Tag,
  useStepFocus,
} from './parts';

// D3's endpoint page (board D3.8–D3.13): the endpoint, its switch, Edit, Roll secret, Delete, "Send
// a test event" (owner's call 1: test endpoints only, a secondary action in the board's style), and
// its last 30 days of deliveries with Resend.

type Found =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'gone' }
  | { kind: 'ok'; endpoint: WebhookEndpointView };

/** The endpoint, looked for in the open modes (there is no single read: step 5 lists by mode). */
async function findEndpoint(
  id: string,
  modes: Record<ApiKeyMode, boolean>,
  first: ApiKeyMode,
): Promise<Found> {
  const order: ApiKeyMode[] =
    first === 'live' ? ['live', 'test'] : ['test', 'live'];
  let failed = false;
  for (const mode of order) {
    if (!modes[mode]) continue;
    const r = await developerApi.endpoints(mode);
    if (!r.ok) {
      failed = true;
      continue;
    }
    const endpoint = r.data.find((e) => e.id === id);
    if (endpoint) return { kind: 'ok', endpoint };
  }
  return { kind: failed ? 'failed' : 'gone' };
}

export function EndpointPage({ ctx, id }: { ctx: DevContext; id: string }) {
  const { overview, mode, setMode } = ctx;
  const router = useRouter();
  const [found, setFound] = useState<Found>({ kind: 'loading' });
  const [deliveries, setDeliveries] = useState<
    | { kind: 'loading' }
    | { kind: 'failed' }
    | { kind: 'ok'; data: WebhookDeliveryView[] }
  >({ kind: 'loading' });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    void findEndpoint(id, overview.modes, mode).then((f) => {
      if (live) setFound(f);
    });
    void developerApi.deliveries(id).then((r) => {
      if (live)
        setDeliveries(r.ok ? { kind: 'ok', data: r.data } : { kind: 'failed' });
    });
    return () => {
      live = false;
    };
    // The mode only picks where to look first: not a reason to read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, overview.modes, round]);

  const endpoint = found.kind === 'ok' ? found.endpoint : null;
  const epMode = endpoint?.mode ?? mode;
  // The switch here leaves for that mode's list.
  const sub = (
    <SubNav
      tab="d3"
      mode={epMode}
      setMode={(m) => {
        setMode(m);
        router.push(developerHref.webhooks);
      }}
    />
  );
  const back = (
    <Link className="dpd-back dp-rv" href={developerHref.webhooks}>
      <Icon name="back" />
      Webhooks
    </Link>
  );

  if (!endpoint)
    return (
      <>
        <Head
          pre={
            <>
              {sub}
              {back}
            </>
          }
          chip="Developers"
          hi={found.kind === 'gone' ? 'Endpoint not found' : 'Webhooks'}
        />
        {found.kind === 'loading' && (
          <LoadingCard label="Loading the endpoint" />
        )}
        {found.kind === 'failed' && (
          <Failed title="This endpoint didn’t load." onRetry={reload} />
        )}
        {found.kind === 'gone' && (
          <Slip tone="unsure" title="We couldn’t find that endpoint.">
            It may have been deleted. Go back to Webhooks to see the ones you
            have.
          </Slip>
        )}
      </>
    );
  return (
    <Endpoint
      key={endpoint.id}
      endpoint={endpoint}
      setEndpoint={(e) => setFound({ kind: 'ok', endpoint: e })}
      deliveries={deliveries}
      reloadDeliveries={() =>
        void developerApi.deliveries(id).then((r) => {
          if (r.ok) setDeliveries({ kind: 'ok', data: r.data });
        })
      }
      reload={reload}
      pre={
        <>
          {sub}
          {back}
        </>
      }
    />
  );
}

/** The URL without its scheme, with a break allowed after each slash (board: shop.example.com/<wbr>…). */
function UrlHead({ url }: { url: string }) {
  const parts = hostPath(url).split('/');
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <>
              /<wbr />
            </>
          )}
          {part}
        </Fragment>
      ))}
    </>
  );
}

function Endpoint({
  endpoint: e,
  setEndpoint,
  deliveries,
  reloadDeliveries,
  reload,
  pre,
}: {
  endpoint: WebhookEndpointView;
  setEndpoint: (e: WebhookEndpointView) => void;
  deliveries:
    | { kind: 'loading' }
    | { kind: 'failed' }
    | { kind: 'ok'; data: WebhookDeliveryView[] };
  reloadDeliveries: () => void;
  reload: () => void;
  pre: ReactNode;
}) {
  const router = useRouter();
  const failing = e.disabledReason === 'failing';
  const off = offSince(e);
  const [confirm, setConfirm] = useState<null | 'roll' | 'delete'>(null);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<{ tone: 'ok' | 'bad'; text: string }>({
    tone: 'ok',
    text: '',
  });
  const [sheet, setSheet] = useState<
    | null
    | 'edit'
    // A live one's emailed code, before its new address or secret.
    | 'code-edit'
    | 'code-roll'
    | { secret: WebhookEndpointWithSecret }
  >(null);
  const emailed = useAppCode();
  const [form, setForm] = useState<EndpointForm>(endpointFormOf(e));
  const [errors, setErrors] = useState<EndpointErrors>({});
  const [editRefusal, setEditRefusal] = useState('');
  // What opened a confirm or a sheet, for focus to go back to (fix round 1, I2 and M11).
  const trigger = useRef<HTMLElement | null>(null);
  useStepFocus(
    sheet === null ? null : typeof sheet === 'string' ? sheet : 'secret',
  );
  const backToTrigger = () => {
    const back = trigger.current;
    requestAnimationFrame(() => {
      if (back?.isConnected) back.focus();
    });
  };
  const hold = useRevealHold(
    sheet && typeof sheet !== 'string' ? sheet.secret.secret : null,
  );
  const closeSheet = () => {
    setSheet(null);
    backToTrigger();
  };
  const cancelConfirm = () => {
    setConfirm(null);
    backToTrigger();
  };

  const patch = async (body: { enabled: boolean }) => {
    setBusy(true);
    const r = await developerApi.updateEndpoint(e.id, body);
    setBusy(false);
    if (r.ok) {
      setEndpoint(r.data);
      setLine({ tone: 'ok', text: '' });
    } else setLine({ tone: 'bad', text: refusal(r) });
  };
  /** A refusal about the code stays under its field; true when it was one. */
  const codeRefused = (r: { code: string; fields?: string[] }): boolean => {
    if (!isCodeRefusal(r)) return false;
    emailed.setError(
      refusal(r.code === 'VALIDATION_FAILED' ? { code: 'CODE_INVALID' } : r),
    );
    return true;
  };
  const submitRoll = async () => {
    if (e.mode === 'test') return rollSecret();
    setBusy(true);
    const refused = await emailed.ask();
    setBusy(false);
    setConfirm(null);
    if (refused) setLine({ tone: 'bad', text: refused });
    else setSheet('code-roll');
  };
  const rollSecret = async (emailCode?: string) => {
    setBusy(true);
    const r = await developerApi.rollSecret(e.id, emailCode);
    setBusy(false);
    setConfirm(null);
    if (!r.ok) {
      if (emailCode && codeRefused(r)) return;
      if (emailCode) closeSheet();
      return setLine({ tone: 'bad', text: refusal(r) });
    }
    const { secret: _secret, ...view } = r.data;
    void _secret;
    setEndpoint(view);
    setSheet({ secret: r.data });
  };
  const remove = async () => {
    setBusy(true);
    const r = await developerApi.deleteEndpoint(e.id);
    setBusy(false);
    if (!r.ok) return setLine({ tone: 'bad', text: refusal(r) });
    router.push(developerHref.webhooks);
  };
  const testEvent = async () => {
    setBusy(true);
    setLine({ tone: 'ok', text: '' });
    const r = await developerApi.testEvent(e.id);
    setBusy(false);
    if (r.ok) {
      setLine({
        tone: 'ok',
        text: 'Test event sent. It shows in the deliveries below.',
      });
      reloadDeliveries();
    } else
      setLine({
        tone: 'bad',
        text:
          r.code === 'WEBHOOK_ENDPOINT_DISABLED'
            ? 'Turn this endpoint on before sending a test event.'
            : refusal(r),
      });
  };
  const submitEdit = async () => {
    const body = endpointBody(form, { edit: true });
    if (e.mode === 'test' || body.url === e.url) return save();
    setBusy(true);
    setErrors({});
    setEditRefusal('');
    const refused = await emailed.ask();
    setBusy(false);
    if (refused) setEditRefusal(refused);
    else setSheet('code-edit');
  };
  const save = async (emailCode?: string) => {
    setBusy(true);
    setEditRefusal('');
    const r = await developerApi.updateEndpoint(e.id, {
      ...endpointBody(form, { edit: true }),
      ...(emailCode ? { emailCode } : {}),
    });
    setBusy(false);
    if (r.ok) {
      setEndpoint(r.data);
      closeSheet();
      return;
    }
    if (emailCode && codeRefused(r)) return;
    setSheet('edit');
    const fields = endpointErrors(r);
    if (fields) return setErrors(fields);
    setErrors({});
    setEditRefusal(refusal(r));
  };

  const recent = deliveries.kind === 'ok' ? deliveries.data.slice(0, 5) : [];
  const answered = recent.filter((d) => d.status === 'succeeded').length;
  const say = failing ? (
    <>
      TipMe turned this off: every delivery failed for <em>3 days</em>.
    </>
  ) : recent.length ? (
    <>
      Your server answered{' '}
      <em>
        {answered} of the last {recent.length}
      </em>{' '}
      {recent.length === 1 ? 'delivery' : 'deliveries'}.
    </>
  ) : (
    <>
      Nothing has been sent here <em>yet</em>.
    </>
  );

  return (
    <>
      <Head
        pre={pre}
        chip={e.mode === 'live' ? 'Live endpoint' : 'Test endpoint'}
        hi={<UrlHead url={e.url} />}
        say={say}
      />
      {e.disabledReason && (
        <>
          <Slip
            tone="error"
            title={
              failing
                ? 'TipMe turned this endpoint off.'
                : 'TipMe turned this off when your account was recovered.'
            }
            actions={
              <Pill
                tone="k"
                sm
                busy={busy}
                onClick={() => void patch({ enabled: true })}
              >
                Turn it back on
              </Pill>
            }
          >
            {failing
              ? 'Every delivery failed for 3 days with no success in between, so TipMe turned this endpoint off and emailed you. Fix your server, then turn it back on.'
              : 'Check the address is yours before you turn it on again.'}{' '}
            Events from while it was off won’t be sent to it later: read them
            with <Mono>GET /v1/events</Mono>.
          </Slip>
          <div className="dpd-gap" />
        </>
      )}
      <Card label="Endpoint">
        <dl className="dpd-kv plain">
          <div>
            <dt>Address</dt>
            <dd>
              <span className="dpd-url">{e.url}</span>
            </dd>
          </div>
          <div>
            <dt>Events</dt>
            <dd>
              {e.events[0] === '*' ? 'Every event' : eventsLabel(e.events)}
            </dd>
          </div>
          <div>
            <dt>Description</dt>
            <dd>{e.description || 'None'}</dd>
          </div>
          <div>
            <dt>Added</dt>
            <dd>{madeOn(e.createdAt)}</dd>
          </div>
          {/* When it went off (review of #545): only while it's off, and known. */}
          {off && (
            <div>
              <dt>Turned off</dt>
              <dd>{off}</dd>
            </div>
          )}
          <div>
            <dt>Signing secret</dt>
            <dd>
              <Mono>{maskSecret(e.secretLast4)}</Mono>
              {e.previousSecretUntil && (
                <small>
                  Old secret still signs until {whenAt(e.previousSecretUntil)}
                </small>
              )}
            </dd>
          </div>
        </dl>
        <div style={{ marginTop: 14 }}>
          <div className="dpd-swrow">
            <button
              type="button"
              className="dpd-sw"
              role="switch"
              aria-checked={e.enabled}
              aria-label="Endpoint on"
              disabled={busy}
              onClick={() => void patch({ enabled: !e.enabled })}
            />
            <span>{e.enabled ? `On: gets ${e.mode} events` : 'Off'}</span>
          </div>
          <p className="dpd-hint">
            Turning it off stops new events, and deliveries still waiting for it
            won’t be sent.
          </p>
          <div className="dpd-btns" style={{ marginTop: 12 }}>
            <Pill
              tone="ghost"
              sm
              onClick={(event) => {
                trigger.current = event.currentTarget;
                setForm(endpointFormOf(e));
                setErrors({});
                setEditRefusal('');
                setSheet('edit');
              }}
            >
              Edit
            </Pill>
            <Pill
              tone="ghost"
              sm
              onClick={(event) => {
                trigger.current = event.currentTarget;
                setConfirm('roll');
              }}
            >
              Roll secret
            </Pill>
            {e.mode === 'test' && (
              <Pill
                tone="ghost"
                sm
                busy={busy}
                onClick={() => void testEvent()}
              >
                Send a test event
              </Pill>
            )}
            <Pill
              tone="danger"
              sm
              onClick={(event) => {
                trigger.current = event.currentTarget;
                setConfirm('delete');
              }}
            >
              Delete
            </Pill>
          </div>
          <p
            className={`dpd-status${line.text ? ` ${line.tone}` : ''}`}
            role={line.tone === 'bad' ? 'alert' : 'status'}
            style={{ marginTop: line.text ? 12 : 0 }}
          >
            {line.text}
          </p>
          {confirm && (
            <div
              style={{ marginTop: 12 }}
              onKeyDown={(k) => {
                if (k.key === 'Escape' && !busy) cancelConfirm();
              }}
            >
              {confirm === 'roll' ? (
                <Slip
                  tone="unsure"
                  label="Roll the signing secret"
                  title="Roll the signing secret?"
                  actions={
                    <>
                      <Pill
                        tone="k"
                        sm
                        autoFocus
                        busy={busy}
                        onClick={() => void submitRoll()}
                      >
                        Yes, roll it
                      </Pill>
                      <Pill tone="ghost" sm onClick={cancelConfirm}>
                        Cancel
                      </Pill>
                    </>
                  }
                >
                  You get a new secret, shown once. The old one keeps signing
                  for 24 hours, so each delivery carries both signatures while
                  you switch your server over.
                </Slip>
              ) : (
                <Slip
                  tone="error"
                  label="Delete this endpoint"
                  title="Delete this endpoint?"
                  actions={
                    <>
                      <Pill
                        tone="k"
                        sm
                        autoFocus
                        busy={busy}
                        onClick={() => void remove()}
                      >
                        Yes, delete it
                      </Pill>
                      <Pill tone="ghost" sm onClick={cancelConfirm}>
                        Cancel
                      </Pill>
                    </>
                  }
                >
                  It stops getting events at once, and deliveries still waiting
                  for it won’t be sent. This can’t be undone.
                </Slip>
              )}
            </div>
          )}
        </div>
      </Card>
      <h2 className="dpd-sech dp-rv">
        Deliveries, last <em>30 days</em>.
      </h2>
      <Deliveries
        endpoint={e}
        deliveries={deliveries}
        reload={reload}
        reloadDeliveries={reloadDeliveries}
      />
      <PosterSheet
        open={sheet !== null}
        onClose={closeSheet}
        busy={busy}
        {...hold.sheet}
        title={
          sheet === 'edit'
            ? 'Edit endpoint'
            : typeof sheet === 'string'
              ? 'Check your email'
              : sheet
                ? 'New signing secret'
                : ''
        }
        testId="dpd-ep-sheet"
      >
        {sheet === 'edit' && (
          <EndpointFormBody
            mode={e.mode}
            form={form}
            setForm={setForm}
            errors={errors}
            top={
              editRefusal ? (
                <Slip tone="error" alert>
                  {editRefusal}
                </Slip>
              ) : undefined
            }
            submit="Save"
            busy={busy}
            onSubmit={() => void submitEdit()}
            onCancel={closeSheet}
          />
        )}
        {(sheet === 'code-edit' || sheet === 'code-roll') && (
          <CodeStep
            email={emailed.email}
            purpose="webhook"
            submit={sheet === 'code-edit' ? 'Save' : 'Roll secret'}
            code={emailed.code}
            setCode={emailed.setCode}
            error={emailed.error}
            note={emailed.note}
            busy={busy}
            onSubmit={() => {
              const code = emailed.ready();
              if (code)
                void (sheet === 'code-edit' ? save(code) : rollSecret(code));
            }}
            onResend={() => void emailed.resend()}
          />
        )}
        {sheet && typeof sheet !== 'string' && (
          <Reveal
            label="Signing secret"
            value={sheet.secret.secret}
            what="secret"
            onDone={closeSheet}
            {...hold.reveal}
            after={
              sheet.secret.previousSecretUntil ? (
                <p className="dpd-hint">
                  Your old secret keeps signing until{' '}
                  {whenAt(sheet.secret.previousSecretUntil)}. Each delivery
                  carries both signatures until then.
                </p>
              ) : undefined
            }
          />
        )}
      </PosterSheet>
    </>
  );
}

function Deliveries({
  endpoint,
  deliveries,
  reload,
  reloadDeliveries,
}: {
  endpoint: WebhookEndpointView;
  deliveries:
    | { kind: 'loading' }
    | { kind: 'failed' }
    | { kind: 'ok'; data: WebhookDeliveryView[] };
  reload: () => void;
  reloadDeliveries: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [line, setLine] = useState('');
  const failing = endpoint.disabledReason === 'failing';
  const resend = async (d: WebhookDeliveryView) => {
    setBusy(d.id);
    setLine('');
    const r = await developerApi.resend(endpoint.id, d.id);
    setBusy(null);
    if (r.ok) {
      setLine(`${d.eventType} is on its way again.`);
      reloadDeliveries();
    } else setLine(refusal(r));
  };
  if (deliveries.kind === 'loading')
    return <LoadingCard label="Loading deliveries" />;
  if (deliveries.kind === 'failed')
    return <Failed title="The deliveries didn’t load." onRetry={reload} />;
  if (deliveries.data.length === 0)
    return (
      <Card label="Deliveries">
        <p className="dpd-p">No deliveries in the last 30 days.</p>
      </Card>
    );
  return (
    <Card label="Deliveries">
      <p
        className="dpd-status"
        role="status"
        style={{ marginBottom: line ? 12 : 0 }}
      >
        {line}
      </p>
      <div className="dpd-gt">
        <table>
          <caption>
            Newest first. Retries after 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, 24
            h and 24 h.
          </caption>
          <thead>
            <tr>
              <th>Event</th>
              <th>Status</th>
              <th>Tries</th>
              <th>Last answer</th>
              <th>Last tried</th>
              <th>Next try</th>
              <th>
                <span className="dpd-sr">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {deliveries.data.map((d) => {
              const isOpen = open === d.id;
              const tag = deliveryTag(d.status);
              const answer = lastAnswer(d);
              const rowId = `dpd-dlv-${d.id}`;
              const waiting = d.status === 'pending' && !failing;
              return (
                <Fragment key={d.id}>
                  <tr className={isOpen ? 'open' : undefined}>
                    <td className="lead" data-label="Event">
                      {d.lastResponse ? (
                        <button
                          type="button"
                          className="dpd-evbtn"
                          aria-expanded={isOpen}
                          aria-controls={rowId}
                          onClick={() => setOpen(isOpen ? null : d.id)}
                        >
                          {d.eventType}
                          <span className="dpd-sr">: your server’s answer</span>
                        </button>
                      ) : (
                        <b>{d.eventType}</b>
                      )}
                      <br />
                      <code>{d.eventId}</code>
                    </td>
                    <td className="amt" data-label="Status">
                      {failing && d.status === 'pending' ? (
                        <Tag tone="bad">Failed</Tag>
                      ) : (
                        <Tag tone={tag.tone} dot={tag.dot}>
                          {tag.text}
                        </Tag>
                      )}
                    </td>
                    <td data-label="Tries">{triesOf(d)}</td>
                    <td className="st" data-label="Last answer">
                      {/^\d/.test(answer) ? <b>{answer}</b> : answer}
                    </td>
                    <td data-label="Last tried">
                      {d.lastAttemptAt ? whenAt(d.lastAttemptAt) : '—'}
                    </td>
                    <td data-label="Next try">
                      {!failing && d.status === 'pending' && d.nextAttemptAt
                        ? whenAt(d.nextAttemptAt)
                        : '—'}
                    </td>
                    <td data-label="">
                      {waiting ? (
                        <span className="dpd-hint">Waiting to send</span>
                      ) : isOpen ? (
                        <Pill tone="ghost" sm onClick={() => setOpen(null)}>
                          Hide
                        </Pill>
                      ) : (
                        <Pill
                          tone="ghost"
                          sm
                          busy={busy === d.id}
                          onClick={() => void resend(d)}
                        >
                          Resend
                          <span className="dpd-sr"> {d.eventType}</span>
                        </Pill>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="open" id={rowId}>
                      <td
                        colSpan={7}
                        data-label="Your server’s last answer (first 1 KB)"
                      >
                        <pre className="dpd-resp">
                          {d.lastStatusCode !== null
                            ? `HTTP ${d.lastStatusCode}\n`
                            : ''}
                          {d.lastResponse}
                        </pre>
                        <div className="dpd-btns" style={{ marginTop: 10 }}>
                          <Pill
                            tone="p"
                            sm
                            busy={busy === d.id}
                            onClick={() => void resend(d)}
                          >
                            Resend
                          </Pill>
                          <span className="dpd-hint">
                            Resend sends it again as if new. Its tries start
                            again.
                          </span>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
