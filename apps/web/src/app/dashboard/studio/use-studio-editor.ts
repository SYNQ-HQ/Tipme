'use client';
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
import { flushSync } from 'react-dom';
import { useRecipient } from '@/components/account/recipient-context';
import type {
  ImagePickerHandle,
  CoverShape,
} from '@/components/image-picker/image-picker';
import { useLiveEvents } from '@/components/live/live-provider';
import { styleFromQuery } from '@/lib/redesign-suggestions';
import { apiFetch } from '@/lib/session-client';
import type { BlocksTarget } from './blocks-tab';
import { fixTarget } from './blocks-model';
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
import {
  barHolds,
  hasChangesToDiscard,
  lapseBanner,
  type PublishFailure,
} from './studio-editor-model';
import type { PreviewDevice } from './studio-preview';
import type { Starter } from './style-tab';
import { starterOffer, starterOffered } from './starter-layout';
import {
  shownTemplate,
  templateEntry,
  templateFromQuery,
} from './template-model';
import { accentHeading, withStyle } from './style-tab-model';
import { useStudioDraft } from './use-studio-draft';

/**
 * Page Studio's editor logic (styles spec §10–§12), moved here unchanged from studio-editor.tsx so
 * today's editor and the poster Studio (behind the dashboard_poster switch) share it: the draft,
 * the publish gate, discard, undo, setup's template question, the cover picker's reach and the
 * check's spots. Both draw from what it returns; neither has rules of its own.
 */

/** The tabs, in the canvas's order. */
export const TABS = [
  { key: 'style', label: 'Style' },
  { key: 'blocks', label: 'Blocks' },
  { key: 'check', label: 'Check' },
] as const;
export type Tab = (typeof TABS)[number]['key'];

/** Every template is on one of these two styles (templates design §7.1). */
const TEMPLATE_SHEETS: readonly StudioStyleId[] = ['creator', 'professional'];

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

/** The editor's first read: the draft, the switch's 404 (off), or a failure with a retry. */
export function useStudioRead() {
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
  return { answer, read };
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

/** The same for `?style=`, which Home's "See it on my page" sends. */
function dropStyleQuery() {
  const url = new URL(window.location.href);
  url.searchParams.delete('style');
  window.history.replaceState(
    null,
    '',
    `${url.pathname}${url.search}${url.hash}`,
  );
}

/** One empty list, so a profile without links doesn't hand the hook a new array each render. */
const NO_LINKS: readonly SocialLink[] = [];

export function useStudioEditor(
  initial: MyStudio,
  options: {
    /** The cover picker is about to be needed: a screen that keeps it in its own part shows that. */
    onShowCover?(): void;
  } = {},
) {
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
  const { applyTemplate, change } = studio;
  useEffect(() => {
    if (setupRead.current) return;
    setupRead.current = true;
    const query = new URLSearchParams(window.location.search);
    // As if they had picked that style here: in the draft, with Undo, and never on the page by itself.
    if (query.has('style')) {
      const style = styleFromQuery(query.get('style'));
      if (style && style !== initial.draft.style)
        change(withStyle(initial.draft, style, initial.draft.cover));
      dropStyleQuery();
    }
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
  }, [initial, applyTemplate, change]);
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
  const published: boolean | 'same' =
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

  /** True once the server threw the draft away. */
  const discard = async (): Promise<boolean> => {
    if (discardAsk?.busy) return false;
    setDiscardAsk({ busy: true, failed: false });
    const done = await studio.discard();
    if (done) {
      setDiscardAsk(null);
      setCoverChoice(studio.published?.cover ?? 'yours');
    } else setDiscardAsk({ busy: false, failed: true });
    return done;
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
  /** True once it is published. */
  const publish = async (): Promise<boolean> => {
    if (gate?.busy || readOnly || studio.coverBusy) return false;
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
    return outcome === 'published';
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
    showStyle: () => {
      setTab('style');
      options.onShowCover?.();
    },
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
  const accentName = accentHeading(draft);
  const accentHex = accentValues(
    draft.style,
    draft.accent,
    'light',
    photoAccent,
  ).fill.toUpperCase();
  return {
    id,
    studio,
    wide,
    tab,
    setTab,
    device,
    setDevice,
    target,
    coverChoice,
    setCoverChoice,
    coverPickerRef,
    setCoverPickerBusy,
    refs,
    publishRef,
    gate,
    setGate,
    bannerRef,
    showLatestRef,
    reloadFailed,
    discardAsk,
    setDiscardAsk,
    setupAsk,
    closeSetup,
    acceptSetup,
    cardsId,
    readOnly,
    count,
    draft,
    plan,
    photoAccent,
    published,
    canUndo,
    shownLinks,
    preload,
    preloadTemplateSheets,
    spots,
    go,
    showSpot,
    shown,
    onShown,
    canDiscard,
    bar,
    showLatest,
    discard,
    closeGate,
    publish,
    open,
    openCoverPicker,
    onCoverFile,
    input,
    move,
    starter,
    style,
    proStyle,
    lapse,
    coverFromPreview,
    accentName,
    accentHex,
    profile,
  };
}
export type StudioEditorModel = ReturnType<typeof useStudioEditor>;
