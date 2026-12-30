import { useNavigation, useRouter, type Href } from 'expo-router';
import { useContext, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TEMPLATE_COPY, type MyStudio } from '@tipme/contracts';
import {
  RELOAD_FAILED,
  staleBannerWords,
} from '@/app/dashboard/studio/studio-editor-model';
import { undoButtonName } from '@/app/dashboard/studio/undo-stack';
import {
  useStudioRead,
  type StudioEditorModel,
} from '@/app/dashboard/studio/use-studio-editor';
import { RecipientContext } from '@/components/account/recipient-context';
import { PRO } from '@/lib/dashboard-nav';
import { failureWords, type Part } from '@/lib/redesign-studio';
import { followHref } from '~/native/links';
import { pictureSide } from '~/pad/inspector';
import { Phone } from '~/pad/phone';
import { usePad } from '~/pad/room';
import { Flow, type FlowPage } from '~/shell/flow';
import type { BarAct } from '~/ui/bar';
import { Alone, Bone, Chips, LoadFailed, Notice } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Offline, Screen } from '~/ui/screen';
import { OnSheet, useTheme } from '~/ui/theme';
import { GridSide } from '~/ui/tiles';
import { say, Toasts } from '~/ui/toast';
import { useBlockPage } from './block-page';
import { BlocksPart } from './blocks-part';
import { CoverPart } from './cover-part';
import { FixPage } from './fix-page';
import { useLeaving } from './leaving';
import { LivePreview } from './live-preview';
import { StylePart } from './style-part';
import { askTemplate, TemplatesPage } from './templates-page';
import { useSavedWhenAway } from './use-away';
import { useOpenedStudio, type Opened } from './use-opened';

/**
 * Design on the iPhone (the board, batch 24): one sheet, the page itself above and what changes it below. The
 * draft, the check, Publish and undo are the website's own editor; only the drawing is here.
 */
export function Studio({ template }: { template: string | null }) {
  const hasPage = useContext(RecipientContext) !== null;
  // Coming back to it opens it afresh, as the website does: Pro may have been bought in between.
  const [visit, setVisit] = useState(0);
  return (
    <OnSheet value>
      {hasPage ? (
        <Reading
          key={visit}
          template={template}
          again={() => setVisit((n) => n + 1)}
        />
      ) : (
        <NotOpen />
      )}
    </OnSheet>
  );
}

const NotOpen = () => (
  <Before>
    <Alone
      title="This isn’t open yet"
      body="Your page stays as it is for now."
    />
  </Before>
);

/** The sheet before there is a design in it. */
function Before({ children }: { children: React.ReactNode }) {
  const close = useClose();
  return (
    <Flow
      onBack={() => undefined}
      leave={{ label: 'Close', icon: 'xmark', onPress: close }}
      pages={[
        {
          key: 'main',
          title: 'Design',
          small: true,
          body: <Screen middle>{children}</Screen>,
        },
      ]}
    />
  );
}

function useClose() {
  const router = useRouter();
  const navigation = useNavigation();
  return () => {
    // Pressed twice, it must not leave Page too.
    if (!navigation.isFocused()) return;
    if (router.canGoBack()) router.back();
    else router.replace('/dashboard/page' as Href);
  };
}

function Reading(opened: Opened) {
  const { answer, read } = useStudioRead();
  if (answer.state === 'ready')
    return <Editor initial={answer.studio} {...opened} />;
  if (answer.state === 'off') return <NotOpen />;
  return (
    <Before>
      {answer.state === 'loading' ? (
        <View
          accessible
          accessibilityLabel="Loading your design"
          accessibilityState={{ busy: true }}
          style={styles.wait}
        >
          <Bone height={270} />
          <Bone height={34} round />
          <Bone height={100} />
          <Bone height={100} />
        </View>
      ) : (
        <LoadFailed
          onRetry={read}
          body="Check your connection and try again."
        />
      )}
    </Before>
  );
}

const PARTS = [
  { id: 'look', label: 'Style' },
  { id: 'cover', label: 'Cover' },
  { id: 'blocks', label: 'Blocks' },
] as const;

