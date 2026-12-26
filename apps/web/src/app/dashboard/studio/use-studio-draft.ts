'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  STUDIO_STYLES,
  STUDIO_TEMPLATES,
  applyStudioFix,
  checkDesign,
  type MyStudio,
  type SocialLink,
  type StudioCheckResult,
  type StudioDocument,
  type StudioImage,
  type StudioIssue,
  type StudioTemplateId,
} from '@tipme/contracts';
import type { PickerFraming } from '@/components/image-picker/image-picker';
import type { PickerOutcome } from '@/lib/photo-errors';
import { apiFetch } from '@/lib/session-client';
import { freshId } from './blocks-model';
import {
  coverFacts,
  coverWrites,
  type CoverFacts,
  type CoverWrites,
} from './studio-cover';
import {
  STARTER_UNDO_LABEL,
  derivedStarterHints,
  withStarter,
} from './starter-layout';
import {
  TEMPLATE_UI,
  applyTemplate as withTemplate,
  clearTemplate,
  hasNoTemplate,
  openingNotice,
  undoBase,
  withoutStaleLabels,
} from './template-model';
import {
  checkShown,
  previewsPro,
  publishOutcome,
  withHeldTemplate,
  withRefusal,
  type PublishOutcome,
  type SaveState,
} from './studio-editor-model';
import {
  PRO_UNDO_REFUSED,
  afterRefusedUndo,
  createUndoStack,
  describeChange,
  proRefusedNotice,
} from './undo-stack';

/** Edits settle this long before the draft is saved (plan Task 9). */
const SAVE_AFTER_MS = 800;

/** The undo step a template application is named for (§9.1), even when it re-applies one. */
export const TEMPLATE_UNDO_LABEL = 'template applied';

