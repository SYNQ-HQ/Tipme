'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DeveloperUsage,
  WebhookEndpointView,
  WebhookEndpointWithSecret,
} from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import {
  eventsLabel,
  hostPath,
  madeOn,
  modeName,
  planName,
  refusal,
} from '@/lib/developers/developer-words';
import { PosterSheet } from '../poster-sheet';
import { DevelopersFrame, type DevContext } from './developers-frame';
import {
  blankEndpoint,
  endpointBody,
  EndpointFormBody,
  endpointErrors,
  EndpointLimitSlip,
  type EndpointErrors,
  type EndpointForm,
} from './endpoint-form';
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
  Reveal,
  useRevealHold,
  Slip,
  Stamp,
  Tag,
  useStepFocus,
} from './parts';
import { CodeStep } from './key-sheets';
import { isCodeRefusal, useAppCode } from './use-emailed-code';
import { EndpointPage } from './webhook-endpoint';

// D3 Webhooks (board D3, approved 18 Dec 2026): L1 calm, a list of endpoints; an endpoint's own page
// (?id=) holds its deliveries (L0). Step 5's routes, and "Send a test event" (owner's call 1) on the
// endpoint page.

export function WebhooksScreen() {
  const id = useSearchParams().get('id');
  return (
    <DevelopersFrame tab="d3" testId="developers-webhooks">
      {(ctx) =>
        id ? <EndpointPage ctx={ctx} id={id} /> : <Webhooks ctx={ctx} />
      }
    </DevelopersFrame>
  );
}

type Read<T> =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ok'; data: T };

/** An endpoint's state tag (board epRow). */
export function EndpointState({ e }: { e: WebhookEndpointView }) {
  if (e.disabledReason) return <Tag tone="bad">Turned off by TipMe</Tag>;
  return e.enabled ? (
    <Tag tone="ok">On</Tag>
  ) : (
    <Tag tone="k">Turned off by you</Tag>
  );
}

/** Board D3's stamp: endpoints held against the mode's cap. */
export function endpointCap(
  usage: DeveloperUsage | null,
  mode: 'test' | 'live',
) {
  if (!usage) return null;
  return mode === 'live'
    ? usage.plans[usage.plan].webhook_endpoints
    : usage.testWebhookEndpoints;
}