function Editor({ initial, ...opened }: Opened & { initial: MyStudio }) {
  const router = useRouter();
  const navigation = useNavigation();
  const { editor, pick, part, show, discardOff, publishOff } = useOpenedStudio(
    initial,
    opened,
  );
  const { studio, readOnly, canUndo, proStyle, profile, gate } = editor;
  const pad = usePad();
  const [choosing, setChoosing] = useState(false);
  const [fixing, setFixing] = useState(false);
  const block = useBlockPage(editor);
  const { close: closeBlock } = block;
  // Changed elsewhere: an old copy must not be kept over the latest.
  if (readOnly && (choosing || fixing)) {
    setChoosing(false);
    setFixing(false);
  }
  if (readOnly && block.page) closeBlock();
  // The last thing is fixed: back to where Publish is.
  if (fixing && editor.count === 0) setFixing(false);

  const busy = gate?.busy ?? false;
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !busy });
  }, [navigation, busy]);
  useSavedWhenAway(studio);
  useLeaving({
    editor,
    busy,
    waiting: studio.save !== 'saved' || studio.coverBusy || pick.resting,
    discardOff,
    changed: block.changed,
    drop: closeBlock,
  });
  useSetupQuestion(editor);

  // Asked from a question answered later: what is there by then, not when it was put.
  const now = useRef(editor);
  useEffect(() => {
    now.current = editor;
  });
  const send = async () => {
    const live = profile.pageState === 'live';
    if (await now.current.publish()) {
      buzz.done();
      say(
        live
          ? 'Your new look is live'
          : 'Published. People will see it when your page is live.',
      );
    }
  };
  /** What is to be put right, never under a block that was only being looked at. */
  const fix = () => {
    if (!block.changed) closeBlock();
    setFixing(true);
  };
  useRefusal(editor, fix);
  const publish = () => {
    if (editor.count > 0) {
      fix();
      return;
    }
    Alert.alert(
      'Publish your page?',
      'Everyone who opens it will see this design.',
      [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Publish', isPreferred: true, onPress: () => void send() },
      ],
    );
  };

  // On an iPad these stay in sight over a block's own page: Undo would change the page under it, and Publish
  // would leave out what was just typed.
  const acts: BarAct[] = [
    ...(canUndo && !busy && !block.page
      ? [
          {
            label: undoButtonName(studio.undoLabel),
            icon: 'undo' as const,
            onPress: () => {
              buzz.step();
              studio.undo();
            },
          },
        ]
      : []),
    proStyle
      ? {
          label: 'Get Pro',
          words: true,
          main: true,
          onPress: () => followHref(router, PRO),
        }
      : {
          label: 'Publish',
          words: true,
          main: true,
          disabled: publishOff || busy || block.changed,
          onPress: publish,
        },
  ];
  const chosen = (
    <Choices editor={editor} part={part} show={show}>
      {part === 'cover' ? (
        <CoverPart editor={editor} pick={pick} />
      ) : part === 'blocks' ? (
        <BlocksPart editor={editor} open={block.open} />
      ) : (
        <StylePart editor={editor} onTemplates={() => setChoosing(true)} />
      )}
    </Choices>
  );
  /** A step further in than the choices. */
  const further: FlowPage[] = [
    ...(choosing
      ? [
          {
            key: 'templates',
            title: 'Templates',
            small: true,
            body: (
              <TemplatesPage
                editor={editor}
                onUsed={() => setChoosing(false)}
              />
            ),
          },
        ]
      : []),
    ...(fixing
      ? [
          {
            key: 'fix',
            title: 'Before you publish',
            small: true,
            body: (
              <FixPage
                editor={editor}
                onStyles={() => {
                  setFixing(false);
                  show('look');
                }}
                onBlock={(start, field) => {
                  show('blocks');
                  block.open(start, { field });
                }}
              />
            ),
          },
        ]
      : []),
    ...(block.page ? [block.page] : []),
  ];
  const back = () => {
    if (block.page) block.back();
    else if (fixing) setFixing(false);
    else setChoosing(false);
  };
  const main: FlowPage = {
    key: 'main',
    title: 'Design',
    small: true,
    solid: !pad,
    held: busy,
    acts,
    body: pad ? (
      <Beside editor={editor}>
        <Flow
          pages={[{ key: 'choices', own: true, body: chosen }, ...further]}
          onBack={back}
        />
      </Beside>
    ) : (
      <Main editor={editor}>{chosen}</Main>
    ),
  };
  return (
    <Flow
      pages={pad ? [main] : [main, ...further]}
      onBack={back}
      leave={{ label: 'Close', icon: 'xmark', onPress: useClose() }}
    />
  );
}

/** The page above, always in sight, and what changes it below. */
function Main({
  editor,
  children,
}: {
  editor: StudioEditorModel;
  children: React.ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={[styles.fill, { backgroundColor: t.ground }]}>
      <LivePreview editor={editor} />
      <View style={[styles.panel, { backgroundColor: t.ground }]}>
        {children}
      </View>
      <Toasts />
    </View>
  );
}

