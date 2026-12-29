import { useContext, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  SUPPORT_BODY_LIMIT,
  SUPPORT_TOPIC_WORDS,
  SUPPORT_TOPICS,
} from '@tipme/contracts';
import { useHelp } from '@/app/dashboard/help/use-help';
import { RecipientContext } from '@/components/account/recipient-context';
import { useOnline } from '@/components/use-online';
import { PILOT_NOTICE_SUPPORT_EMAIL } from '@/lib/pilot';
import { madeOn } from '@/lib/poster-campaigns';
import { requestTag } from '@/lib/poster-help';
import { Said } from '~/account/pieces';
import type { FlowPage } from '~/shell/flow';
import { SheetFlow } from '~/shell/sheet-flow';
import { ListField, ListRow, Section, type InputHandle } from '~/ui/list';
import { Sentence } from '~/ui/money';
import { RowBones } from '~/ui/parts';
import { buzz, TextButton } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { WhyHeldWords } from '~/withdraw/why-held';
import { useQuickAnswers } from './answers';

const HELD = 'Why is money sometimes held?';
type At = { kind: 'sent' } | { kind: 'answer'; q: string; a: string };

/** Help (the board, batch 22): ask TipMe, the answers that need nobody, and what was asked before. */
export function Help() {
  const t = useTheme();
  const help = useHelp();
  const online = useOnline();
  const field = useRef<InputHandle>(null);
  const [at, setAt] = useState<At | null>(null);
  const [empty, setEmpty] = useState(false);
  const answers = useQuickAnswers();
  // Only someone whose tips TipMe keeps for them first has any that wait.
  const waits = Boolean(useContext(RecipientContext)?.collect);
  // Two taps faster than the button can grey are one message.
  const sending = useRef(false);
  const send = async () => {
    if (sending.current || !online) return;
    if (help.length === 0) {
      setEmpty(true);
      field.current?.focus();
      return;
    }
    sending.current = true;
    const went = await help.send();
    sending.current = false;
    if (went) {
      buzz.done();
      setAt({ kind: 'sent' });
    } else field.current?.focus();
  };
  const problem = empty ? 'Say what happened first.' : help.error;
  const main: FlowPage = {
    key: 'help',
    title: 'Help',
    small: true,
    held: help.busy,
    asks: help.length > 0,
    acts: [
      {
        label: 'Send',
        main: true,
        disabled: !online || help.busy,
        onPress: () => void send(),
      },
    ],
    body: (
      <Screen
        testID="help"
        reads={[help.mine]}
        offline="Offline. You can send this when you’re back."
      >
        <Section
          foot={
            problem ||
            [
              'Leave out card numbers and codes.',
              help.mine.data?.proLine &&
                'You’re on Pro, so yours are answered first.',
            ]
              .filter(Boolean)
              .join(' ')
          }
          bad={problem !== ''}
        >
          <PullRow
            title="About"
            options={SUPPORT_TOPICS.map((topic) => ({
              label: SUPPORT_TOPIC_WORDS[topic],
              on: topic === help.topic,
              onPress: () => help.setTopic(topic),
            }))}
          />
          <ListField
            ref={field}
            label="What happened?"
            hideLabel
            multiline
            placeholder="What happened?"
            value={help.body}
            editable={!help.busy}
            room={SUPPORT_BODY_LIMIT - help.length}
            onChangeText={(body) => {
              help.setBody(body);
              setEmpty(false);
            }}
          />
        </Section>
        {(answers.length > 0 || waits) && (
          <Section name="Quick answers">
            {[
              ...answers.map(({ q, a }) => ({ q, a })),
              ...(waits ? [{ q: HELD, a: '' }] : []),
            ].map(({ q, a }) => (
              <ListRow
                key={q}
                title={q}
                chev
                role="button"
                onPress={() => setAt({ kind: 'answer', q, a })}
              />
            ))}
          </Section>
        )}
        <Messages mine={help.mine} />
        <View style={styles.mail}>
          <TextButton
            label={PILOT_NOTICE_SUPPORT_EMAIL}
            color={t.link}
            href={`mailto:${PILOT_NOTICE_SUPPORT_EMAIL}`}
          />
        </View>
      </Screen>
    ),
  };
  const back = () => setAt(null);
  return (
    <SheetFlow
      pages={[
        main,
        ...(at?.kind === 'sent' ? [sentPage(back)] : []),
        ...(at?.kind === 'answer' ? [answerPage(at, back)] : []),
      ]}
      onBack={back}
    />
  );
}

const sentPage = (back: () => void): FlowPage => ({
  key: 'sent',
  title: 'Help',
  small: true,
  done: back,
  body: (
    <Said icon="check" good title="Message sent">
      We’ll answer by email.
    </Said>
  ),
});
const answerPage = (
  { q, a }: { q: string; a: string },
  back: () => void,
): FlowPage => ({
  key: 'answer',
  title: q === HELD ? 'Why money is held' : q,
  small: true,
  body: <Answer q={q} a={a} onAsk={back} />,
});
function Answer({ q, a, onAsk }: { q: string; a: string; onAsk: () => void }) {
  const t = useTheme();
  return (
    <Screen testID="answer">
      {q === HELD ? (
        <WhyHeldWords />
      ) : (
        <Txt color={t.ink} style={styles.answer}>
          <Sentence text={a} />
        </Txt>
      )}
      <Section>
        <ListRow title="Ask us about it" ink="link" onPress={onAsk} />
      </Section>
    </Screen>
  );
}

/** What was asked, and where each stands. The answers themselves come by email. */
function Messages({ mine }: { mine: ReturnType<typeof useHelp>['mine'] }) {
  const requests = mine.data?.requests;
  if (requests)
    return requests.length === 0 ? null : (
      <Section name="Your messages">
        {requests.map((request) => (
          <ListRow
            key={request.id}
            title={SUPPORT_TOPIC_WORDS[request.topic]}
            small={madeOn(request.createdAt)}
            value={requestTag(request.status).word}
          />
        ))}
      </Section>
    );
  return (
    <Section
      name="Your messages"
      foot={
        mine.error
          ? 'They didn’t load. You can still send a new one.'
          : undefined
      }
    >
      {mine.error ? (
        <ListRow
          title="Try again"
          ink="link"
          onPress={() => void mine.reload()}
        />
      ) : (
        <RowBones rows={1} label="Loading your messages" />
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  mail: { alignItems: 'center' },
  answer: { marginHorizontal: 16, marginBottom: 20 },
});
