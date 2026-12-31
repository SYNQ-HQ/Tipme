import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import {
  TRIAL_COMMENT_MAX,
  type MyTrialApp,
  type TrialSaved,
} from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { apiFetch } from '@/lib/session-client';
import {
  answerToSend,
  EASE_CHOICES,
  EMPTY_DRAFT,
  HARD_CHOICES,
  pressHard,
  TRIAL_CARD_WORDS,
  type TrialDraft,
} from '@/lib/trial-feedback';
import { AskCard } from '~/home/ask-card';
import { Heart } from '~/ui/heart';
import { Icon } from '~/ui/icon';
import { ListField, ListRow, Section } from '~/ui/list';
import { Chips, Problem } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const TITLE = TRIAL_CARD_WORDS.three.card;
const EASE = EASE_CHOICES.map(([id, label]) => ({ id, label }));
const FAILED = 'That didn’t send. Your answers are still here.';
/** How long a sheet takes to go, and a little more. */
const AWAY_MS = 800;
const say = (path: 'shown' | 'not-now') =>
  apiFetch<TrialSaved>(`/v1/me/dashboard-trial/${path}`, {
    method: 'POST',
    body: { card: 'three' },
  });

/** Whether this person is asked about the app: only people in the trial are, on the day the server says. */
export function useEasyToUse() {
  const { data } = usePanel<MyTrialApp>('/v1/me/dashboard-trial/app', {
    resync: false,
  });
  const [away, setAway] = useState(false);
  return { ask: data?.ask === true && !away, putAway: () => setAway(true) };
}

/**
 * "Is TipMe easy to use?" on Home (the board, batch 46): the website's three questions, answered about the app.
 * It never opens by itself, and waits while something about money is on Home (`waits`).
 */
export function EasyToUse({
  waits,
  putAway,
}: {
  waits: boolean;
  putAway: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<TrialDraft>(EMPTY_DRAFT);
  const [step, setStep] = useState<'asking' | 'failed' | 'sent'>('asking');
  const [busy, setBusy] = useState(false);
  // On their Home now, so staff can tell "asked" from "never asked". Lost, the next visit says it.
  const told = useRef(false);
  useEffect(() => {
    if (waits || told.current) return;
    told.current = true;
    void say('shown');
  }, [waits]);
  const answer = answerToSend('three', 'app', draft);
  const send = async () => {
    if (busy || !answer) return;
    setBusy(true);
    const { ok } = await apiFetch<TrialSaved>(
      '/v1/me/dashboard-trial/answers',
      { method: 'POST', body: answer },
    );
    setBusy(false);
    setStep(ok ? 'sent' : 'failed');
    if (ok) {
      buzz.done();
      AccessibilityInfo.announceForAccessibility('Thank you');
    } else buzz.refused();
  };
  const close = () => setOpen(false);
  // Thanked and closed: gone once the sheet has slid away.
  const over = step === 'sent' && !open;
  const gone = useEffectEvent(putAway);
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(() => gone(), AWAY_MS);
    return () => clearTimeout(timer);
  }, [over]);
  // Something about money came up: the card waits for it, but never closes on someone answering.
  if (waits && !open) return null;
  return (
    <>
      {step !== 'sent' && (
        <AskCard
          testID="easy-to-use"
          icon="tips"
          title={TITLE}
          body="3 short questions. They help us make it easier."
          yes={{ label: 'Answer', onPress: () => setOpen(true) }}
          onNotNow={() => {
            void say('not-now');
            putAway();
          }}
        />
      )}
      <Sheet
        open={open}
        title={step === 'sent' ? '' : TITLE}
        busy={busy}
        onClose={close}
        testID="easy-to-use-sheet"
        done={
          step === 'sent'
            ? { label: 'Done', onPress: close }
            : {
                label: 'Send',
                disabled: !answer,
                onPress: () => void send(),
              }
        }
      >
        {step === 'sent' ? (
          <Thanks />
        ) : (
          <Questions
            draft={draft}
            failed={step === 'failed'}
            onDraft={(change) => setDraft((was) => ({ ...was, ...change }))}
          />
        )}
      </Sheet>
    </>
  );
}

function Questions({
  draft,
  failed,
  onDraft,
}: {
  draft: TrialDraft;
  failed: boolean;
  onDraft: (change: Partial<TrialDraft>) => void;
}) {
  const t = useTheme();
  return (
    <>
      {failed && <Problem>{FAILED}</Problem>}
      <Section name="How easy is it?" bare>
        <Chips
          fill
          label="How easy is it?"
          options={EASE}
          value={draft.ease}
          onChange={(ease) => onDraft({ ease })}
        />
      </Section>
      <Section name="What was hard?">
        {HARD_CHOICES.map(([id, label]) => {
          const on = draft.hard.includes(id);
          return (
            <ListRow
              key={id}
              title={label}
              role="checkbox"
              selected={on}
              end={on ? <Icon name="check" color={t.link} size={16} /> : null}
              onPress={() => {
                buzz.step();
                onDraft({ hard: pressHard(draft.hard, id) });
              }}
            />
          );
        })}
      </Section>
      <Section
        name="What should we change?"
        foot="Only the TipMe team sees this. Leave out bank details and your PIN."
      >
        <ListField
          label="Your words"
          hideLabel
          multiline
          placeholder="Your words"
          maxLength={TRIAL_COMMENT_MAX}
          room={TRIAL_COMMENT_MAX - draft.comment.length}
          value={draft.comment}
          onChangeText={(comment) => onDraft({ comment })}
        />
      </Section>
    </>
  );
}

function Thanks() {
  const t = useTheme();
  return (
    <View style={styles.thanks}>
      <Heart mood="glad" size={150} />
      <Txt kind="title" color={t.sheetInk} center accessibilityRole="header">
        Thank you
      </Txt>
      <Txt color={t.sheetQuiet} center style={styles.words}>
        We’ll use your answers to make TipMe easier.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  thanks: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  words: { maxWidth: 300 },
});
