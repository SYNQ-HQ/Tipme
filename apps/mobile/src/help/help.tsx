import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import {
  SUPPORT_BODY_LIMIT,
  SUPPORT_TOPIC_WORDS,
  SUPPORT_TOPICS,
} from '@tipme/contracts';
import { useHelp } from '@/app/dashboard/help/use-help';
import { useRecipient } from '@/components/account/recipient-context';
import { useOnline } from '@/components/use-online';
import { PILOT_NOTICE_SUPPORT_EMAIL } from '@/lib/pilot';
import { madeOn } from '@/lib/poster-campaigns';
import { quickAnswers, requestTag, smallestTipMinor } from '@/lib/poster-help';
import { lengthWords } from '@/lib/redesign-extras';
import { usePlanFees } from '@/lib/use-plan-fees';
import { Field, type InputHandle } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Sentence } from '~/ui/money';
import {
  Bones,
  Card,
  Chips,
  Columns,
  Panel,
  Row,
  Stack,
  Tag,
} from '~/ui/parts';
import { Button, Press, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { PlainTag } from './plain-tag';

/** Get help: ask TipMe, what was asked before, and quick answers. */
export function Help() {
  const t = useTheme();
  const help = useHelp();
  const online = useOnline();
  const field = useRef<InputHandle>(null);
  const [sent, setSent] = useState(false);
  const counter = lengthWords(help.length, SUPPORT_BODY_LIMIT);
  // Two taps faster than the button can grey are one request.
  const sending = useRef(false);
  const send = async () => {
    if (sending.current || !online) return;
    sending.current = true;
    setSent(false);
    const went = await help.send();
    sending.current = false;
    if (went) setSent(true);
    else field.current?.focus();
  };
  return (
    <Screen title="Help" reads={[help.mine]}>
      <Stack>
        {sent && (
          <View accessible accessibilityLiveRegion="polite" style={styles.sent}>
            <Icon name="check" color={BRAND.black} size={26} />
            <View style={styles.grow}>
              <Txt weight={700} color={BRAND.black}>
                Sent
              </Txt>
              <Txt color={BRAND.black}>We’ll reply by email.</Txt>
            </View>
          </View>
        )}
        <Columns>
          <Panel title="What do you need help with?">
            <View style={styles.topics}>
              <Chips
                on="sheet"
                bleed={24}
                label="What do you need help with?"
                options={SUPPORT_TOPICS.map((topic) => ({
                  id: topic,
                  label: SUPPORT_TOPIC_WORDS[topic],
                }))}
                value={help.topic}
                onChange={help.setTopic}
              />
            </View>
            <Field
              ref={field}
              multiline
              label="Tell us what happened"
              value={help.body}
              problem={help.error}
              editable={!help.busy}
              onChangeText={(body) => {
                help.setBody(body);
                setSent(false);
              }}
            />
            <Txt kind="small" color={t.sheetQuiet} style={styles.fine}>
              {counter.words && (
                <Txt
                  kind="small"
                  weight={counter.over ? 700 : 500}
                  color={counter.over ? t.sheetInk : t.sheetQuiet}
                >
                  {`${counter.words} `}
                </Txt>
              )}
              Leave out card numbers and codes.
            </Txt>
            <View style={styles.send}>
              <Button
                full
                kind="purple"
                label={
                  help.busy
                    ? 'Sending…'
                    : online
                      ? 'Send'
                      : 'Send when you’re back online'
                }
                busy={help.busy}
                disabled={!online}
                onPress={() => void send()}
              />
            </View>
            {help.mine.data?.proLine && (
              <Txt kind="small" color={t.sheetQuiet} style={styles.fine}>
                You’re on Pro, so yours are answered first.
              </Txt>
            )}
          </Panel>
          <Stack>
            <Requests mine={help.mine} />
            <QuickAnswers />
          </Stack>
        </Columns>
        <View style={styles.mail}>
          <Txt kind="small" color={t.ink}>
            You can also email
          </Txt>
          <TextButton
            label={PILOT_NOTICE_SUPPORT_EMAIL}
            href={`mailto:${PILOT_NOTICE_SUPPORT_EMAIL}`}
          />
        </View>
      </Stack>
    </Screen>
  );
}

function Requests({ mine }: { mine: ReturnType<typeof useHelp>['mine'] }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const requests = mine.data?.requests;
  return (
    <Card title="Your requests">
      {requests ? (
        requests.length === 0 ? (
          <Txt color={t.cardQuiet}>None yet.</Txt>
        ) : (
          requests.map((request, i) => {
            const { tone, word } = requestTag(request.status);
            return (
              <Row
                key={request.id}
                first={i === 0}
                title={SUPPORT_TOPIC_WORDS[request.topic]}
                small={`Sent ${madeOn(request.createdAt)}`}
                end={
                  tone === 'warn' ? (
                    <Tag tone="wait">{word}</Tag>
                  ) : (
                    <PlainTag>{word}</PlainTag>
                  )
                }
              />
            );
          })
        )
      ) : mine.error ? (
        <View accessibilityLiveRegion="polite" style={styles.failed}>
          <Txt color={t.cardQuiet}>
            They didn’t load. You can still send a new one.
          </Txt>
          <Button
            small
            kind="white"
            label="Try again"
            busy={busy}
            onPress={() => {
              setBusy(true);
              void mine.reload().finally(() => setBusy(false));
            }}
          />
        </View>
      ) : (
        <Bones label="Loading your requests" heights={[44, 44]} />
      )}
    </Card>
  );
}

/** Only what live data backs (poster-help.ts); nothing is drawn while neither answer is known. */
function QuickAnswers() {
  const { profile } = useRecipient();
  const fees = usePlanFees();
  const read = fees.state === 'read' ? fees.fees : null;
  const answers = quickAnswers({
    keepFree: read && 100 - read.freePercent,
    keepPro: read && 100 - read.proPercent,
    minTipMinor: smallestTipMinor(
      profile.tipAmounts,
      CURRENT_FEE_POLICY.minTipMinor,
    ),
  });
  if (answers.length === 0) return null;
  return (
    <Card title="Quick answers">
      {answers.map(({ q, a }, i) => (
        <Answer key={q} question={q} answer={a} first={i === 0} />
      ))}
    </Card>
  );
}
function Answer({
  question,
  answer,
  first,
}: {
  question: string;
  answer: string;
  first: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View
      style={
        first ? undefined : { borderTopWidth: 1, borderTopColor: t.cardLine }
      }
    >
      <Press
        give={0.99}
        accessibilityLabel={question}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.question}
      >
        <Txt weight={700} color={t.cardInk} style={styles.grow}>
          {question}
        </Txt>
        <View style={open ? styles.turned : undefined}>
          <Icon name="chev" color={t.cardInk} size={17} />
        </View>
      </Press>
      {open && (
        <Txt color={t.cardQuiet} style={styles.answer}>
          <Sentence text={answer} />
        </Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  sent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: RADIUS.card,
    backgroundColor: BRAND.moment,
  },
  topics: { marginTop: 10 },
  fine: { marginTop: 8 },
  send: { marginTop: 14 },
  mail: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 6,
    marginTop: 6,
    marginHorizontal: 4,
  },
  failed: { gap: 12 },
  question: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TAP + 8,
  },
  turned: { transform: [{ rotate: '90deg' }] },
  answer: { paddingBottom: 14 },
});
