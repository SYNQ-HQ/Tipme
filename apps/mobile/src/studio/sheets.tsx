import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { TEMPLATE_COPY, type StudioTemplateId } from '@tipme/contracts';
import { TEMPLATE_UI } from '@/app/dashboard/studio/template-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import type { HeartMood } from '@/components/dashboard-redesign/heart';
import type { CoverDraft } from '@/lib/cover-choice';
import { failureWords, publishLines } from '@/lib/redesign-studio';
import { Acts } from '~/settings/parts';
import { Heart } from '~/ui/heart';
import { Pair, Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { BRAND } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Hint, SHEET_GONE_MS } from './bits';
import { Finding, Fixes, issueKey, type OnInput } from './check';
import { TemplateAsk } from './look';

/** Publish, Discard and setup's template question. */
export function StudioSheets({
  editor,
  chosen,
  onInput,
}: {
  editor: StudioEditorModel;
  chosen: CoverDraft;
  onInput: OnInput;
}) {
  return (
    <>
      <Publish editor={editor} chosen={chosen} onInput={onInput} />
      <Discard editor={editor} />
      <Setup editor={editor} />
    </>
  );
}

type Step = 'ask' | 'fix' | 'busy' | 'done';

/** One sheet from the question to the answer: a phone shows one at a time. */
function Publish({
  editor,
  chosen,
  onInput,
}: {
  editor: StudioEditorModel;
  chosen: CoverDraft;
  onInput: OnInput;
}) {
  const { gate, studio, profile } = editor;
  const [done, setDone] = useState(false);
  const live = profile.pageState === 'live';
  const step: Step | null = gate
    ? gate.busy
      ? 'busy'
      : studio.check.issues.length
        ? 'fix'
        : 'ask'
    : done
      ? 'done'
      : null;
  // What it said stays on it while it slides away.
  const [last, setLast] = useState<Step>('ask');
  if (step && step !== last) setLast(step);
  const shown = step ?? last;
  const title = {
    ask: 'Publish your page?',
    fix: 'Fix this before you publish',
    busy: 'Publishing',
    done: live ? 'Your new look is live' : 'Your new look is ready',
  }[shown];
  const close = () => {
    if (gate) editor.closeGate();
    setDone(false);
  };
  return (
    <Sheet
      open={step !== null}
      busy={step === 'busy'}
      title={title}
      onClose={close}
      testID="studio-publish"
    >
      {shown === 'busy' ? (
        <Moment mood="busy" words="Putting it on your page…" />
      ) : shown === 'done' ? (
        <Done editor={editor} live={live} onClose={close} />
      ) : shown === 'fix' ? (
        <ToFix editor={editor} onInput={onInput} />
      ) : (
        <Ask
          editor={editor}
          chosen={chosen}
          onPublished={() => setDone(true)}
          onClose={close}
        />
      )}
    </Sheet>
  );
}

function Ask({
  editor,
  chosen,
  onPublished,
  onClose,
}: {
  editor: StudioEditorModel;
  chosen: CoverDraft;
  onPublished: () => void;
  onClose: () => void;
}) {
  const { gate, studio, readOnly, draft, profile } = editor;
  const failure = gate?.failure ?? null;
  const lines = publishLines(
    draft,
    chosen,
    studio.draftCover,
    Boolean(profile.coverChoice?.hasPhoto),
  );
  return (
    <>
      <Hint>Everyone who opens your page will see this design.</Hint>
      <Pair first label="Look">
        {lines.look}
      </Pair>
      <Pair label="Cover">{lines.cover}</Pair>
      <Pair label="Blocks">{lines.blocks}</Pair>
      <Problem>
        {failure && failureWords(failure, !readOnly, studio.unsaved)}
      </Problem>
      <Acts>
        {failure === 'stale' ? (
          <Button
            full
            label="Show the latest"
            onPress={() => void editor.showLatest(true)}
          />
        ) : (
          <Button
            full
            label="Publish"
            disabled={readOnly}
            onPress={() =>
              void editor.publish().then((published) => {
                if (published) onPublished();
              })
            }
          />
        )}
        <Button full kind="quiet" label="Keep editing" onPress={onClose} />
      </Acts>
    </>
  );
}

