'use client';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  CAMPAIGN_NAME_MAX,
  type CampaignDetail,
  type CampaignWeek,
} from '@tipme/contracts';
import { useCampaign } from '@/app/dashboard/campaigns/[id]/use-campaign';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { useOnline } from '@/components/use-online';
import { madeOn } from '@/lib/poster-campaigns';
import { cells, weekBars, weekWords } from '@/lib/redesign-campaigns';
import { CampaignCode } from './campaign-code';
import { CampaignOwnPage } from './campaign-own-page';
import { Chart } from './chart';
import { LookBackGone, LookBackStale } from './look-back-parts';
import { Bone, LoadFailedCard, Money } from './parts';
import { copyLink, Toast, useToast } from './toast';

const LIST = '/dashboard/campaigns';

/**
 * One campaign, redesigned (approved on the review board, 24 Dec 2026): its results, its own page and
 * its QR code. The read and requests are useCampaign() and useCampaignPage(), today's page's too.
 */
export function RedesignCampaign() {
  const { id } = useParams<{ id: string }>();
  const here = (usePathname() ?? '').replace(/\/$/, '');
  // Next keeps a page you left hidden in the document: draw nothing behind another screen.
  if (here !== `${LIST}/${id}`) return null;
  return <OneCampaign key={id} id={id} />;
}

type Tab = 'results' | 'page' | 'code';
const TAB_NAME: Record<Tab, string> = {
  results: 'Results',
  page: 'Its page',
  code: 'QR code',
};

const Back = () => (
  <Link className="dr-back" href={LIST}>
    <NavIcon name="chev" />
    Campaigns
  </Link>
);

function OneCampaign({ id }: { id: string }) {
  const { panel, detail, link, rename, stop, shared } = useCampaign(id);
  const { text, say } = useToast();
  const [tab, setTab] = useState<Tab>('results');
  const [sheet, setSheet] = useState<'rename' | 'stop' | null>(null);
  const manage = useRef<HTMLHeadingElement>(null);
  const justStopped = useRef(false);
  // The button that opened the sheet is gone once it is stopped. This runs after the sheet's own
  // effect has closed it, or the closing would take focus away again.
  useEffect(() => {
    if (sheet !== null || !justStopped.current) return;
    justStopped.current = false;
    manage.current?.focus();
  }, [sheet]);
  if (!detail)
    return (
      <>
        <Back />
        {!panel.error ? (
          <Waiting />
        ) : (
          <>
            <div className="dr-title">
              <h1>Campaign</h1>
            </div>
            {panel.failedStatus === 404 || panel.failedStatus === 400 ? (
              <LookBackGone
                title="We couldn’t find that campaign"
                words="The link may be old, or it belongs to another account."
                href={LIST}
                action="See your campaigns"
              />
            ) : (
              <LoadFailedCard onRetry={panel.reload} />
            )}
          </>
        )}
      </>
    );

  const copy = async () => {
    if (link && (await copyLink(link.url, say))) shared();
  };
  const share = async () => {
    if (!link) return;
    if (!navigator.share) return void copy();
    try {
      await navigator.share({ url: link.url });
      shared();
    } catch {
      // Closed the share sheet.
    }
  };
  const tabs: Tab[] = detail.page
    ? ['results', 'page', 'code']
    : ['results', 'code'];
  return (
    <>
      <Back />
      <div className="dr-title">
        <h1 className="dr-camp__name">{detail.name}</h1>
      </div>
      {detail.stoppedAt && (
        <div className="dr-notice dr-notice--quiet">
          <span>
            Stopped {madeOn(detail.stoppedAt)}. Its link still opens your page,
            but new tips aren’t counted here.
          </span>
        </div>
      )}
      {panel.error && <LookBackStale onRetry={panel.reload} />}
      <p className="dr-camp__link">
        {link?.label ?? `/@${detail.handle}/${detail.slug}`}
      </p>
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small"
          onClick={() => void share()}
        >
          <NavIcon name="share" />
          Share
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--ground dr-btn--small"
          onClick={() => void copy()}
        >
          <NavIcon name="copy" />
          Copy link
        </button>
      </div>
      <div className="dr-seg dr-seg--ground" role="group" aria-label="Show">
        {tabs.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {TAB_NAME[key]}
          </button>
        ))}
      </div>
      <div className="dr-camp__part">
        {tab === 'results' && (
          <div className="dr-two">
            <Results detail={detail} />
            <Manage
              heading={manage}
              stopped={detail.stoppedAt !== null}
              onOpen={setSheet}
            />
          </div>
        )}
        {/* Kept while another part shows, so words typed and not saved yet aren't lost. */}
        {detail.page && (
          <div hidden={tab !== 'page'}>
            <CampaignOwnPage
              detail={detail}
              url={link?.url ?? null}
              onSaved={panel.reload}
            />
          </div>
        )}
        {tab === 'code' && <CampaignCode slug={detail.slug} say={say} />}
      </div>
      <RenameSheet
        open={sheet === 'rename'}
        name={detail.name}
        onClose={() => setSheet(null)}
        onSave={async (name) => {
          if (!(await rename(name))) return false;
          setSheet(null);
          say('Name saved');
          void panel.reload();
          return true;
        }}
      />
      <StopSheet
        open={sheet === 'stop'}
        onClose={() => setSheet(null)}
        onStop={async () => {
          if (!(await stop())) return false;
          await panel.reload();
          justStopped.current = true;
          setSheet(null);
          say('Stopped');
          return true;
        }}
      />
      <Toast text={text} />
    </>
  );
}