function Webhooks({ ctx }: { ctx: DevContext }) {
  const { mode, setMode, open, overview, sub } = ctx;
  const router = useRouter();
  const pathname = usePathname();
  const asked = useSearchParams().get('add');
  const [list, setList] = useState<Read<WebhookEndpointView[]>>({
    kind: 'loading',
  });
  const [usage, setUsage] = useState<DeveloperUsage | null>(null);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    if (!open) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state shows while the read runs
    setList({ kind: 'loading' });
    void developerApi.endpoints(mode).then((r) => {
      if (live)
        setList(r.ok ? { kind: 'ok', data: r.data } : { kind: 'failed' });
    });
    void developerApi.usage(mode).then((r) => {
      if (live && r.ok) setUsage(r.data);
    });
    return () => {
      live = false;
    };
  }, [mode, open, round]);

  const [sheet, setSheet] = useState<
    null | 'add' | 'code' | { made: WebhookEndpointWithSecret }
  >(null);
  const [form, setForm] = useState<EndpointForm>(blankEndpoint());
  const [errors, setErrors] = useState<EndpointErrors>({});
  const [addRefusal, setAddRefusal] = useState('');
  const [busy, setBusy] = useState(false);
  const emailed = useAppCode();
  // What opened the sheet, for focus to go back to (fix round 1, I2).
  const opener = useRef<HTMLElement | null>(null);
  useStepFocus(
    sheet === null ? null : typeof sheet === 'string' ? sheet : 'secret',
  );
  const openAdd = useCallback(() => {
    opener.current = document.activeElement as HTMLElement | null;
    setForm(blankEndpoint());
    setErrors({});
    setAddRefusal('');
    setSheet('add');
  }, []);
  // D1's "Add an endpoint" and "Add a live endpoint" land here with ?add=.
  useEffect(() => {
    if (asked !== 'test' && asked !== 'live') return;
    if (asked !== mode && overview.modes[asked]) setMode(asked);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a ?make or ?add link opens its sheet once, then the query is dropped
    openAdd();
    router.replace(pathname);
  }, [asked, mode, openAdd, overview.modes, pathname, router, setMode]);

  const held = list.kind === 'ok' ? list.data.length : 0;
  const cap = endpointCap(usage, mode);
  const full = cap !== null && list.kind === 'ok' && held >= cap;
  const plan = usage ? planName(usage.plan) : '';
  const proCap = usage?.plans.pro.webhook_endpoints ?? 5;

  const hold = useRevealHold(
    sheet !== null && typeof sheet !== 'string' ? sheet.made.secret : null,
  );
  const closeSheet = () => {
    setSheet(null);
    const back = opener.current;
    opener.current = null;
    requestAnimationFrame(() => {
      if (back?.isConnected) back.focus();
    });
  };

  /** A live one takes the emailed code first; anything else refused goes back to the form. */
  const submitAdd = async () => {
    if (mode === 'test') return add();
    setBusy(true);
    setErrors({});
    setAddRefusal('');
    const refused = await emailed.ask();
    setBusy(false);
    if (refused) setAddRefusal(refused);
    else setSheet('code');
  };
  const add = async (emailCode?: string) => {
    setBusy(true);
    setAddRefusal('');
    const r = await developerApi.addEndpoint({
      mode,
      ...endpointBody(form),
      ...(emailCode ? { emailCode } : {}),
    });
    setBusy(false);
    if (r.ok) {
      setSheet({ made: r.data });
      reload();
      return;
    }
    if (emailCode && isCodeRefusal(r))
      return emailed.setError(
        refusal(r.code === 'VALIDATION_FAILED' ? { code: 'CODE_INVALID' } : r),
      );
    setSheet('add');
    const fields = endpointErrors(r);
    if (fields) return setErrors(fields);
    setErrors({});
    if (r.code === 'WEBHOOK_ENDPOINT_LIMIT') reload();
    setAddRefusal(refusal(r));
  };

  const head = (
    <Head
      pre={sub}
      chip="Developers"
      hi="Webhooks"
      say={
        <>
          TipMe tells your server <em>when something happens</em>, like a
          checkout being paid.
        </>
      }
      acts={
        open ? (
          <Pill tone="p" icon="plus" onClick={openAdd}>
            Add an endpoint
          </Pill>
        ) : undefined
      }
      stamps={
        open && list.kind === 'ok' && cap !== null ? (
          mode === 'live' ? (
            <Stamp
              label="Live endpoints"
              value={`${held} of ${cap}`}
              small={`${plan} plan`}
            />
          ) : (
            <Stamp
              label="Test endpoints"
              value={`${held} of ${cap}`}
              small="Same for every plan"
            />
          )
        ) : undefined
      }
    />
  );
  if (!open)
    return (
      <>
        {head}
        <LiveClosed what="Live endpoints" onTest={() => setMode('test')} />
      </>
    );
  return (
    <>
      {head}
      {mode === 'live' && !overview.steps.liveKey && (
        <>
          <Slip
            tone="unsure"
            title="You have no live key."
            actions={
              <Pill tone="k" sm href={`${developerHref.keys}?make=live`}>
                Make a live key
              </Pill>
            }
          >
            Live events are recorded only while you hold a live key that isn’t
            revoked, so this endpoint gets nothing until you make one.
          </Slip>
          <div className="dpd-gap" />
        </>
      )}
      {list.kind === 'loading' && (
        <LoadingCard label="Loading your endpoints" />
      )}
      {list.kind === 'failed' && (
        <Failed title="Your endpoints didn’t load." onRetry={reload} />
      )}
      {list.kind === 'ok' &&
        (list.data.length ? (
          <Card label={`${modeName(mode)} endpoints`}>
            {list.data.map((e) => (
              <div className="dpd-row" key={e.id}>
                <span className="dpd-ki" aria-hidden="true">
                  <Icon name="hook" />
                </span>
                <span className="dpd-txt">
                  <b className="dpd-url">{e.url}</b>
                  <small>
                    {e.description ? `${e.description} · ` : ''}
                    {eventsLabel(e.events)} · Added {madeOn(e.createdAt)}
                  </small>
                  <span
                    className="dpd-meta"
                    style={{ marginTop: 6, justifyContent: 'flex-start' }}
                  >
                    <EndpointState e={e} />
                  </span>
                </span>
                <div className="dpd-btns">
                  <Pill tone="ghost" sm href={developerHref.endpoint(e.id)}>
                    Open
                    <span className="dpd-sr"> {hostPath(e.url)}</span>
                    <Icon name="chev" />
                  </Pill>
                </div>
              </div>
            ))}
          </Card>
        ) : (
          <Card label={`${modeName(mode)} endpoints`}>
            <div className="dpd-empty">
              <b>No {mode} endpoints yet.</b>
              <p className="dpd-p">
                Add an https address on your server. You can also read events
                any time with <Mono>GET /v1/events</Mono>.
              </p>
              <div className="dpd-btns">
                <Pill tone="p" sm icon="plus" onClick={openAdd}>
                  Add an endpoint
                </Pill>
                <DocLink href={docs.webhooks}>Read: Webhooks</DocLink>
              </div>
            </div>
          </Card>
        ))}
      <PosterSheet
        open={sheet !== null}
        onClose={closeSheet}
        busy={busy}
        {...hold.sheet}
        title={
          sheet === 'add'
            ? `Add a ${mode} endpoint`
            : sheet === 'code'
              ? 'Check your email'
              : sheet
                ? 'Endpoint added'
                : ''
        }
        testId="dpd-ep-sheet"
      >
        {sheet === 'add' && (
          <EndpointFormBody
            mode={mode}
            form={form}
            setForm={setForm}
            errors={errors}
            top={
              <>
                {full && cap !== null && (
                  <EndpointLimitSlip
                    mode={mode}
                    held={held}
                    cap={cap}
                    plan={plan}
                    proCap={proCap}
                    testCap={usage?.testWebhookEndpoints ?? 5}
                  />
                )}
                {addRefusal && !full && (
                  <Slip tone="error" alert>
                    {addRefusal}
                  </Slip>
                )}
              </>
            }
            submit="Add endpoint"
            disabled={full}
            busy={busy}
            onSubmit={() => void submitAdd()}
            onCancel={closeSheet}
          />
        )}
        {sheet === 'code' && (
          <CodeStep
            email={emailed.email}
            purpose="webhook"
            submit="Add endpoint"
            code={emailed.code}
            setCode={emailed.setCode}
            error={emailed.error}
            note={emailed.note}
            busy={busy}
            onSubmit={() => {
              const code = emailed.ready();
              if (code) void add(code);
            }}
            onResend={() => void emailed.resend()}
          />
        )}
        {sheet && typeof sheet !== 'string' && (
          <>
            <p className="dpd-p">
              <b>{hostPath(sheet.made.url)}</b> · {modeName(sheet.made.mode)} ·{' '}
              {sheet.made.events[0] === '*'
                ? 'Every event'
                : eventsLabel(sheet.made.events)}
            </p>
            <Reveal
              label="Signing secret"
              value={sheet.made.secret}
              what="secret"
              onDone={closeSheet}
              {...hold.reveal}
              after={
                <p className="dpd-hint">
                  Check each delivery’s TipMe-Signature with it.{' '}
                  <DocLink href={docs.webhooks}>
                    How to check a signature
                  </DocLink>
                </p>
              }
            />
          </>
        )}
      </PosterSheet>
    </>
  );
}