/** On an iPad: the whole page on a phone at the left, and at the right what changes it (the board, batch 28). */
function Beside({
  editor,
  children,
}: {
  editor: StudioEditorModel;
  children: React.ReactNode;
}) {
  const t = useTheme();
  const top = useSafeAreaInsets().top + BAR;
  return (
    <View style={styles.sides}>
      <Phone
        editor={editor}
        label="Preview of your page"
        testID="studio-preview"
        top={top}
      />
      <View
        testID="design-pane"
        style={[
          styles.pane,
          {
            paddingTop: top,
            backgroundColor: t.ground,
            borderLeftColor: t.cardLine,
          },
        ]}
      >
        <GridSide value={pictureSide(PANE)}>{children}</GridSide>
      </View>
      <Toasts />
    </View>
  );
}

/** One part of what changes the page. */
function Choices({
  editor,
  part,
  show,
  children,
}: {
  editor: StudioEditorModel;
  part: Part;
  show: (next: Part) => void;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.fill}>
      <View style={styles.parts}>
        <Chips
          fill
          label="What to change"
          options={PARTS}
          value={part === 'check' ? 'look' : part}
          onChange={show}
        />
      </View>
      <ScrollView
        key={part}
        testID="studio-part"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.part,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        <Offline words="Offline. Changes can’t be saved now." />
        <Standing editor={editor} />
        {!editor.readOnly && children}
      </ScrollView>
    </View>
  );
}

/** What stands in the way, above everything: only the most serious. */
function Standing({ editor }: { editor: StudioEditorModel }) {
  const { studio, readOnly, lapse, reloadFailed } = editor;
  const why = studio.stale
    ? staleBannerWords(studio.unsaved)
    : 'Your design is kept as it was last saved.';
  const notice = readOnly ? (
    <Notice
      title={
        studio.stale
          ? 'This design changed somewhere else'
          : 'That change needs Pro'
      }
      body={reloadFailed ? `${why} ${RELOAD_FAILED}` : why}
      action={{
        label: 'Show the latest',
        onPress: () => void editor.showLatest(false),
      }}
    />
  ) : studio.save === 'failed' && !studio.previewing ? (
    <Notice
      title="That isn’t saved"
      body="Check your connection."
      action={{ label: 'Try again', onPress: studio.retry }}
    />
  ) : lapse ? (
    <Notice
      title="Your Pro has ended"
      body={lapse.replace('Your Pro has ended. ', '')}
    />
  ) : studio.notice ? (
    <Notice body={studio.notice} />
  ) : null;
  return notice && <View style={styles.notice}>{notice}</View>;
}

/** A publish that didn't happen: why, or what the server found to fix. */
function useRefusal(editor: StudioEditorModel, onIssues: () => void) {
  const { gate, readOnly, studio } = editor;
  const said = useRef<object | null>(null);
  useEffect(() => {
    if (!gate || gate.busy || said.current === gate) return;
    said.current = gate;
    editor.closeGate(false);
    if (gate.failure) {
      buzz.refused();
      Alert.alert(
        'That wasn’t published',
        failureWords(gate.failure, !readOnly, studio.unsaved),
      );
    } else onIssues();
  });
}

/** Sign-up said what describes them: asked before it changes a page that already has a design. */
function useSetupQuestion(editor: StudioEditorModel) {
  const { setupAsk, plan } = editor;
  const now = useRef(editor);
  useEffect(() => {
    now.current = editor;
  });
  useEffect(() => {
    if (!setupAsk) return;
    askTemplate({
      name: TEMPLATE_COPY.name[setupAsk],
      free: plan !== 'pro',
      no: 'Not now',
      onNo: () => now.current.closeSetup(),
      onYes: () => now.current.acceptSetup(),
    });
  }, [setupAsk, plan]);
}

/** The phone's bar over the page, and how wide what stands beside it is. */
const BAR = 54;
const PANE = 390;
const styles = StyleSheet.create({
  fill: { flex: 1 },
  sides: { flex: 1, flexDirection: 'row' },
  pane: { width: PANE, borderLeftWidth: StyleSheet.hairlineWidth },
  wait: { gap: 14, alignSelf: 'stretch' },
  // It rises over the foot of the page above it.
  panel: {
    flex: 1,
    marginTop: -26,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderCurve: 'continuous',
    boxShadow: '0 -1px 12px #0000001f',
  },
  parts: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  part: { paddingHorizontal: 16, paddingTop: 6 },
  notice: { marginTop: 8, marginBottom: 6 },
});
