'use client';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import {
  STUDIO_STYLES,
  TEMPLATE_COPY,
  accentValues,
  resolveStudio,
  visibleLinks,
  type MyProfile,
  type MyStudio,
  type SocialLink,
  type StudioIssue,
  type StudioStyleId,
  type StudioTemplateId,
} from '@tipme/contracts';
import { Button, EmptySlip, Skeleton, Slip } from '@tipme/ui';
import { flushSync } from 'react-dom';
import { useRecipient } from '@/components/account/recipient-context';
import { ConfirmDialog } from '@/components/confirm-dialog';
import type {
  CoverShape,
  ImagePickerHandle,
} from '@/components/image-picker/image-picker';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { useLiveEvents } from '@/components/live/live-provider';
import { apiFetch } from '@/lib/session-client';
import { BlocksTab, type BlocksTarget } from './blocks-tab';
import { fixTarget } from './blocks-model';
import { CheckPanel } from './check-panel';
import {
  coverFromPreview as previewTakesCover,
  openCoverPicker as reachCoverPicker,
  takeCoverFile,
  type CoverPickerReach,
} from './cover-open';
import { numberFindings } from './check-spots';
import type {
  PreviewSpot,
  SpotFound,
} from '../../studio-preview/preview-message';
import { ProPill, RadioGroup } from './segmented';
import { PublishDialog } from './publish-dialog';
import {
  RELOAD_FAILED,
  barHolds,
  checkBadge,
  hasChangesToDiscard,
  lapseBanner,
  publishLabel,
  SAVE_WORDS,
  saveWords,
  staleBannerWords,
  type PublishFailure,
} from './studio-editor-model';
import { StudioPreview, type PreviewDevice } from './studio-preview';
import { StyleTab, type Starter } from './style-tab';
import { starterOffer, starterOffered } from './starter-layout';
import { TemplateSection } from './template-section';
import {
  TEMPLATE_UI,
  shownTemplate,
  templateEntry,
  templateFromQuery,
} from './template-model';
import { accentHeading, styleSummary } from './style-tab-model';
import { useStudioDraft } from './use-studio-draft';
import { undoButtonName } from './undo-stack';
import { editorFontFaces } from './editor-fonts';
import './studio-editor.css';

const MY_PAGE = '/dashboard/settings#page';

/** Every template is on one of these two styles (templates design §7.1). */
const TEMPLATE_SHEETS: readonly StudioStyleId[] = ['creator', 'professional'];

/** The tabs, in the canvas's order. */
const TABS = [
  { key: 'style', label: 'Style' },
  { key: 'blocks', label: 'Blocks' },
  { key: 'check', label: 'Check' },
] as const;
type Tab = (typeof TABS)[number]['key'];

/**
 * The editor's desktop layout (studio-editor.css): the preview area beside a 560 px panel. Read on
 * the first render: the editor only renders in the browser, after its data loads. Starting at
 * false and correcting in an effect drew a phone layout first on a desktop, and the side panel
 * then jumped a column (most of the desktop load shift, owner 3 Dec 2026). The server answer is
 * false, for any render that isn't in a browser.
 */
function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * Page Studio (styles spec §10; plan Task 12, PR 4a): the editor on v2, for every page (Free saves
 * and publishes the free styles, §11). Reached from My page while the `page_studio` switch is on;
 * the API answers 404 while it is off, and so does this page.
 */
export function StudioEditorRoute() {
  const [answer, setAnswer] = useState<
    | { state: 'loading' }
    | { state: 'off' }
    | { state: 'failed' }
    | { state: 'ready'; studio: MyStudio }
  >({ state: 'loading' });
  const read = useCallback(async () => {
    const result = await apiFetch<MyStudio>('/v1/me/studio');
    if (result.ok) setAnswer({ state: 'ready', studio: result.data });
    else if (result.status === 404) setAnswer({ state: 'off' });
    else setAnswer({ state: 'failed' });
  }, []);
  useEffect(() => {
    // The first read, once the page is in the browser (the dashboard renders there).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void read();
  }, [read]);
  if (answer.state === 'loading')
    return (
      <div className="dashboard-loading">
        <Skeleton label="Loading Page Studio" />
      </div>
    );
  if (answer.state === 'failed')
    return (
      <div className="pst-gate">
        <h1 className="pst-gate__title">Page Studio</h1>
        <LoadFailed title="Page Studio didn’t load" onRetry={read} />
      </div>
    );
  if (answer.state === 'off')
    return (
      <div className="pst-gate">
        <h1 className="pst-gate__title">Page Studio</h1>
        <EmptySlip
          title="Page Studio isn’t open yet"
          action={
            <Link className="tm-button tm-button--secondary" href={MY_PAGE}>
              Back to My page
            </Link>
          }
        >
          Your page stays as it is for now.
        </EmptySlip>
      </div>
    );
  return <StudioEditor initial={answer.studio} />;
}

