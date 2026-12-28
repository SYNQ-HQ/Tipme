import { useRouter } from 'expo-router';
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import type { MyStudio, StudioIssue } from '@tipme/contracts';
import {
  RELOAD_FAILED,
  staleBannerWords,
} from '@/app/dashboard/studio/studio-editor-model';
import { undoButtonName } from '@/app/dashboard/studio/undo-stack';
import {
  useStudioEditor,
  useStudioRead,
  type StudioEditorModel,
} from '@/app/dashboard/studio/use-studio-editor';
import { RecipientContext } from '@/components/account/recipient-context';
import { PRO } from '@/lib/dashboard-nav';
import { PARTS, statusWords, type Part } from '@/lib/redesign-studio';
import { Bone, Bones, LoadFailed, Notice, Panel } from '~/ui/parts';
import { Button, buzz, Press, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, GAP, RADIUS, TAP, useTheme, useWide } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { useReturn } from '~/withdraw/parts';
import { Hint, IconAct } from './bits';
import { Blocks } from './blocks';
import { Check } from './check';
import { Cover } from './cover';
import { Leave } from './leave';
import { Look } from './look';
import { Preview } from './preview';
import { StudioSheets } from './sheets';
import { lendTemplate, takeTemplateBack } from './template-address';
import { useCoverPick } from './use-cover-pick';

const TITLE = 'Design my page';
const MY_PAGE = '/dashboard/settings#page';
/** After the starter offer goes, a second tap would land on what moved up into its place. */
const SETTLE_MS = 350;

/**
 * Design my page (studio.tsx on the website): Look, Cover, Blocks and Check under a live preview. The
 * draft, the check, Publish, Discard and undo are the website's own editor; only the drawing is here.
 */
export function Studio({ template }: { template: string | null }) {
  const hasPage = useContext(RecipientContext) !== null;
  // Coming back to it opens it afresh, as the website does: Pro may have been bought in between.
  const [visit, setVisit] = useState(0);
  return hasPage ? (
    <Reading
      key={visit}
      template={template}
      again={() => setVisit((n) => n + 1)}
    />
  ) : (
    <NotOpen />
  );
}

const NotOpen = () => (
  <Screen title={TITLE}>
    <Panel title="This isn’t open yet">
      <Hint>Your page stays as it is for now.</Hint>
      <Button label="Back to My page" href={MY_PAGE} style={styles.back} />
    </Panel>
  </Screen>
);

type Opened = { template: string | null; again: () => void };

function Reading(opened: Opened) {
  const { answer, read } = useStudioRead();
  if (answer.state === 'ready')
    return <Editor initial={answer.studio} {...opened} />;
  if (answer.state === 'off') return <NotOpen />;
  return (
    <Screen title={TITLE}>
      {answer.state === 'loading' ? (
        <>
          <Bones label="Loading your design" heights={[340]} />
          <Panel style={styles.wait}>
            {[26, 90, 44, 90].map((height, i) => (
              <Bone key={i} on="sheet" height={height} />
            ))}
          </Panel>
        </>
      ) : (
        <LoadFailed onRetry={read} />
      )}
    </Screen>
  );
}

