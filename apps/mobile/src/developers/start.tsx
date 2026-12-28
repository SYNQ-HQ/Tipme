import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRecipient } from '@/components/account/recipient-context';
import { docs } from '@/components/dashboard-poster/developers/parts';
import { stepsOf } from '@/lib/developers/developer-words';
import { checkoutCall, firstCall } from '@/lib/redesign-developers';
import { amountOptions } from '@/lib/tip-amounts';
import { Icon } from '~/ui/icon';
import { Card, Panel, Row } from '~/ui/parts';
import { Button } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { Go } from './developers';
import type { Dev } from './frame';
import { Acts, Copyable, Soft } from './parts';

const GUIDES: [string, string][] = [
  ['Quick start', docs.quickStart],
  ['Keys and scopes', docs.keys],
  ['Test mode', docs.testMode],
  ['Webhooks', docs.webhooks],
  ['Errors', docs.errors],
  ['API reference', docs.reference],
  ['Status', 'https://status.usetipme.xyz'],
];

/** Start: five steps that tick themselves, from what the account has really done, and the guides. */
export function Start({ dev, go }: { dev: Dev; go: Go }) {
  const { profile } = useRecipient();
  const { modes, steps } = dev.overview;
  const { done, now, count } = stepsOf(steps);
  const button = (label: string, onPress: () => void) => (
    <Acts>
      <Button small kind="purple" label={label} onPress={onPress} />
    </Acts>
  );
  const list: { title: string; words: string; act: ReactNode }[] = [
    {
      title: 'Make a test key',
      words: 'No real money moves.',
      act: button('Make a key', () => go('keys', 'test')),
    },
    {
      title: 'Make your first call',
      words: 'Put your key in, then paste this into a terminal.',
      act: <Copyable text={firstCall} share="Share" />,
    },
    {
      title: 'Make a test payment',
      words:
        'Open the link this answers with, then press “Pay (test)”. The amount is in kobo.',
      act: (
        <Copyable
          share="Share"
          text={checkoutCall(
            profile.handle,
            amountOptions(profile.tipAmounts).minMinor,
          )}
        />
      ),
    },
    {
      title: 'Get told about tips',
      words: 'Add a webhook in Test.',
      act: button('Add a webhook', () => go('hooks', 'test')),
    },
    {
      title: 'Go live',
      words: modes.live
        ? 'Make a live key. Live keys take real money.'
        : 'Live isn’t open yet. We’ll keep your place.',
      act: modes.live
        ? button('Make a live key', () => go('keys', 'live'))
        : null,
    },
  ];
  return (
    <>
      <Panel title={count === list.length ? 'You’re live' : 'Get set up'}>
        <View style={styles.list}>
          {list.map((step, i) => (
            <StepRow
              key={step.title}
              number={i + 1}
              title={step.title}
              state={done[i] ? 'done' : i === now ? 'now' : 'next'}
            >
              <Soft kind="tiny">{step.words}</Soft>
              {step.act}
            </StepRow>
          ))}
        </View>
      </Panel>
      <Card title="Guides">
        {GUIDES.map(([name, href], i) => (
          <Row key={name} title={name} href={href} first={i === 0} />
        ))}
      </Card>
    </>
  );
}

function StepRow({
  number,
  title,
  state,
  children,
}: {
  number: number;
  title: string;
  state: 'done' | 'now' | 'next';
  children: ReactNode;
}) {
  const t = useTheme();
  const next = state === 'next';
  const said = { done: 'Done', now: 'Do this now', next: 'Not yet' }[state];
  return (
    <View style={[styles.step, { borderTopColor: t.sheetLine }]}>
      <View
        style={[styles.mark, next ? styles.ahead : styles.reached]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {state === 'done' ? (
          <Icon name="check" color={BRAND.white} size={15} width={3} />
        ) : (
          <Txt
            kind="label"
            weight={700}
            color={next ? t.sheetInk : BRAND.white}
            maxFontSizeMultiplier={1.3}
          >
            {number}
          </Txt>
        )}
      </View>
      <View style={styles.grow}>
        <View accessible accessibilityLabel={`${title}. ${said}`}>
          <Txt kind="strong" color={t.sheetInk}>
            {title}
          </Txt>
          {state === 'done' && (
            <Txt kind="tiny" color={t.sheetQuiet}>
              Done
            </Txt>
          )}
        </View>
        {state === 'now' && children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 12 },
  step: {
    flexDirection: 'row',
    gap: 14,
    paddingVertical: 14,
    borderTopWidth: 1,
  },
  mark: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  reached: { backgroundColor: BRAND.purple },
  ahead: { borderWidth: 2, borderColor: '#8a8594' },
  grow: { flex: 1, minWidth: 0, justifyContent: 'center' },
});