export interface StudioDraft {
  draft: StudioDocument;
  rev: number;
  /** The published version, as the server last said (always v2 now). */
  published: StudioDocument | null;
  save: SaveState;
  /** Another tab or device saved first (STUDIO_DRAFT_STALE): nothing more is saved here. */
  stale: boolean;
  /**
   * A save needed Pro and the editor couldn't repair it: the server refused it (403
   * STUDIO_PRO_REQUIRED) and taking out what isn't held (the saved draft, the published version)
   * left nothing to take out, so the two disagree. The screen goes back to the draft as last saved,
   * and nothing more is saved until a reload. The usual refusal, Pro ending mid-session, is
   * repaired instead and editing carries on (`notice` says what was taken out).
   */
  proRequired: boolean;
  /** This tab has edits the server doesn't have yet (or never will, once the draft is stale). */
  unsaved: boolean;
  /**
   * A Free preview of a Pro style (§12.4): the draft holds a Pro style that neither the stored
   * draft nor the published version holds. It is kept in memory only: no save is sent while it
   * lasts. Choosing a free style ends it and saves again; Undo ends it too.
   */
  previewing: boolean;
  /**
   * Something to undo (§12.2), and what: "style changed to Clear". A preview isn't a step: while
   * one lasts, Undo ends it (back to the draft before it, nothing popped), named for the change it
   * takes back. The free style that ends a preview is one step, from the draft before the preview.
   */
  canUndo: boolean;
  undoLabel: string | null;
  /**
   * A sentence about the last refused save: an undo re-adding a Pro item on Free that this session
   * saved away (R4), or a save refused because Pro ended mid-session, naming what was taken out.
   * Gone with the next change.
   */
  notice: string | null;
  /**
   * The server's facts: the plan, the cover Publish would show (the draft cover, else the live
   * one), whether there is a profile photo.
   */
  context: MyStudio['context'];
  plan: MyStudio['plan'];
  photoAccent: MyStudio['photoAccent'];
  /** How the cover Publish would show was framed for phones (the Style tab's framing nudge). */
  coverFraming: MyStudio['coverFraming'];
  /**
   * The cover photo chosen in Studio and not yet published (spec 2026-12-07-studio-cover-upload
   * §4.3): a change to publish or discard on its own.
   */
  draftCover: MyStudio['draftCover'];
  /** When the live cover photo was last set or removed (Settings, staff, a publish). */
  liveCoverChangedAt: MyStudio['liveCoverChangedAt'];
  /**
   * Reads the server's facts again after the profile changed elsewhere (a cover uploaded or
   * framed in Settings, removed by staff): the cover facts and the check's context are taken, the
   * draft being edited here never moves.
   */
  refreshCover(): Promise<void>;
  /**
   * The cover picker's writes (§4.4), one at a time for the whole editor (`coverWrites`, final
   * review I2): a second is refused while one is on its way, wherever it comes from. Each
   * answer's facts are taken at once, so `coverKind`, the framing nudge, the Check notice and
   * Publish/Discard follow without a reload; an older answer arriving late is ignored. Undo
   * doesn't cover them: the photo has "Keep my live cover", and Discard clears it.
   */
  cover: {
    /** `PUT /v1/me/studio/cover`, as Settings sends a cover; the picker shows the outcome. */
    upload(picture: Blob, framing?: PickerFraming): Promise<PickerOutcome>;
    /** "Remove photo" (`POST /v1/me/studio/cover/remove`): false when it wasn't done, null refused. */
    remove(): Promise<boolean | null>;
    /** "Keep my live cover" (`DELETE /v1/me/studio/cover`): false when it wasn't done, null refused. */
    keepLive(): Promise<boolean | null>;
    /** One of TipMe's own covers, waiting for Publish (`PUT /v1/me/studio/cover-design`); null refused. */
    choose: CoverWrites['choose'];
  };
  /** A cover write on its way: Publish, Discard and the picker's buttons wait for it. */
  coverBusy: boolean;
  /** The editor's own check on every change; the server's once a save has checked this draft. */
  check: StudioCheckResult;
  /** The page's Studio photos, including ones uploaded in this editor (the preview draws these). */
  images: StudioImage[];
  change(next: StudioDocument): void;
  /** A change made from the latest draft (an edit that lands after an upload or a moment's wait). */
  update(fn: (doc: StudioDocument) => StudioDocument): void;
  fix(issue: StudioIssue, fixId: string): void;
  /**
   * "Start with this layout" (addendum §7.6): appends the style's empty starter blocks to the
   * latest draft as one undo step ("starter layout added") and saves like any change. Does nothing
   * unless the latest draft is offered it (Creator or Professional, no blocks, Pro), so a second
   * press, or one landing after the first, adds nothing.
   */
  startLayout(): void;
  /**
   * The starter headings' placeholder hints, by block id: never saved. This session's, and a
   * template's derived from the blocks, so they come back after a reload (templates §9.2).
   */
  starterHints: Record<string, string>;
  /**
   * Applies a template to the latest draft (templates design §9.1, §9.3), or with null removes it
   * ("No template"), as one undo step, named "template applied" even when it re-applies the
   * template a style switch hid. Does nothing when the latest draft already shows that template
   * (or has none, for null), so a double tap, or a tap landing during a save, is one step.
   */
  applyTemplate(id: StudioTemplateId | null): void;
  /** The template just applied, while that is the last change (the section's status line). */
  templateApplied: StudioTemplateId | null;
  /**
   * The Templates section's sentence: how many link labels a template change dropped (§9.3), or,
   * on opening, a link whose URL changed since its label was chosen (ruling T9). Gone with the next
   * change.
   */
  templateNotice: string | null;
  /**
   * Uploads a photo (`POST /v1/me/studio/images`): the id of the new image, or the API's error
   * code. It isn't on the page until a block or row uses it.
   */
  upload(file: Blob): Promise<{ imageId: string } | { code: string }>;
  /** Saves now (after a failure). */
  retry(): void;
  /** Drops this tab's edits for the latest saved draft: false when the latest couldn't be read. */
  reload(): Promise<boolean>;
  /**
   * Goes back one step (§12.2) and saves it at once, like any change. On Free, the server refuses a
   * step that re-adds a Pro item saved away this session (403): the draft stays as last saved, the
   * step stays undone, `notice` says why, and editing carries on.
   */
  undo(): void;
  /**
   * Throws the draft away (`DELETE /v1/me/studio/draft`, §12.3): it becomes the published version,
   * or Classic with no blocks. Undo is cleared. False when the server didn't do it.
   */
  discard(): Promise<boolean>;
  /**
   * Saves what is left, then publishes (`POST /v1/me/studio/publish`, §12.1): 'published', the
   * server's issues when its check refuses (422 STUDIO_DESIGN_CHECK_FAILED; they replace the
   * editor's until the next edit), or why it failed: the network (it may have gone through),
   * another tab saved first, Studio switched off (404), or anything else (not saved included).
   */
  publish(): Promise<PublishOutcome>;
}