/**
 * Where Ctrl/Cmd+Z is the field's own undo, not the editor's (§12.2): text you type into. A
 * checkbox or a radio is an input but not a text field.
 */
function inTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement)
    return true;
  if (target instanceof HTMLSelectElement) return true;
  return (
    target instanceof HTMLInputElement &&
    ![
      'checkbox',
      'radio',
      'button',
      'submit',
      'reset',
      'range',
      'color',
      'file',
    ].includes(target.type)
  );
}

/** Today in Lagos, as the server reads a draft's events. */
const lagosToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(
    new Date(),
  );

/**
 * A cover set, framed or removed outside the editor (Settings, staff) refreshes the cover facts:
 * the nudge, the Check notice and the "live cover changed" line.
 */
const PROFILE_CHANGED = ['profile.changed'] as const;
/**
 * Drops setup's `?template=` from the address once it has been answered (ruling T10), so a reload
 * neither applies the template again nor asks again.
 */
function dropTemplateQuery() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('template')) return;
  url.searchParams.delete('template');
  window.history.replaceState(
    null,
    '',
    `${url.pathname}${url.search}${url.hash}`,
  );
}

/** One empty list, so a profile without links doesn't hand the hook a new array each render. */
const NO_LINKS: readonly SocialLink[] = [];

