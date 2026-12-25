'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  useCallback,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type {
  AppEarningsView,
  AppEarningsWithdrawal,
  AppFeeLine,
} from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import {
  appWithdrawFigures,
  appWithdrawRefusal,
  earningsState,
  feeLineNet,
  feeLineWhen,
} from '@/lib/developers/app-earnings-words';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { groupDigits, wrongPinWords } from '@/lib/redesign-withdraw';
import { apiDownload } from '@/lib/session-client';
import { isPinRefusal } from '@/lib/withdraw-state';
import { Failed, Mark, None, useRead, Wait } from './dev-parts';
import { Money, Pair, Sentence } from './parts';
import { Main, Problem, Quiet, SetSheet } from './settings-parts';
import { useWithdrawalPin } from './use-withdrawal-pin';
import { DigitsField, PinPanel } from './withdraw-pin';

const LINE: Record<
  AppFeeLine['state'],
  { tone: 'plain' | 'wait' | 'bad'; words: string } | null
> = {
  ready: null,
  waiting: { tone: 'plain', words: 'Waiting' },
  held: { tone: 'wait', words: 'Held' },
  refunded: { tone: 'plain', words: 'Tip refunded, fee kept' },
  charged_back: { tone: 'bad', words: 'Taken back by the bank' },
};

const bankWords = (bank: { name: string; last4: string }) =>
  `${bank.name} ••${bank.last4}`;

/** What the app's own fees have earned, apart from the person's tips. */
export function AppEarnings({ clientId }: { clientId: string }) {
  const every = useSearchParams().get('view') === 'fees';
  return every ? <Every clientId={clientId} /> : <Earned clientId={clientId} />;
}