/**
 * The draft being edited (plan Task 9's `useStudioDraft`, G1 part): the document, the design check
 * on every change, and a debounced save to `PUT /v1/me/studio/draft` naming the revision it was
 * based on. Saving never needs a passing check; publishing does (§12.1). Undo (§12.2) is an
 * in-memory stack of earlier drafts; discard (§12.3) goes back to the published version.
 */
export function useStudioDraft(
  initial: MyStudio,
  /** Every link the profile stores (stale labels are judged against all of them, ruling T9). */
  links: readonly SocialLink[] = [],
): StudioDraft {
  const [draft, setDraft] = useState(initial.draft);
  const [published, setPublished] = useState(initial.published);
  /** `published`, for the save loop (what a refused undo may restore from, §11). */
  const publishedNow = useRef(initial.published);
  const [context, setContext] = useState(initial.context);
  const [plan, setPlan] = useState(initial.plan);
  /** `plan`, for the save loop (whether a Pro style is a preview, §12.4). */
  const planNow = useRef(initial.plan);
  const [photoAccent, setPhotoAccent] = useState(initial.photoAccent);
  const [coverFraming, setCoverFraming] = useState(initial.coverFraming);
  const [draftCover, setDraftCover] = useState(initial.draftCover);
  const [liveCoverChangedAt, setLiveCoverChangedAt] = useState(
    initial.liveCoverChangedAt,
  );
  const [images, setImages] = useState(initial.images);
  const imagesNow = useRef(initial.images);
  const [server, setServer] = useState<{
    doc: string;
    check: StudioCheckResult;
  } | null>(() => ({
    doc: JSON.stringify(initial.draft),
    check: initial.check,
  }));
  const [save, setSave] = useState<SaveState>('saved');
  const [stale, setStale] = useState(false);
  const [proRequired, setProRequired] = useState(false);
  /** The server's issues for the draft it refused to publish, until the next edit. */
  const [refused, setRefused] = useState<{
    doc: string;
    issues: StudioIssue[];
  } | null>(null);
  const rev = useRef(initial.rev);
  const [shownRev, setShownRev] = useState(initial.rev);
  const latest = useRef(initial.draft);
  /**
   * The draft before any preview (§12.4): `latest` except while a Free page previews a Pro style.
   * Undo steps are taken from it, so a preview never becomes a step of its own.
   */
  const base = useRef(initial.draft);
  const previewingNow = useRef(false);
  const [previewing, setPreviewing] = useState(false);
  const markPreviewing = useCallback((on: boolean) => {
    previewingNow.current = on;
    setPreviewing(on);
  }, []);
  const saved = useRef(JSON.stringify(initial.draft));
  /** `saved`, for rendering (whether this tab has unsaved edits). */
  const [savedBody, setSavedBody] = useState(saved.current);
  const markSaved = useCallback((body: string) => {
    saved.current = body;
    setSavedBody(body);
  }, []);
  const stack = useRef(createUndoStack());
  const [undoLabel, setUndoLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [starterHints, setStarterHints] = useState<Record<string, string>>({});
  const linksNow = useRef(links);
  useEffect(() => {
    linksNow.current = links;
  }, [links]);
  const [templateApplied, setTemplateApplied] =
    useState<StudioTemplateId | null>(null);
  // Ruling T9: shown once, on opening, where the pickers show; the next Pro save drops the stale
  // labels (final review M-3: never on Free, where nothing can be chosen again).
  const [templateNotice, setTemplateNotice] = useState<string | null>(() =>
    openingNotice(initial.draft, links, initial.plan),
  );
  /**
   * Set by an undo until a save that includes it is answered: a 403 STUDIO_PRO_REQUIRED for that
   * save is the undo refused (R4), not the read-only kind. A fresh object per undo.
   */
  const undoing = useRef<object | null>(null);
  /** A discard is on its way: edits and saves wait for it. */
  const discarding = useRef(false);
  const sending = useRef<Promise<void> | null>(null);
  const blocked = useRef(false);
  /** Blocked because another tab saved first (as opposed to a save that needed Pro). */
  const staleNow = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /** The server's facts from any answer (`coverFacts`): never the revision or the published page. */
  const adoptFacts = useCallback((facts: CoverFacts) => {
    setContext(facts.context);
    setPlan(facts.plan);
    planNow.current = facts.plan;
    setPhotoAccent(facts.photoAccent);
    setCoverFraming(facts.coverFraming);
    setDraftCover(facts.draftCover);
    setLiveCoverChangedAt(facts.liveCoverChangedAt);
    imagesNow.current = facts.images;
    setImages(facts.images);
    setServer(facts.server);
  }, []);

  /**
   * The cover writes' one gate for this editor (final review I2): made once, so it outlives the
   * Style tab's picker. `coverBusy` while a write is on its way.
   */
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverWriter] = useState(() =>
    coverWrites({ adopt: adoptFacts, setBusy: setCoverBusy }),
  );

  const adopt = useCallback(
    (studio: MyStudio) => {
      rev.current = studio.rev;
      setShownRev(studio.rev);
      setPublished(studio.published);
      publishedNow.current = studio.published;
      adoptFacts(coverFacts(studio));
    },
    [adoptFacts],
  );

  /** Whether this draft is a Free preview of a Pro style, judged against what the server holds. */
  const isPreview = useCallback(
    (doc: StudioDocument) =>
      previewsPro(
        doc,
        {
          draft: JSON.parse(saved.current) as StudioDocument,
          published: publishedNow.current,
        },
        planNow.current,
      ),
    [],
  );

  // One save at a time, each on the revision the last one returned. Edits made while a save was on
  // its way go in the next round, until the saved draft is the latest. A second caller waits for
  // the save already on its way (publishing does).
  const send = useCallback((): Promise<void> => {
    if (sending.current) return sending.current;
    if (blocked.current) return Promise.resolve();
    const round = (async () => {
      for (;;) {
        // Whether this round carries an undo (it read the draft after one).
        const undo = undoing.current;
        // A preview is never sent (§12.4): the server would refuse the switch. The draft before
        // it is, so an edit made just before a preview is saved (on the pause, on leaving). An
        // undo is sent as it is, so the server judges it and a refusal is repaired as R4 says.
        const doc =
          !undo && isPreview(latest.current) ? base.current : latest.current;
        const body = JSON.stringify(doc);
        if (body === saved.current) {
          setSave('saved');
          return;
        }
        setSave('saving');
        const result = await apiFetch<MyStudio>('/v1/me/studio/draft', {
          method: 'PUT',
          body: { rev: rev.current, draft: doc },
        });
        if (!result.ok) {
          if (result.code === 'STUDIO_DRAFT_STALE') {
            blocked.current = true;
            staleNow.current = true;
            setStale(true);
          } else if (result.code === 'STUDIO_PRO_REQUIRED' && undo) {
            // An undo that re-adds a Pro item this session saved away (R4). Put back only what
            // the server wouldn't take, judged as the server judges it (held by the stored draft
            // or the published version), in the draft now (edits typed while this save was on its
            // way stay) and in every step left. Then save what is left, and keep editing.
            undoing.current = null;
            const kept = afterRefusedUndo(stack.current, latest.current, {
              draft: JSON.parse(saved.current) as StudioDocument,
              published: publishedNow.current,
            });
            latest.current = kept;
            base.current = kept;
            setDraft(kept);
            setUndoLabel(stack.current.peek()?.label ?? null);
            setNotice(PRO_UNDO_REFUSED);
            continue;
          } else if (result.code === 'STUDIO_PRO_REQUIRED') {
            // Pro ended while this tab was editing (the plan read under the server's lock is Free).
            // The same repair as a refused undo: take out only the Pro parts neither the saved
            // draft nor the published version holds, in the draft now (edits typed while this save
            // was on its way stay) and in every step left, say what went, and save what is left.
            // The editor stays editable within the Free rules, as the lapse banner says (§12.5).
            const sentDoc = latest.current;
            const repaired = afterRefusedUndo(stack.current, sentDoc, {
              draft: JSON.parse(saved.current) as StudioDocument,
              published: publishedNow.current,
            });
            const said = proRefusedNotice(sentDoc, repaired);
            if (said) {
              planNow.current = 'free';
              setPlan('free');
              setContext((c) => ({ ...c, plan: 'free' }));
              latest.current = repaired;
              base.current = repaired;
              markPreviewing(false);
              setDraft(repaired);
              setUndoLabel(stack.current.peek()?.label ?? null);
              setNotice(said);
              continue;
            }
            // Nothing to take out: the server holds something this tab doesn't know. Read-only.
            blocked.current = true;
            setProRequired(true);
            // The refused change never reached the server: show the draft as it was last saved,
            // so the screen and the preview say what "kept as it was last saved" says.
            const kept = JSON.parse(saved.current) as StudioDocument;
            latest.current = kept;
            base.current = kept;
            markPreviewing(false);
            setDraft(kept);
            setSave('saved');
            return;
          }
          setSave('failed');
          return;
        }
        markSaved(body);
        if (undo && undoing.current === undo) undoing.current = null;
        adopt(result.data);
      }
    })().finally(() => {
      sending.current = null;
    });
    sending.current = round;
    return round;
  }, [adopt, isPreview, markPreviewing, markSaved]);

  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    setSave('pending');
    timer.current = setTimeout(() => void send(), SAVE_AFTER_MS);
  }, [send]);

  /** A change to the draft; `label` names its undo step when the usual words don't fit. */
  const apply = useCallback(
    (change: StudioDocument, label?: string) => {
      if (blocked.current || discarding.current) return;
      setNotice(null);
      setTemplateNotice(null);
      setTemplateApplied(null);
      let next = change;
      if (!isPreview(next)) {
        // Free, a preview ending on a page that doesn't show the template: its fields go back to
        // what is held, silently (ruling P-3). Pro: labels whose link changed or went (T9).
        next = withHeldTemplate(
          next,
          {
            draft: JSON.parse(saved.current) as StudioDocument,
            published: publishedNow.current,
          },
          planNow.current,
        );
        if (planNow.current === 'pro')
          next = withoutStaleLabels(next, linksNow.current);
      }
      latest.current = next;
      setDraft(next);
      // Described against, and undone to, the base without the labels this save drops (M-2).
      const from = isPreview(next)
        ? base.current
        : undoBase(base.current, planNow.current, linksNow.current);
      const described = describeChange(from, next);
      const step = described && label ? { label } : described;
      if (isPreview(next)) {
        // Kept in memory: no step, and nothing new to save (a save already waiting for the pause
        // still sends the draft before the preview). Undo takes back the whole preview, edits
        // made during it included, so its name is the style change.
        markPreviewing(true);
        setUndoLabel(`style changed to ${STUDIO_STYLES[next.style].name}`);
        return;
      }
      markPreviewing(false);
      if (step)
        stack.current.push(
          from,
          step.label,
          'field' in step ? step.field : undefined,
        );
      base.current = next;
      setUndoLabel(stack.current.peek()?.label ?? null);
      schedule();
    },
    [isPreview, markPreviewing, schedule],
  );

  const change = useCallback((next: StudioDocument) => apply(next), [apply]);

  const applyTemplate = useCallback(
    (id: StudioTemplateId | null) => {
      if (blocked.current || discarding.current) return;
      // From the latest draft, never what was last drawn: a second tap sees the first one.
      const from = latest.current;
      if (id === null) {
        if (!hasNoTemplate(from)) apply(clearTemplate(from));
        return;
      }
      if (from.template === id && from.style === STUDIO_TEMPLATES[id].style)
        return;
      const made = withTemplate(from, id);
      apply(made.doc, TEMPLATE_UNDO_LABEL);
      setTemplateApplied(id);
      if (made.dropped) setTemplateNotice(TEMPLATE_UI.dropped(made.dropped));
    },
    [apply],
  );

  const startLayout = useCallback(() => {
    if (blocked.current || discarding.current) return;
    // From the latest draft and plan, never what was last drawn: a second press sees the blocks.
    const from = latest.current;
    const made = withStarter(from, planNow.current, (taken) =>
      freshId(from, taken),
    );
    if (!made) return;
    setStarterHints((hints) => ({ ...hints, ...made.hints }));
    apply(made.doc, STARTER_UNDO_LABEL);
  }, [apply]);

  const update = useCallback(
    (fn: (doc: StudioDocument) => StudioDocument) => {
      const next = fn(latest.current);
      if (next !== latest.current) change(next);
    },
    [change],
  );

  const fix = useCallback(
    (issue: StudioIssue, fixId: string) =>
      change(applyStudioFix(latest.current, issue, fixId)),
    [change],
  );

  // A new photo changes the server's facts (its size, for the check) but not the draft or its rev.
  const upload = useCallback(async (file: Blob) => {
    const result = await apiFetch<MyStudio>('/v1/me/studio/images', {
      method: 'POST',
      file,
    });
    if (!result.ok) return { code: result.code };
    // The answer is the whole studio (`meta.imageId` names the new one, but the session client
    // reads only `data`): the new photo is the one this editor didn't have.
    const known = new Set(imagesNow.current.map((i) => i.imageId));
    const added = result.data.images.find((i) => !known.has(i.imageId));
    if (!added) return { code: 'UNKNOWN' };
    const imageId = added.imageId;
    imagesNow.current = result.data.images;
    setImages(result.data.images);
    setContext(result.data.context);
    return { imageId };
  }, []);

  /** Shows a draft the server just gave (the latest, or the one a discard left): nothing to undo. */
  const restart = useCallback(
    (studio: MyStudio) => {
      clearTimeout(timer.current);
      blocked.current = false;
      staleNow.current = false;
      undoing.current = null;
      latest.current = studio.draft;
      base.current = studio.draft;
      markPreviewing(false);
      markSaved(JSON.stringify(studio.draft));
      setDraft(studio.draft);
      adopt(studio);
      stack.current.clear();
      setUndoLabel(null);
      setNotice(null);
      setTemplateNotice(null);
      setTemplateApplied(null);
      setRefused(null);
      setStale(false);
      setProRequired(false);
      setSave('saved');
    },
    [adopt, markPreviewing, markSaved],
  );

  const reload = useCallback(async () => {
    const result = await apiFetch<MyStudio>('/v1/me/studio');
    if (!result.ok) return false;
    restart(result.data);
    return true;
  }, [restart]);

  const undo = useCallback(() => {
    if (blocked.current || discarding.current) return;
    if (previewingNow.current) {
      // Ends the preview: back to the draft before it. Nothing is popped; nothing new to save
      // unless an edit from before the preview is still waiting.
      markPreviewing(false);
      setNotice(null);
      setTemplateNotice(null);
      setTemplateApplied(null);
      latest.current = base.current;
      setDraft(base.current);
      setUndoLabel(stack.current.peek()?.label ?? null);
      if (JSON.stringify(base.current) === saved.current) {
        clearTimeout(timer.current);
        setSave('saved');
      } else schedule();
      return;
    }
    const step = stack.current.pop();
    setUndoLabel(stack.current.peek()?.label ?? null);
    if (!step) return;
    setNotice(null);
    setTemplateNotice(null);
    setTemplateApplied(null);
    undoing.current = {};
    latest.current = step.doc;
    base.current = step.doc;
    setDraft(step.doc);
    // Saved at once rather than after the pause, so a refusal (R4) can't take later edits with it.
    clearTimeout(timer.current);
    setSave('saving');
    void send();
  }, [markPreviewing, schedule, send]);

  const discard = useCallback(async () => {
    // Not while a cover write is on its way: its answer would bring a draft cover back.
    if (discarding.current || coverWriter.busy()) return false;
    discarding.current = true;
    clearTimeout(timer.current);
    try {
      // A save on its way lands first, so it can't bring the draft back after the discard.
      if (sending.current) await sending.current;
      const result = await apiFetch<MyStudio>('/v1/me/studio/draft', {
        method: 'DELETE',
      });
      if (!result.ok) {
        // Nothing was thrown away: edits not yet saved go on saving.
        if (
          !blocked.current &&
          saved.current !== JSON.stringify(latest.current)
        )
          timer.current = setTimeout(() => void send(), SAVE_AFTER_MS);
        return false;
      }
      restart(result.data);
      return true;
    } finally {
      discarding.current = false;
    }
  }, [coverWriter, restart, send]);

  // Leaving with an edit not yet saved: save it now (another dashboard page, or closing the tab,
  // when the browser also asks first).
  // A preview alone has nothing to lose (it is never saved); what counts is the draft before it.
  useEffect(() => {
    const unsaved = () => saved.current !== JSON.stringify(base.current);
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      void send();
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    const pending = timer;
    return () => {
      window.removeEventListener('beforeunload', warn);
      clearTimeout(pending.current);
      if (unsaved()) void send();
    };
  }, [send]);

  const publish = useCallback(async (): Promise<PublishOutcome> => {
    // Not while a cover write is on its way: Publish would race it (the editor's bar is off too).
    if (coverWriter.busy()) return { failed: 'other' };
    clearTimeout(timer.current);
    const unsaved = () =>
      blocked.current || saved.current !== JSON.stringify(latest.current);
    // A save on its way may end before an edit made meanwhile: one more round catches it.
    await send();
    if (unsaved()) await send();
    if (unsaved())
      return {
        failed: blocked.current && staleNow.current ? 'stale' : 'other',
      };
    const doc = saved.current;
    const result = await apiFetch<MyStudio>('/v1/me/studio/publish', {
      method: 'POST',
      body: { rev: rev.current },
    });
    const outcome = publishOutcome(result);
    if (result.ok) {
      setRefused(null);
      adopt(result.data);
    } else if (outcome !== 'published' && 'issues' in outcome) {
      setRefused({ doc, issues: outcome.issues });
    } else if (outcome !== 'published' && outcome.failed === 'stale') {
      blocked.current = true;
      staleNow.current = true;
      setStale(true);
    }
    return outcome;
  }, [adopt, coverWriter, send]);

  const { refresh: refreshCover, cover } = useMemo(
    () => ({
      refresh: coverWriter.refresh,
      cover: {
        upload: coverWriter.upload,
        remove: coverWriter.remove,
        keepLive: coverWriter.keepLive,
        choose: coverWriter.choose,
      },
    }),
    [coverWriter],
  );

  const local = useMemo(() => checkDesign(draft, context), [draft, context]);
  // A template's hints from the blocks (they come back after a reload), then this session's.
  const hints = useMemo(
    () => ({ ...derivedStarterHints(draft), ...starterHints }),
    [draft, starterHints],
  );
  return {
    draft,
    rev: shownRev,
    published,
    save,
    stale,
    proRequired,
    unsaved: JSON.stringify(draft) !== savedBody,
    previewing,
    canUndo: undoLabel !== null,
    undoLabel,
    notice,
    context,
    plan,
    photoAccent,
    coverFraming,
    draftCover,
    liveCoverChangedAt,
    refreshCover,
    cover,
    coverBusy,
    check: withRefusal(draft, checkShown(draft, local, server), refused),
    images,
    upload,
    change,
    update,
    fix,
    startLayout,
    starterHints: hints,
    applyTemplate,
    templateApplied,
    templateNotice,
    retry: () => void send(),
    reload,
    undo,
    discard,
    publish,
  };
}