function ToFix({
  editor,
  onInput,
}: {
  editor: StudioEditorModel;
  onInput: OnInput;
}) {
  const { studio } = editor;
  const { issues } = studio.check;
  return (
    <>
      <Hint>
        {issues.length === 1 ? '1 thing' : `${issues.length} things`} to fix.
        {studio.save === 'saved' &&
          !studio.previewing &&
          ' Your changes are saved.'}
      </Hint>
      {issues.map((issue) => (
        <Finding
          key={issueKey(issue)}
          words={issue.message}
          detail={issue.detail}
        >
          <Fixes
            issue={issue}
            onNow={(fixId) => studio.fix(issue, fixId)}
            onInput={(of, fixId) => {
              editor.closeGate(false);
              // The block's own sheet comes up once this one has gone.
              setTimeout(() => onInput(of, fixId), SHEET_GONE_MS);
            }}
          />
        </Finding>
      ))}
    </>
  );
}

function Done({
  editor,
  live,
  onClose,
}: {
  editor: StudioEditorModel;
  live: boolean;
  onClose: () => void;
}) {
  const { share, shared } = useShareLink();
  return (
    <>
      <Moment
        mood="glad"
        {...(live
          ? {}
          : { words: 'People will see it when your page is live.' })}
      />
      <Acts>
        {live ? (
          <>
            <Button
              full
              label="See my page"
              href={`/@${editor.profile.handle}`}
            />
            <Button
              full
              kind="quiet"
              label={shared || 'Share my link'}
              onPress={() => void share()}
            />
          </>
        ) : (
          <Button full label="Done" onPress={onClose} />
        )}
      </Acts>
    </>
  );
}

const Moment = ({ mood, words }: { mood: HeartMood; words?: string }) => (
  <View accessibilityLiveRegion="polite" style={styles.moment}>
    <Heart mood={mood} />
    {words && (
      <Txt kind="card" color={BRAND.black} center>
        {words}
      </Txt>
    )}
  </View>
);

function Discard({ editor }: { editor: StudioEditorModel }) {
  const { discardAsk } = editor;
  const close = () => editor.setDiscardAsk(null);
  return (
    <Sheet
      open={discardAsk !== null}
      busy={discardAsk?.busy ?? false}
      title="Discard your changes?"
      onClose={close}
    >
      <Hint>
        Your page stays as it is now. Everything that was waiting to be
        published goes.
      </Hint>
      <Problem>
        {discardAsk?.failed
          ? 'Your changes weren’t discarded. Try again in a moment.'
          : null}
      </Problem>
      <Acts>
        <Button
          full
          label="Discard changes"
          busy={discardAsk?.busy ?? false}
          onPress={() =>
            void editor.discard().then((gone) => {
              if (gone) say('Your changes are gone');
            })
          }
        />
        <Button
          full
          kind="quiet"
          label="Keep editing"
          disabled={discardAsk?.busy ?? false}
          onPress={close}
        />
      </Acts>
    </Sheet>
  );
}

/** Sign-up said what describes them: asked before it changes a page that already has a design. */
function Setup({ editor }: { editor: StudioEditorModel }) {
  const { setupAsk, studio, plan, acceptSetup, closeSetup } = editor;
  const [last, setLast] = useState<StudioTemplateId | null>(null);
  if (setupAsk && setupAsk !== last) setLast(setupAsk);
  const template = setupAsk ?? last;
  if (!template) return null;
  return (
    <Sheet
      open={setupAsk !== null}
      title={TEMPLATE_UI.confirmTitle(TEMPLATE_COPY.name[template])}
      onClose={closeSetup}
    >
      <TemplateAsk free={plan !== 'pro' && !studio.stale}>
        <Button
          full
          label={plan === 'pro' ? TEMPLATE_UI.confirmYes : 'Try it'}
          onPress={acceptSetup}
        />
        <Button
          full
          kind="quiet"
          label={TEMPLATE_UI.confirmNo}
          onPress={closeSetup}
        />
      </TemplateAsk>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  moment: {
    alignItems: 'center',
    marginTop: 10,
    padding: 18,
    borderRadius: 24,
    borderCurve: 'continuous',
    backgroundColor: BRAND.moment,
  },
});