function Editor({ initial, template, again }: Opened & { initial: MyStudio }) {
  const t = useTheme();
  const wide = useWide();
  const router = useRouter();
  const still = useReducedMotion();
  // Around the editor's own first effect, which reads the address.
  useEffect(() => {
    if (template) lendTemplate(template);
  }, [template]);
  // Cover is its own part here; the editor keeps it with the styles.
  const [cover, setCover] = useState(false);
  const editor = useStudioEditor(initial, {
    onShowCover: () => setCover(true),
  });
  useEffect(() => {
    if (!template) return;
    takeTemplateBack();
    router.setParams({ template: undefined });
  }, [template, router]);

  const { studio, readOnly, canUndo, published, profile, lapse, canDiscard } =
    editor;
  const pick = useCoverPick(editor);
  const [asked, setAsked] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const toTop = () => scroll.current?.scrollTo({ y: 0, animated: !still });

  useReturn(() => {
    // Something here isn't saved: keep it on the screen rather than read over it.
    if (studio.save === 'saved' && !studio.coverBusy && !pick.resting) again();
  });

  const part: Part =
    editor.tab === 'style' ? (cover ? 'cover' : 'look') : editor.tab;
  const show = (next: Part) => {
    setCover(next === 'cover');
    editor.setTab(next === 'look' || next === 'cover' ? 'style' : next);
  };
  /** A fix that needs the person: the styles, or a block's form. */
  const input = (issue: StudioIssue, fixId: string) => {
    if (fixId === 'choose-free-style') show('look');
    else {
      setCover(false);
      editor.input(issue, fixId);
    }
  };

  const settling = useSettling(editor.starter !== null);
  const discardOff = editor.bar.discardOff || pick.resting;
  // Nothing new to put on the page: Publish waits, as Discard does.
  const publishOff =
    readOnly || studio.coverBusy || pick.resting || !canDiscard;

  const seen = (
    <View style={styles.seen}>
      <Preview editor={editor} />
      <Txt
        kind="small"
        weight={600}
        color={t.ink}
        center
        accessibilityLiveRegion="polite"
      >
        {statusWords({
          save: studio.save,
          changed: published === 'same' ? false : canDiscard,
          previewing: studio.previewing,
          live: profile.pageState === 'live',
          lapsed: lapse !== null,
        })}
      </Txt>
      {studio.save === 'failed' && !readOnly && !studio.previewing && (
        <Button
          kind="ground"
          small
          label="Try saving again"
          style={styles.again}
          onPress={studio.retry}
        />
      )}
    </View>
  );
  const panel = (
    <View>
      <View
        pointerEvents={readOnly || settling ? 'none' : 'auto'}
        accessibilityElementsHidden={readOnly}
        importantForAccessibility={readOnly ? 'no-hide-descendants' : 'auto'}
      >
        <Panel testID="studio-panel">
          {part === 'look' ? (
            <Look editor={editor} toTop={toTop} />
          ) : part === 'cover' ? (
            <Cover
              editor={editor}
              pick={pick}
              asked={asked}
              onAsked={() => setAsked(false)}
            />
          ) : part === 'blocks' ? (
            <Blocks editor={editor} />
          ) : (
            <Check
              editor={editor}
              onInput={input}
              toTop={toTop}
              onAddPhoto={() => {
                editor.openCoverPicker();
                setAsked(true);
              }}
            />
          )}
        </Panel>
      </View>
      <View style={styles.only}>
        <Txt kind="small" weight={600} color={t.ink}>
          Only the look lives here. Change your name, bio, links and amounts in
          My page.
        </Txt>
        <TextButton label="Go to My page" href={MY_PAGE} />
      </View>
    </View>
  );
  return (
    // `Screen` types this ref as the component, not as what the ref holds.
    <Screen title={TITLE} scrollRef={scroll as never}>
      <Banners editor={editor} />
      <Parts part={part} count={editor.count} onChange={show} />
      <View style={styles.acts}>
        <IconAct
          on="ground"
          icon="undo"
          label={canUndo ? undoButtonName(studio.undoLabel) : 'Undo'}
          off={!canUndo}
          onPress={() => {
            if (!canUndo) return;
            studio.undo();
            say('Undone');
          }}
        />
        <Button
          kind="ground"
          label="Discard"
          disabled={discardOff}
          style={styles.act}
          onPress={() => editor.setDiscardAsk({ busy: false, failed: false })}
        />
        <Button
          kind={t.look === 'light' ? 'black' : 'white'}
          label="Publish"
          disabled={publishOff}
          style={styles.act}
          onPress={() => editor.setGate({ busy: false, failure: null })}
        />
      </View>
      {wide ? (
        <View style={styles.wide}>
          <View style={styles.column}>{panel}</View>
          <View style={styles.column}>{seen}</View>
        </View>
      ) : (
        <>
          {seen}
          {panel}
        </>
      )}
      <StudioSheets editor={editor} chosen={pick.chosen} onInput={input} />
      <Leave studio={studio} />
    </Screen>
  );
}