function Earned({ clientId }: { clientId: string }) {
  const online = useOnline();
  const { value, reload } = useRead(
    useCallback(() => developerAppsApi.earnings(clientId), [clientId]),
  );
  const [open, setOpen] = useState(false);
  if (value.kind === 'loading')
    return <Wait words="Loading what the app earned" />;
  if (value.kind === 'failed')
    return <Failed what="Your app earnings" onRetry={reload} />;
  const view = value.data;
  const state = earningsState(view);
  if (state === 'closed')
    return (
      <None
        title="App earnings aren’t open yet"
        words="You can’t add a fee to tips for now."
      />
    );
  if (state === 'empty')
    return (
      <None
        title="Nothing earned yet"
        words="Your fee on each tip shows here. Set it in Settings; it’s added for people who agree to it when they connect."
      />
    );
  const some = (minor: string) => BigInt(minor) > BigInt(0);
  const row = (title: string, small: ReactNode, minor: string) => (
    <div className="dr-row">
      <span className="dr-row__words">
        <b>{title}</b>
        <small>{small}</small>
      </span>
      <b>
        <Money minor={minor} />
      </b>
    </div>
  );
  return (
    <>
      <section className="dr-card" aria-label="Balance">
        <p className="dr-quiet">Ready to withdraw</p>
        <p className="dr-dev__big">
          <Money minor={view.readyMinor} />
        </p>
        {view.returned && (
          <p className="dr-dev__came" role="status">
            <Sentence
              text={`Your bank sent ${formatNaira(view.returned.amountMinor)} back. It’s here again, with the fee.`}
            />{' '}
            <Link href="/dashboard/settings#get-paid">Check your bank</Link>
          </p>
        )}
        {view.belowZero ? (
          <p className="dr-quiet">
            You can withdraw again once new fees cover what’s owed back.
          </p>
        ) : !view.payout.ready ? (
          <>
            <p className="dr-quiet">
              Before your first withdrawal, we check who you are.
            </p>
            <div className="dr-acts">
              <Link className="dr-btn dr-btn--white" href="/dashboard/withdraw">
                Check who I am
              </Link>
            </div>
          </>
        ) : BigInt(view.readyMinor) < BigInt(view.minimumMinor) ? (
          <p className="dr-quiet">
            The smallest withdrawal is{' '}
            <span className="money">{formatNaira(view.minimumMinor)}</span>.
          </p>
        ) : (
          <div className="dr-acts">
            <button
              type="button"
              className="dr-btn dr-btn--white"
              disabled={!online}
              onClick={() => setOpen(true)}
            >
              Withdraw
            </button>
          </div>
        )}
        <div className="dr-dev__rows">
          {some(view.waitingMinor) &&
            row(
              'Not ready yet',
              'Each fee is ready when its tip is',
              view.waitingMinor,
            )}
          {some(view.heldMinor) &&
            row(
              'Held',
              view.held
                ? `A supporter’s bank is checking a tip to @${view.held.handle}`
                : 'A supporter’s bank is checking a tip',
              view.heldMinor,
            )}
          {view.belowZero &&
            row(
              'Owed back',
              view.belowZeroCause ? (
                <>
                  A bank took back a{' '}
                  <Money minor={view.belowZeroCause.tipAmountMinor} /> tip to @
                  {view.belowZeroCause.handle}
                </>
              ) : (
                'A bank took back a tip'
              ),
              view.balanceMinor.replace(/^-/, ''),
            )}
        </div>
      </section>
      {view.latest.length > 0 && (
        <section className="dr-card">
          <h2>Latest</h2>
          <Lines of={view.latest} />
          <div className="dr-acts">
            <Link
              className="dr-btn dr-btn--small"
              href={`${developerHref.app(clientId, 'earnings')}&view=fees`}
            >
              See every fee
            </Link>
          </div>
        </section>
      )}
      {open && (
        <Withdraw
          clientId={clientId}
          view={view}
          online={online}
          reload={reload}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const Lines = ({ of }: { of: AppFeeLine[] }) =>
  of.map((line) => {
    const mark = LINE[line.state];
    const net = feeLineNet(line);
    return (
      <div key={line.tip || line.at} className="dr-row">
        <span className="dr-row__words">
          <b>@{line.handle}</b>
          <small>
            {feeLineWhen(line.at)}, on a <Money minor={line.tipMinor} /> tip
          </small>
        </span>
        <span className="dr-row__end">
          <strong>
            {net.minus && '−'}
            <Money minor={net.minus ? net.minor : line.feeMinor} />
          </strong>
          {mark && <Mark tone={mark.tone}>{mark.words}</Mark>}
        </span>
      </div>
    );
  });

function Every({ clientId }: { clientId: string }) {
  const { value, reload, set } = useRead(
    useCallback(
      () => developerAppsApi.earningsFees(clientId, null),
      [clientId],
    ),
  );
  const [more, setMore] = useState<'' | 'busy' | 'failed'>('');
  const [file, setFile] = useState<'' | 'busy' | 'failed'>('');
  if (value.kind === 'loading') return <Wait words="Loading your fees" />;
  if (value.kind === 'failed')
    return <Failed what="Your fees" onRetry={reload} />;
  const { lines, nextCursor } = value.data;
  if (lines.length === 0)
    return (
      <None
        title="Nothing earned yet"
        words="Your fee on each tip shows here."
      />
    );
  const older = async () => {
    if (more === 'busy') return;
    setMore('busy');
    const result = await developerAppsApi.earningsFees(clientId, nextCursor);
    if (!result.ok) return setMore('failed');
    setMore('');
    set({
      lines: [...lines, ...result.data.lines],
      nextCursor: result.data.nextCursor,
    });
  };
  const download = async () => {
    if (file === 'busy') return;
    setFile('busy');
    const result = await apiDownload(
      `/v1/me/developer/apps/${encodeURIComponent(clientId)}/earnings/fees.csv`,
      `tipme-app-fees-${new Date().toISOString().slice(0, 10)}.csv`,
    );
    setFile(result.ok ? '' : 'failed');
  };
  return (
    <section className="dr-card">
      <div className="dr-card__top">
        <h2>Every fee</h2>
        <button
          type="button"
          className="dr-btn dr-btn--small"
          aria-busy={file === 'busy'}
          onClick={() => void download()}
        >
          Download
        </button>
      </div>
      <p role="alert">
        {file === 'failed' && 'The file didn’t download. Try again.'}
      </p>
      <Lines of={lines} />
      <p className="dr-quiet">The cost of the payment comes out of each fee.</p>
      {nextCursor && (
        <div className="dr-acts">
          <button
            type="button"
            className="dr-btn dr-btn--small"
            aria-busy={more === 'busy'}
            onClick={() => void older()}
          >
            Show older
          </button>
          <span role="alert">
            {more === 'failed' && 'That didn’t load. Try again.'}
          </span>
        </div>
      )}
    </section>
  );
}

/**
 * The try under way for each app. It outlives the sheet: closed after no clear answer (`unsure`) and
 * opened again, the same key goes, so nothing is sent twice. `recorded`: the server has it under
 * another amount and the person was told, so only a new amount starts a new withdrawal.
 */
const tries = new Map<
  string,
  { key: string; unsure?: boolean; recorded?: boolean }
>();

/** The same steps as every other withdrawal: the PIN set or unlocked first, then the amount. */
function Withdraw({
  clientId,
  view,
  online,
  reload,
  onClose,
}: {
  clientId: string;
  view: AppEarningsView;
  online: boolean;
  reload: () => Promise<void>;
  onClose: () => void;
}) {
  const id = useId();
  const pin = useWithdrawalPin();
  const [typed, setTyped] = useState('');
  const [typedPin, setTypedPin] = useState('');
  const [pinProblem, setPinProblem] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<AppEarningsWithdrawal | null>(null);
  const pinInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  const { bank } = view.payout;

  if (sent)
    return (
      <SetSheet title="On its way" onClose={onClose}>
        <div role="status">
          <p className="dr-dev__big">
            <Money minor={sent.arrivesMinor} />
          </p>
          <p className="dr-soft">To {bankWords(sent.bank)}.</p>
        </div>
        <Main type="button" onClick={onClose}>
          Done
        </Main>
      </SetSheet>
    );
  if (!pin.known)
    return (
      <SetSheet title="Withdraw" onClose={onClose}>
        <p role="status" className="dr-soft">
          One moment…
        </p>
      </SetSheet>
    );
  if (pin.gate !== 'open' || pin.step !== null)
    return (
      <SetSheet title="Withdrawal PIN" onClose={onClose}>
        <PinPanel pin={pin} onSaved={() => pin.setStep(null)} />
      </SetSheet>
    );
  const figures = appWithdrawFigures(typed, view);
  const needsPin = pin.state?.required ?? false;
  const choose = (value: string) => {
    setProblem('');
    if (tries.get(clientId)?.recorded) tries.delete(clientId);
    setTyped(value);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || !online) return;
    if (figures.amountMinor === null)
      return setProblem(figures.error ?? 'Enter an amount.');
    if (figures.arrivesMinor === null) return;
    if (needsPin && typedPin.length !== 4) {
      setPinProblem('Enter all 4 digits.');
      return pinInput.current?.focus();
    }
    sending.current = true;
    setBusy(true);
    setProblem('');
    setPinProblem('');
    const attempt = tries.get(clientId) ?? { key: crypto.randomUUID() };
    tries.set(clientId, attempt);
    const result = await developerAppsApi.withdrawEarnings(
      clientId,
      figures.amountMinor,
      attempt.key,
      needsPin ? typedPin : undefined,
    );
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      tries.delete(clientId);
      setSent(result.data);
      void reload();
      return;
    }
    setTypedPin('');
    // Refused for the PIN: nothing was recorded, and the key stays for the next try.
    if (isPinRefusal(result.code)) {
      if (result.code !== 'WITHDRAWAL_PIN_WRONG') return void pin.reload();
      setPinProblem(wrongPinWords(result.triesLeft));
      return pinInput.current?.focus();
    }
    // No clear answer: it may have gone, so the same key goes again and can't send twice.
    // Signed out or too many tries: refused before the server looked, so an unsure try still is.
    const unanswered = result.status === 0 || result.status >= 500;
    const unjudged = result.status === 401 || result.status === 429;
    if (unanswered || (unjudged && attempt.unsure)) {
      tries.set(clientId, { ...attempt, unsure: true });
      void reload();
      return setProblem(
        'We couldn’t confirm your withdrawal. Check your balance before you try again.',
      );
    }
    if (result.code === 'IDEMPOTENCY_CONFLICT')
      tries.set(clientId, { ...attempt, recorded: true });
    else tries.delete(clientId);
    void reload();
    const words = appWithdrawRefusal(result.code);
    setProblem(
      words === 'below'
        ? 'You can withdraw again once new fees cover what’s owed back.'
        : words,
    );
  };
  const wrong = problem || (figures.error ?? '');
  return (
    <SetSheet title="Withdraw" busy={busy} onClose={onClose}>
      <form noValidate onSubmit={(event) => void submit(event)}>
        <label className="dr-amount">
          <span className="money" aria-hidden="true">
            ₦
          </span>
          <input
            inputMode="numeric"
            autoComplete="off"
            aria-label="Amount to withdraw, in naira"
            aria-describedby={`${id}-problem`}
            aria-invalid={wrong !== '' || undefined}
            placeholder="0"
            disabled={busy}
            value={typed}
            onChange={(event) => {
              const { value, selectionEnd } = event.target;
              // Commas go in only while typing at the end, so the caret never jumps.
              choose(
                selectionEnd === value.length ? groupDigits(value) : value,
              );
            }}
          />
        </label>
        <Problem id={`${id}-problem`} text={wrong} />
        <button
          type="button"
          className="dr-panel__link"
          onClick={() =>
            choose(
              groupDigits((BigInt(view.readyMinor) / BigInt(100)).toString()),
            )
          }
        >
          <span>
            All of it, <Money minor={view.readyMinor} />
          </span>
        </button>
        <dl className="dr-pairs">
          {bank && <Pair label="To">{bankWords(bank)}</Pair>}
          <Pair label="Bank transfer fee">
            <span className="money">
              {formatNaira(view.withdrawalFeeMinor)}
            </span>
          </Pair>
          {figures.arrivesMinor && (
            <Pair label="You get">
              <Money minor={figures.arrivesMinor} />
            </Pair>
          )}
        </dl>
        {needsPin && (
          <DigitsField
            label="Withdrawal PIN"
            length={4}
            secret
            value={typedPin}
            onChange={(digits) => {
              setTypedPin(digits);
              setPinProblem('');
            }}
            problem={pinProblem}
            inputRef={pinInput}
          />
        )}
        <Main busy={busy} disabled={!online || !bank}>
          {!online
            ? 'Withdraw when you’re back online'
            : busy
              ? 'Sending…'
              : 'Withdraw'}
        </Main>
        <p className="dr-fine">Once sent, a withdrawal can’t be cancelled.</p>
      </form>
      {needsPin && (
        <Quiet disabled={busy} onClick={() => pin.setStep('forgot')}>
          Forgot PIN
        </Quiet>
      )}
    </SetSheet>
  );
}