const Waiting = () => (
  <div role="status">
    <span className="sr-only">Loading this campaign</span>
    <div className="dr-camp__wait">
      <Bone height={34} width="min(240px, 100%)" />
      <Bone height={44} width="min(330px, 100%)" />
    </div>
    <div className="dr-two">
      <div className="dr-card dr-bones">
        <Bone height={220} />
      </div>
      <div className="dr-card dr-bones">
        <Bone height={120} />
      </div>
    </div>
  </div>
);

function Results({ detail }: { detail: CampaignDetail }) {
  const shown = cells(detail);
  const few = shown.tips === null;
  return (
    <section className="dr-card" aria-labelledby="dr-camp-since">
      <h2 id="dr-camp-since" className="dr-camp__h">
        Since {madeOn(detail.createdAt)}
      </h2>
      <dl className="dr-camp__three">
        <div>
          <dt>Visits</dt>
          <dd>{shown.visits ?? 'Not counted yet'}</dd>
        </div>
        <div>
          <dt>Tips</dt>
          <dd>{shown.tips ?? 'Fewer than 3'}</dd>
        </div>
        <div>
          <dt>You kept</dt>
          <dd>
            {shown.keptMinor === null ? (
              'Not shown'
            ) : (
              <Money minor={shown.keptMinor} />
            )}
          </dd>
        </div>
      </dl>
      {few ? (
        <p className="dr-quiet dr-camp__fine">
          Tips and money show from 3 tips, so no single supporter can be picked
          out.
        </p>
      ) : detail.tips ? (
        <Weeks weeks={detail.weeks} />
      ) : (
        <p className="dr-quiet">
          {detail.stoppedAt
            ? 'No tips came from this link.'
            : 'No tips from this link yet. Put it where people can see it.'}
        </p>
      )}
    </section>
  );
}

function Weeks({ weeks }: { weeks: readonly CampaignWeek[] }) {
  const bars = weekBars(weeks);
  return (
    <>
      <h3 className="dr-chart-title">Tips each week</h3>
      <Chart bars={bars} words={weekWords(weeks)} every={2} />
      {weeks.slice(-bars.length).some((week) => week.tips === null) && (
        <p className="dr-quiet dr-camp__fine">
          A week with 1 or 2 tips is left flat, so no single supporter can be
          picked out.
        </p>
      )}
    </>
  );
}