function useSettling(offering: boolean): boolean {
  const [offered, setOffered] = useState(offering);
  const [settling, setSettling] = useState(false);
  if (offering !== offered) {
    setOffered(offering);
    setSettling(!offering);
  }
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => setSettling(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [settling]);
  return settling;
}

/** Look, Cover, Blocks and Check, with how many things are left to fix. */
function Parts({
  part,
  count,
  onChange,
}: {
  part: Part;
  count: number;
  onChange: (next: Part) => void;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Part of the design"
      style={styles.parts}
    >
      {PARTS.map(({ key, label }) => {
        const on = part === key;
        const left = key === 'check' ? count : 0;
        return (
          <View key={key} style={styles.part}>
            <Press
              accessibilityRole="radio"
              accessibilityLabel={left ? `${label}, ${left} to fix` : label}
              accessibilityState={{ checked: on }}
              onPress={() => {
                if (!on) buzz.step();
                onChange(key);
              }}
              style={[
                styles.partInside,
                { backgroundColor: on ? BRAND.white : t.tile },
              ]}
            >
              <Txt kind="small" weight={700} color={on ? BRAND.black : t.ink}>
                {label}
              </Txt>
              {left > 0 && (
                <View style={styles.count}>
                  <Txt
                    kind="label"
                    weight={700}
                    color="#3d2600"
                    maxFontSizeMultiplier={1.3}
                  >
                    {left}
                  </Txt>
                </View>
              )}
            </Press>
          </View>
        );
      })}
    </View>
  );
}

const SEE_PRO = { label: 'See Pro', href: PRO };
/** What stands in the way, above everything: only one of each, the most serious first. */
function Banners({ editor }: { editor: StudioEditorModel }) {
  const { studio, readOnly, lapse, proStyle, style, reloadFailed } = editor;
  const why = studio.stale
    ? staleBannerWords(studio.unsaved)
    : 'Your design is kept as it was last saved.';
  return (
    <>
      {readOnly ? (
        <Notice
          title={
            studio.stale
              ? 'This design changed in another tab'
              : 'That change needs Pro'
          }
          body={reloadFailed ? `${why} ${RELOAD_FAILED}` : why}
          action={{
            label: 'Show the latest',
            onPress: () => void editor.showLatest(false),
          }}
        />
      ) : lapse ? (
        <Notice
          title="Your Pro has ended"
          body={lapse.replace('Your Pro has ended. ', '')}
          action={SEE_PRO}
        />
      ) : (
        proStyle && (
          <Notice
            title={`${style.name} comes with Pro`}
            body="You can look, but it won’t be saved."
            action={SEE_PRO}
          />
        )
      )}
      {studio.notice && <Notice body={studio.notice} />}
    </>
  );
}

const styles = StyleSheet.create({
  wait: { gap: 10 },
  back: { marginTop: 14 },
  seen: { gap: 6 },
  again: { alignSelf: 'center' },
  only: { marginTop: 10, marginHorizontal: 6 },
  acts: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  act: { flex: 1 },
  wide: { flexDirection: 'row', alignItems: 'flex-start', gap: GAP },
  column: { flex: 1, minWidth: 0 },
  parts: { flexDirection: 'row', gap: 4 },
  part: { flex: 1 },
  partInside: {
    minHeight: TAP,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 4,
    borderRadius: RADIUS.full,
  },
  count: {
    minWidth: 22,
    minHeight: 22,
    paddingHorizontal: 4,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffd48a',
  },
});
