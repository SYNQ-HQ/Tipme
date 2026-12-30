import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ask } from '~/ui/ask';
import { useRevealHold } from '@/components/dashboard-poster/developers/parts';
import type { EmailCode } from '@/components/dashboard-redesign/dev-parts';
import type { DeveloperOverview } from '@tipme/contracts';
import { codePage } from '~/settings/code-pages';
import { Flow, type FlowPage } from '~/shell/flow';
import { useSheetLeave } from '~/shell/sheet-leave';
import { Group, ListSwitch, Section } from '~/ui/list';
import { LoadFailed, Notice, Problem, RowBones } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Mark } from '~/withdraw/page';
import type { Once } from './once';
import { CHECK, Code, Shut, useOverview } from './open';
import { COPY_BY_HAND, useCopy } from './use-copy';

// What the sheets of Developers are made of (the board, batch 26): one flow each, with the emailed code, and
// what is shown only once, as its next pages.

/** A sheet of one form. `code` comes after it, and `once` last: nothing leads back from that. */
export function DevFlow({
  form,
  code,
  onUncode,
  once = null,
  onCopied,
  busy = false,
  under,
}: {
  form: FlowPage;
  /** The emailed code is being asked for. */
  code?: FlowPage | false;
  onUncode?: () => void;
  /** A key or a secret, to be copied. It lives only here, in the answer that made it. */
  once?: Once | null;
  /** It has been, or won't be. True: there is another, and the sheet stays. */
  onCopied?: () => boolean | void;
  busy?: boolean;
  /** Where the sheet closes to when a link opened it. */
  under: string;
}) {
  const leave = useSheetLeave(busy || once !== null, under);
  const { reveal } = useRevealHold(once?.value ?? null);
  const done = () => {
    if (!onCopied?.()) leave();
  };
  const pages = [form];
  if (once)
    pages.push({
      key: once.title,
      title: once.what === 'key' ? 'Your key' : 'Your secret',
      small: true,
      held: true,
      done: reveal.held
        ? () =>
            Ask.alert(
              'Close without copying?',
              `You won’t see this ${once.what} again.`,
              [
                { text: 'Keep it open', style: 'cancel' },
                { text: 'Close anyway', style: 'destructive', onPress: done },
              ],
            )
        : done,
      body: <OncePage once={once} onCopied={reveal.onCopied} />,
    });
  else if (code) pages.push(code);
  return (
    <Flow
      pages={pages}
      onBack={() => onUncode?.()}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
    />
  );
}

function OncePage({ once, onCopied }: { once: Once; onCopied: () => void }) {
  const t = useTheme();
  const { said, copy, send } = useCopy(once.value, onCopied);
  return (
    <Screen testID="developers-once">
      <View style={styles.top}>
        <Mark icon="key" tone="wait" />
        <Txt kind="lead" color={t.ink} center accessibilityRole="header">
          {once.what === 'key' ? 'Copy it now' : once.title}
        </Txt>
        <Txt color={t.cardQuiet} center style={styles.words}>
          {`You won’t see it again.${once.after ? ` ${once.after}` : ''}`}
        </Txt>
      </View>
      <Group>
        <View style={styles.value}>
          <Code testID="dev-once-value">{once.value}</Code>
        </View>
      </Group>
      <Problem>{said === 'by-hand' ? COPY_BY_HAND : ''}</Problem>
      <Button
        full
        kind="purple"
        label={said === 'done' ? 'Copied' : `Copy ${once.what}`}
        onPress={() => void copy()}
      />
      <Button full kind="quiet" label="Share" onPress={send} />
      {once.guide && <TextButton {...once.guide} />}
    </Screen>
  );
}

/** The code emailed before anything live is made; checked as soon as it is typed. */
export const emailCode = (
  code: EmailCode,
  lead: string,
  busy: boolean,
  onFull: () => void,
): FlowPage =>
  codePage({
    key: 'code',
    title: 'Check your email',
    lead: code.said || lead,
    value: code.code,
    onChange: code.type,
    onFull,
    problem: code.problem,
    busy,
    onAgain: () => void code.again(),
  });

/** A sheet with nothing to fill in: it is still coming, or there is something to say instead. */
export const DevSaid = ({
  title,
  under,
  middle = true,
  children,
}: {
  title: string;
  under: string;
  middle?: boolean;
  children: ReactNode;
}) => (
  <DevFlow
    under={under}
    form={{
      key: 'form',
      title,
      small: true,
      body: <Screen middle={middle}>{children}</Screen>,
    }}
  />
);

/** Something a sheet needs first: on its way, or it didn't come. */
export function DevWaits({
  title,
  under,
  failed,
  retry,
}: {
  title: string;
  under: string;
  failed: boolean;
  retry: () => Promise<unknown>;
}) {
  return (
    <DevSaid title={title} under={under} middle={failed}>
      {failed ? (
        <LoadFailed onRetry={retry} body={CHECK} />
      ) : (
        <Section>
          <RowBones rows={3} label="Loading" />
        </Section>
      )}
    </DevSaid>
  );
}

/** What is open here is known first: a link may ask for what isn't. */
export function DevKnown({
  title,
  under,
  children,
}: {
  title: string;
  under: string;
  children: (overview: DeveloperOverview) => ReactNode;
}) {
  const { of, overview, without } = useOverview();
  if (overview) return children(overview);
  return without === 'shut' ? (
    <DevSaid title={title} under={under}>
      <Shut />
    </DevSaid>
  ) : (
    <DevWaits
      title={title}
      under={under}
      failed={without === 'failed'}
      retry={of.reload}
    />
  );
}

/** What was refused, above the form it was refused for. */
export const Refused = ({ children }: { children: string }) =>
  children ? <Notice title={children} /> : null;

/** Some of several, each with its own switch. */
export function Switches<T extends string>({
  name,
  options,
  chosen,
  problem,
  disabled,
  foot,
  onChange,
}: {
  name?: string;
  options: readonly { id: T; name: string; small?: string }[];
  chosen: readonly string[];
  problem?: string | null;
  disabled?: boolean;
  foot?: string;
  onChange: (id: T, on: boolean) => void;
}) {
  return (
    <Section name={name} foot={problem || foot} bad={Boolean(problem)}>
      {options.map((one) => (
        <ListSwitch
          key={one.id}
          label={one.name}
          small={one.small}
          value={chosen.includes(one.id)}
          disabled={disabled}
          onChange={(on) => onChange(one.id, on)}
        />
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 4, marginTop: 16, marginBottom: 14 },
  words: { maxWidth: 320 },
  value: { paddingHorizontal: 16, paddingVertical: 14 },
});