function Manage({
  heading,
  stopped,
  onOpen,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  stopped: boolean;
  onOpen: (sheet: 'rename' | 'stop') => void;
}) {
  const online = useOnline();
  const row = (sheet: 'rename' | 'stop', title: string, small: string) => (
    <button
      type="button"
      className="dr-row dr-row--go"
      disabled={!online}
      onClick={() => onOpen(sheet)}
    >
      <span className="dr-row__words">
        <b>{title}</b>
        <small>{small}</small>
      </span>
      <NavIcon name="chev" />
    </button>
  );
  return (
    <section className="dr-card" aria-labelledby="dr-camp-manage">
      <h2
        id="dr-camp-manage"
        ref={heading}
        tabIndex={-1}
        className="dr-camp__h"
      >
        Manage
      </h2>
      {stopped ? (
        <p className="dr-quiet">
          You can’t start a stopped campaign again. Make a new one instead.
        </p>
      ) : (
        <div>
          {row('rename', 'Rename', 'The link stays the same')}
          {row('stop', 'Stop this campaign', 'Its results are kept')}
        </div>
      )}
    </section>
  );
}

function RenameSheet({
  open,
  name: was,
  onClose,
  onSave,
}: {
  open: boolean;
  name: string;
  onClose: () => void;
  onSave: (name: string) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName(was);
      setProblem('');
    }
  }
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  return (
    <PosterSheet open={open} onClose={onClose} title="Rename" busy={busy}>
      <form
        aria-label="Rename"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          setProblem('');
          if (!name.trim()) {
            setProblem('Give the campaign a name.');
            field.current?.focus();
            return;
          }
          setBusy(true);
          void onSave(name).then((done) => {
            setBusy(false);
            if (!done) setProblem('We couldn’t rename it. Please try again.');
          });
        }}
      >
        <label className="dr-field" htmlFor="dr-camp-name">
          New name
        </label>
        <input
          id="dr-camp-name"
          ref={field}
          className="dr-input"
          maxLength={CAMPAIGN_NAME_MAX}
          autoComplete="off"
          value={name}
          aria-invalid={problem !== '' || undefined}
          aria-describedby="dr-camp-name-problem"
          onChange={(event) => {
            setName(event.target.value);
            setProblem('');
          }}
        />
        <p id="dr-camp-name-problem" className="dr-problem" role="alert">
          {problem}
        </p>
        <button
          type="submit"
          className="dr-btn dr-btn--black dr-btn--full"
          aria-busy={busy}
        >
          {busy ? 'Saving…' : 'Save name'}
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          onClick={() => !busy && onClose()}
        >
          Cancel
        </button>
      </form>
    </PosterSheet>
  );
}

function StopSheet({
  open,
  onClose,
  onStop,
}: {
  open: boolean;
  onClose: () => void;
  onStop: () => Promise<boolean>;
}) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => {
    setProblem('');
    onClose();
  };
  return (
    <PosterSheet
      open={open}
      onClose={close}
      title="Stop this campaign?"
      busy={busy}
    >
      <p className="dr-soft">
        Its results are kept, and its link opens your page like your usual link.
        You can’t start it again.
      </p>
      <p className="dr-problem" role="alert">
        {problem}
      </p>
      <button
        type="button"
        className="dr-btn dr-btn--black dr-btn--full"
        aria-busy={busy}
        onClick={() => {
          if (busy) return;
          setProblem('');
          setBusy(true);
          void onStop().then((done) => {
            setBusy(false);
            if (!done) setProblem('We couldn’t stop it. Please try again.');
          });
        }}
      >
        {busy ? 'Stopping…' : 'Stop it'}
      </button>
      <button
        type="button"
        className="dr-btn dr-btn--quiet dr-btn--full"
        onClick={() => !busy && close()}
      >
        Keep it
      </button>
    </PosterSheet>
  );
}