function StudioEditor({ initial }: { initial: MyStudio }) {
  const id = useId();
  const { profile, setProfile } = useRecipient();
  const studio = useStudioDraft(initial, profile.links ?? NO_LINKS);
  useLiveEvents(PROFILE_CHANGED, studio.refreshCover);
  const wide = useMedia('(min-width: 1024px)');
  const [tab, setTab] = useState<Tab>('style');
  const [device, setDevice] = useState<PreviewDevice>('phone');
  const [target, setTarget] = useState<BlocksTarget | null>(null);
  // The last cover type the person chose, outside the document: browsing styles that lack it
  // (Signboard, Sprint) shows Your cover, and the next style that offers it gets it back.
  const [coverChoice, setCoverChoice] = useState(initial.draft.cover);
  /**
   * The Style tab's cover picker (spec 2026-12-07-studio-cover-upload §4.4): `openCoverPicker`
   * opens it from anywhere (the Check's "Show me"), and `takeCoverFile` hands it a photo chosen on
   * the preview's cover. It exists only while the Style tab shows Your cover: both render that
   * at once (`flushSync`), inside the press that asked.
   */
  const coverPickerRef = useRef<ImagePickerHandle | null>(null);
  /**
   * The cover picker itself positioning or saving a picture. With a cover write on its way
   * (`studio.coverBusy`, the editor's one gate) the preview doesn't offer its file input.
   */
  const [coverPickerBusy, setCoverPickerBusy] = useState(false);
  /** "No thanks" on the starter offer: React state, so it lasts until the editor opens again. */
  const [starterDismissed, setStarterDismissed] = useState(false);
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  // The publish gate (§12.1): the dialog, a publish on its way, and the last try's failure.
  const publishRef = useRef<HTMLButtonElement>(null);
  const [gate, setGate] = useState<{
    busy: boolean;
    failure: PublishFailure | null;
  } | null>(null);
  /**
   * Where focus goes next, moved in the commit that renders it, never before. With the gate open,
   * that is the commit that removed the dialog: while the browser's modal is open everything
   * outside it is inert, so `focus()` there does nothing, and a requestAnimationFrame can run
   * before React commits (a busy tab). Without a dialog (the Check tab), it is the next commit.
   */
  const focusAfterGate = useRef<(() => HTMLElement | null) | null>(null);
  const [focusRound, setFocusRound] = useState(0);
  const focusNext = (target: (() => HTMLElement | null) | null) => {
    focusAfterGate.current = target;
    if (target) setFocusRound((n) => n + 1);
  };
  useLayoutEffect(() => {
    if (gate !== null || !focusAfterGate.current) return;
    const target = focusAfterGate.current();
    focusAfterGate.current = null;
    target?.focus({ preventScroll: true });
  }, [gate, focusRound]);
  /** The read-only banner: where a press on Publish goes while nothing can be published. */
  const bannerRef = useRef<HTMLDivElement>(null);
  /** The banner's "Show the latest", where focus goes when the latest couldn't be loaded. */
  const showLatestRef = useRef<HTMLButtonElement>(null);
  const [reloadFailed, setReloadFailed] = useState(false);
  // Discard (§12.3): the question, a discard on its way, and whether the last one failed.
  const [discardAsk, setDiscardAsk] = useState<{
    busy: boolean;
    failed: boolean;
  } | null>(null);
  /**
   * Setup's "What best describes you?" (templates design §10.2, ruling T10): `?template=<id>`
   * applies at once on a new empty page (Pro to the draft, Free as a preview); any other page is
   * asked first, and nothing changes until the person says yes. An id outside the catalogue opens
   * the editor as usual. Read once, when the editor opens.
   */
  const [setupAsk, setSetupAsk] = useState<StudioTemplateId | null>(null);
  const setupRead = useRef(false);
  const applyTemplate = studio.applyTemplate;
  useEffect(() => {
    if (setupRead.current) return;
    setupRead.current = true;
    const query = new URLSearchParams(window.location.search);
    if (!query.has('template')) return;
    const chosen = templateFromQuery(query.get('template'));
    // The template the page already shows: re-applying it would only reset its wording and look,
    // so the editor opens as it is, with no question (review T9-M2).
    if (chosen && shownTemplate(initial.draft)?.id === chosen) {
      dropTemplateQuery();
      return;
    }
    if (
      chosen &&
      templateEntry(initial.draft, initial.published) === 'confirm'
    ) {
      // The question stays until it is answered; the address is cleared with the answer.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSetupAsk(chosen);
      return;
    }
    if (chosen) applyTemplate(chosen);
    dropTemplateQuery();
  }, [initial, applyTemplate]);
  // Closing ("Not now") is stable: the dialog's leaving timer restarts whenever its onCancel changes.
  const closeSetup = useCallback(() => {
    setSetupAsk(null);
    dropTemplateQuery();
  }, []);
  const acceptSetup = () => {
    if (setupAsk) applyTemplate(setupAsk);
    closeSetup();
  };
  const cardsId = `${id}-cards`;
  const readOnly = studio.stale || studio.proRequired;
  const count = studio.check.issues.length;
  const { draft, plan, photoAccent } = studio;
  // A cover photo chosen here and not yet published makes the page differ from the published one.
  const published =
    studio.published === null
      ? false
      : !studio.draftCover &&
          JSON.stringify(studio.published) ===
            JSON.stringify(resolveStudio(draft, lagosToday()))
        ? 'same'
        : true;
  const canUndo = studio.canUndo && !readOnly;
  // The links the page shows, in saved order: the Templates section's rows (§10.1).
  const shownLinks = useMemo(
    () =>
      visibleLinks(profile.links ?? NO_LINKS, plan, {
        adult: profile.adultLinks !== false,
      }),
    [profile.links, profile.adultLinks, plan],
  );
  /**
   * The Templates section mounted: the preview loads Creator's and Professional's sheets now, so
   * applying a template draws the new style without waiting for its sheet (§13, INP 200 ms).
   */
  const [preload, setPreload] = useState<readonly StudioStyleId[]>([]);
  const preloadTemplateSheets = useCallback(
    () => setPreload(TEMPLATE_SHEETS),
    [],
  );
  // The design check's spots, marked on the preview; "Show me" asks the preview for one.
  const spots = useMemo(
    () => numberFindings(studio.check, draft).spots,
    [studio.check, draft],
  );
  const [go, setGo] = useState<{ spot: PreviewSpot; round: number } | null>(
    null,
  );
  const showSpot = (spot: PreviewSpot) =>
    setGo((last) => ({ spot, round: (last?.round ?? 0) + 1 }));
  // The preview's answer, for the Check tab's status line.
  const [shown, setShown] = useState<{
    n: number;
    found: SpotFound;
    round: number;
  } | null>(null);
  const onShown = useCallback(
    (spot: PreviewSpot, found: SpotFound) =>
      setShown((last) => ({
        n: spot.n,
        found,
        round: (last?.round ?? 0) + 1,
      })),
    [],
  );
  // Not while another tab's newer draft is unseen: a discard would throw that away too. A cover
  // photo chosen here is a change on its own (spec 2026-12-07-studio-cover-upload §4.3).
  const canDiscard =
    !studio.stale && hasChangesToDiscard(draft, published, studio.draftCover);
  // While a cover write is on its way, Publish and Discard wait for it (final review I2).
  const bar = barHolds({
    issues: count,
    readOnly,
    canDiscard,
    coverBusy: studio.coverBusy,
  });

  /**
   * "Show the latest", from the banner or the dialog. If the latest can't be read, the banner
   * stays and says so, and focus goes to its button (the dialog, if open, closes first).
   */
  const showLatest = async (fromDialog: boolean) => {
    const loaded = await studio.reload();
    setReloadFailed(!loaded);
    if (loaded) {
      if (fromDialog) closeGate();
      return;
    }
    if (fromDialog) {
      focusNext(() => showLatestRef.current);
      setGate(null);
      return;
    }
    requestAnimationFrame(() =>
      showLatestRef.current?.focus({ preventScroll: true }),
    );
  };

  const discard = async () => {
    if (discardAsk?.busy) return;
    setDiscardAsk({ busy: true, failed: false });
    const done = await studio.discard();
    if (done) {
      setDiscardAsk(null);
      setCoverChoice(studio.published?.cover ?? 'yours');
    } else setDiscardAsk({ busy: false, failed: true });
  };

  // Ctrl/Cmd+Z outside a text field is the editor's Undo (§12.2). Not while a dialog is open.
  const undoKey = useRef(() => {});
  useEffect(() => {
    undoKey.current = () => {
      if (canUndo) studio.undo();
    };
  });
  useEffect(() => {
    const press = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'z' || event.shiftKey || event.altKey)
        return;
      if (!(event.ctrlKey || event.metaKey)) return;
      if (inTextField(event.target)) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      undoKey.current();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);

  /** Closes the gate; focus goes back to Publish unless a fix is taking it elsewhere. */
  const closeGate = (refocus = true) => {
    focusNext(refocus ? () => publishRef.current : null);
    setGate(null);
  };
  const publish = async () => {
    if (gate?.busy || readOnly || studio.coverBusy) return;
    setGate({ busy: true, failure: null });
    const outcome = await studio.publish();
    // Published: the status line says so. Refused: the server's issues are now the check, and
    // the same dialog lists them. Failed: said in the dialog, which stays.
    if (outcome === 'published') {
      closeGate();
      // The live cover may be the draft's now: the cover picker reads it from the profile, which
      // otherwise waits for the live update (one that never arrives leaves "Remove photo" and
      // "Keep my live cover" missing until a reload). A failed read changes nothing: the live
      // update remains the fallback.
      void apiFetch<MyProfile>('/v1/me/profile').then((read) => {
        if (read.ok) setProfile(read.data);
      });
    } else
      setGate({
        busy: false,
        failure: 'failed' in outcome ? outcome.failed : null,
      });
  };

  const open = (key: Tab) => {
    setTab(key);
    refs.current[key]?.focus();
  };
  /**
   * The cover picker, reached from elsewhere: the Style tab, Your cover selected if it wasn't,
   * rendered at once so the picker is there in the same task. A browser opens a file chooser only
   * inside the press that asked (iPhone Safari counts nothing later).
   */
  const coverReach: CoverPickerReach = {
    readOnly,
    draft,
    flush: (update) => flushSync(update),
    showStyle: () => setTab('style'),
    chooseYours: (next) => {
      setCoverChoice('yours');
      studio.change(next);
    },
    picker: () => coverPickerRef.current,
  };
  /** Opens the cover picker's file chooser (`shape` 'phone': on the "On phones" frame). */
  const openCoverPicker = (shape: CoverShape = 'wide') =>
    reachCoverPicker(coverReach, shape);
  /** A photo chosen on the preview's cover: the picker takes it (its checks, then framing). */
  const onCoverFile = (file: File) => takeCoverFile(coverReach, file);
  // A fix that needs the person: the style cards ("Choose a free style"), or a block's form.
  const input = (issue: StudioIssue, fixId: string) => {
    if (fixId === 'choose-free-style') {
      setTab('style');
      // Once the Style tab has rendered (and the dialog, if any, is gone): the cards' one Tab
      // stop, the chosen card. From the dialog and from the Check tab alike.
      focusNext(() =>
        document.querySelector<HTMLElement>(
          `[aria-labelledby="${cardsId}"] [role="radio"][tabindex="0"]`,
        ),
      );
      return;
    }
    const to = fixTarget(issue, fixId);
    if (!to) return;
    setTab('blocks');
    setTarget({ ...to, n: (target?.n ?? 0) + 1 });
  };
  const move = (event: KeyboardEvent, index: number) => {
    const last = TABS.length - 1;
    const to =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (to === null) return;
    event.preventDefault();
    open(TABS[to]!.key);
  };

  // "Start with this layout" (addendum §7.6): Creator or Professional, no blocks, Pro, editable.
  const starter: Starter | null =
    !readOnly && !starterDismissed && starterOffered(draft, plan)
      ? {
          ...starterOffer(draft),
          onStart: studio.startLayout,
          onDismiss: () => setStarterDismissed(true),
        }
      : null;

  const style = STUDIO_STYLES[draft.style];
  // On Free, a Pro style (a preview, or one a lapsed draft holds) carries a PRO tag above the
  // preview (§12.4): visitors don't see it. A polite live region, always in the page, so the tag
  // is announced when it appears.
  const proStyle = plan !== 'pro' && style.plan === 'pro';
  const lapse = lapseBanner(plan, studio.published);
  // The preview's cover input, only while the picker could take its file: not read-only, not
  // behind one of the editor's modal dialogs (the page is inert then, so the frame goes back to
  // being a picture, hidden from readers and the Tab order), not while the picker is busy.
  const coverFromPreview = previewTakesCover({
    readOnly,
    dialogOpen: Boolean(gate || discardAsk || setupAsk),
    pickerBusy: studio.coverBusy || coverPickerBusy,
  });
  const preview = (frame: 'small' | 'phone' | 'desktop') => (
    <div className="pst-preview">
      <p
        className="pst-preview-pro"
        role="status"
        data-shown={proStyle || undefined}
      >
        {proStyle && (
          <>
            <ProPill />
            <span className="sr-only"> {style.name} comes with Pro.</span>
          </>
        )}
      </p>
      <StudioPreview
        draft={draft}
        images={studio.images}
        profile={profile}
        draftCover={studio.draftCover}
        photoAccent={photoAccent}
        frame={frame}
        {...(coverFromPreview ? { onCoverFile } : {})}
        spots={spots}
        go={go}
        onShown={onShown}
        preload={preload}
      />
    </div>
  );
  const accentName = accentHeading(draft);
  const accentHex = accentValues(
    draft.style,
    draft.accent,
    'light',
    photoAccent,
  ).fill.toUpperCase();

  return (
    <div className="pst">
      <style>{editorFontFaces()}</style>
      <header className="pst-bar">
        <div className="pst-bar__name">
          <h1 className="pst-bar__title">Page Studio</h1>
          <p className="pst-bar__status" role="status">
            {saveWords(studio.save, published, studio.previewing)}
          </p>
          {/* As wide as the longest status line, so the bar's rows never change with it. */}
          <span className="pst-bar__sizer" aria-hidden="true">
            {SAVE_WORDS.map((words) => (
              <span key={words}>{words}</span>
            ))}
          </span>
        </div>
        <div className="pst-bar__actions">
          {studio.save === 'failed' && !readOnly && (
            <Button variant="secondary" onClick={studio.retry}>
              Try saving again
            </Button>
          )}
          {wide && (
            <RadioGroup
              label="Preview size"
              items={(['phone', 'desktop'] as const).map((d) => ({
                value: d,
                key: d,
              }))}
              value={device}
              onChange={setDevice}
              className="pst-device"
              itemClassName="pst-device__choice"
              render={(item) => (item.value === 'phone' ? 'Phone' : 'Desktop')}
            />
          )}
          <Link className="tm-button tm-button--quiet" href={MY_PAGE}>
            Back to My page
          </Link>
          {/* aria-disabled, never disabled: focus stays on it after the last undo. */}
          <Button
            variant="quiet"
            className="pst-bar__undo"
            aria-label={canUndo ? undoButtonName(studio.undoLabel) : undefined}
            aria-disabled={!canUndo || undefined}
            onClick={() => {
              if (canUndo) studio.undo();
            }}
          >
            Undo
          </Button>
          <Button
            variant="quiet"
            className="pst-bar__discard"
            aria-haspopup="dialog"
            aria-disabled={bar.discardOff || undefined}
            onClick={() => {
              if (!bar.discardOff)
                setDiscardAsk({ busy: false, failed: false });
            }}
          >
            Discard changes
          </Button>
          {/* aria-disabled, never disabled: while issues remain it stays focusable and opens the list. */}
          <button
            ref={publishRef}
            type="button"
            className="pst-publish-button"
            aria-disabled={bar.publishOff || undefined}
            aria-haspopup="dialog"
            onClick={() => {
              // Read-only (another tab saved, or a save needed Pro): the banner says why. A cover
              // write on its way: nothing until it settles.
              if (readOnly) bannerRef.current?.focus();
              else if (bar.publishOpens)
                setGate({ busy: false, failure: null });
            }}
          >
            {publishLabel(count)}
          </button>
        </div>
      </header>
      {gate && (
        <PublishDialog
          check={studio.check}
          summary={styleSummary(draft, draft.blocks.length, studio.draftCover)}
          busy={gate.busy}
          failure={gate.failure}
          save={studio.save}
          unsaved={studio.unsaved}
          onShowLatest={() => void showLatest(true)}
          readOnly={readOnly}
          onPublish={() => void publish()}
          onFix={studio.fix}
          onInput={(issue, fixId) => {
            closeGate(false);
            input(issue, fixId);
          }}
          onClose={() => closeGate()}
        />
      )}
      {discardAsk && (
        <ConfirmDialog
          title="Discard your changes?"
          confirm="Discard changes"
          cancel="Keep editing"
          busy={discardAsk.busy}
          onConfirm={() => void discard()}
          onCancel={() => setDiscardAsk(null)}
        >
          <p>Your page stays as it is now.</p>
          {discardAsk.failed && (
            <p className="pst-publish__failed" role="alert">
              Your changes weren’t discarded. Try again in a moment.
            </p>
          )}
        </ConfirmDialog>
      )}
      {setupAsk && (
        <ConfirmDialog
          title={TEMPLATE_UI.confirmTitle(TEMPLATE_COPY.name[setupAsk])}
          confirm={TEMPLATE_UI.confirmYes}
          cancel={TEMPLATE_UI.confirmNo}
          onConfirm={acceptSetup}
          onCancel={closeSetup}
        >
          <p>{TEMPLATE_UI.keeps}</p>
        </ConfirmDialog>
      )}
      {/* R4: an undo the server refused on Free. Always rendered, so the sentence is announced. */}
      <p
        className="pst-notice"
        role="status"
        data-shown={studio.notice ? true : undefined}
      >
        {studio.notice}
      </p>
      {/* §12.5: Pro has ended and the published page uses Pro. The draft stays editable on Free. */}
      {lapse && (
        <p className="pst-lapse">
          {lapse} <Link href="/pro">See Pro</Link>
        </p>
      )}
      {readOnly && (
        <div ref={bannerRef} tabIndex={-1} className="pst-banner">
          {studio.stale ? (
            <Slip tone="neutral" title="This draft changed in another tab">
              {staleBannerWords(studio.unsaved)}{' '}
              <Button
                ref={showLatestRef}
                variant="secondary"
                onClick={() => void showLatest(false)}
              >
                Show the latest
              </Button>
            </Slip>
          ) : (
            <Slip tone="neutral" title="That change needs Pro">
              Your draft is kept as it was last saved.{' '}
              <Link href="/pro">See Pro</Link>{' '}
              <Button
                ref={showLatestRef}
                variant="secondary"
                onClick={() => void showLatest(false)}
              >
                Show the latest
              </Button>
            </Slip>
          )}
          {reloadFailed && (
            <p className="pst-banner__failed" role="alert">
              {RELOAD_FAILED}
            </p>
          )}
        </div>
      )}
      <div className="pst-body">
        {wide && (
          <section className="pst-stage" aria-labelledby={`${id}-preview`}>
            {device === 'desktop' ? preview('desktop') : preview('phone')}
            <div className="pst-stage__words">
              <p id={`${id}-preview`} className="pst-stage__kicker">
                Live preview
              </p>
              <p className="pst-stage__name">{style.name}</p>
              <p className="pst-stage__mood">
                {style.mood}.{' '}
                {draft.accent === 'photo'
                  ? 'Your accent comes from your photo, checked for contrast.'
                  : draft.accent === null
                    ? `Its own accent is ${accentName}.`
                    : `Your accent is ${accentName}.`}
              </p>
              <p className="pst-stage__chip">
                <span style={{ background: accentHex }} aria-hidden="true" />
                {accentName} · {accentHex}
              </p>
            </div>
          </section>
        )}
        <div className="pst-side">
          <div role="tablist" aria-label="Page Studio" className="pst-tabs">
            {TABS.map((t, index) => (
              <button
                key={t.key}
                ref={(node) => {
                  refs.current[t.key] = node;
                }}
                type="button"
                role="tab"
                id={`${id}-${t.key}-tab`}
                aria-controls={`${id}-${t.key}-panel`}
                aria-selected={tab === t.key}
                tabIndex={tab === t.key ? 0 : -1}
                className="pst-tabs__tab"
                onClick={() => setTab(t.key)}
                onKeyDown={(event) => move(event, index)}
              >
                {t.label}
                {t.key === 'check' && (
                  <span
                    className="pst-tabs__badge"
                    data-pass={count === 0 || undefined}
                  >
                    {checkBadge(count)}
                  </span>
                )}
              </button>
            ))}
          </div>
          {TABS.map((t) => (
            <div
              key={t.key}
              role="tabpanel"
              id={`${id}-${t.key}-panel`}
              aria-labelledby={`${id}-${t.key}-tab`}
              hidden={tab !== t.key}
              className="pst-panel"
            >
              {tab === t.key &&
                (t.key === 'style' ? (
                  <StyleTab
                    draft={draft}
                    plan={plan}
                    name={profile.displayName}
                    hasAvatar={studio.context.hasAvatar}
                    photoAccent={photoAccent}
                    check={studio.check}
                    cardsId={cardsId}
                    coverChoice={coverChoice}
                    onCoverChoice={setCoverChoice}
                    coverFraming={studio.coverFraming}
                    cover={{
                      draftCover: studio.draftCover,
                      liveHasPhoto: Boolean(profile.coverChoice?.hasPhoto),
                      liveKey:
                        profile.cover?.kind === 'photo'
                          ? profile.cover.path
                          : null,
                      liveCoverChangedAt: studio.liveCoverChangedAt,
                      upload: studio.cover.upload,
                      remove: studio.cover.remove,
                      keepLive: studio.cover.keepLive,
                      busy: studio.coverBusy,
                      handleRef: coverPickerRef,
                      onBusy: setCoverPickerBusy,
                    }}
                    onCoverPhoto={() => openCoverPicker()}
                    {...(wide
                      ? {}
                      : {
                          preview: (
                            <div className="pst-phone-preview">
                              {preview('small')}
                            </div>
                          ),
                        })}
                    onChange={studio.change}
                    onBlocks={() => open('blocks')}
                    readOnly={readOnly}
                    starter={starter}
                    templates={
                      <TemplateSection
                        draft={draft}
                        plan={plan}
                        previewing={studio.previewing}
                        name={profile.displayName}
                        photoAccent={photoAccent}
                        links={shownLinks}
                        readOnly={readOnly}
                        applied={studio.templateApplied}
                        notice={studio.templateNotice}
                        onApply={studio.applyTemplate}
                        onUpdate={studio.update}
                        onUndo={() => {
                          if (canUndo) studio.undo();
                        }}
                        onMount={preloadTemplateSheets}
                      />
                    }
                  />
                ) : t.key === 'blocks' ? (
                  <BlocksTab
                    draft={draft}
                    plan={plan}
                    update={studio.update}
                    readOnly={readOnly}
                    images={studio.images}
                    upload={studio.upload}
                    links={studio.context.profile.links}
                    target={target}
                    starter={starter}
                    hints={studio.starterHints}
                  />
                ) : (
                  <CheckPanel
                    id={`${id}-tab-check`}
                    check={studio.check}
                    draft={draft}
                    images={studio.images}
                    onFix={studio.fix}
                    onInput={input}
                    onShow={showSpot}
                    onCoverPicker={() => openCoverPicker()}
                    shown={shown}
                    readOnly={readOnly}
                    {...(wide
                      ? {}
                      : {
                          preview: (
                            <div className="pst-phone-preview">
                              {preview('small')}
                            </div>
                          ),
                        })}
                  />
                ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
