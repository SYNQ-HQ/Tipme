import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Bones,
  Card,
  Columns,
  Empty,
  LoadFailed,
  Notice,
  Panel,
  Row,
} from '~/ui/parts';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { CardQuiet } from '~/earnings/parts';

type Read = { error: unknown; reload: () => Promise<unknown> };

/** Before there is an answer: being read, nothing to look back on (`gone`), or it couldn't be read. */
export function NotYet({
  name,
  read,
  gone,
}: {
  name: string;
  read: Read;
  /** Set when the server says there is none: why, and where to go instead. */
  gone: { title: string; body: string; label: string; href: string } | null;
}) {
  if (!read.error)
    return (
      <Columns>
        <Card>
          <Bones
            label={`Loading ${name.toLowerCase()}`}
            heights={[34, 20, 110, 44, 44]}
          />
        </Card>
        <Panel>
          <Bones on="sheet" label="Loading" heights={[300, 52]} />
        </Panel>
      </Columns>
    );
  if (!gone) return <LoadFailed onRetry={read.reload} />;
  return (
    <Empty
      title={gone.title}
      body={gone.body}
      action={{ label: gone.label, href: gone.href }}
    />
  );
}

/** The last answer stays on screen when a newer one couldn't be read. */
export const Stale = ({ read }: { read: Read }) =>
  read.error ? (
    <Notice
      quiet
      body="We couldn’t refresh this. Showing what we last had."
      action={{ label: 'Try again', onPress: () => void read.reload() }}
    />
  ) : null;

export function Quiet({ title, body }: { title: string; body: string }) {
  const t = useTheme();
  return (
    <>
      <Txt kind="lead" color={t.cardInk}>
        {title}
      </Txt>
      <CardQuiet>{body}</CardQuiet>
    </>
  );
}

export const FactList = ({ children }: { children: ReactNode }) => (
  <View style={styles.facts}>{children}</View>
);

export const AllTips = () => (
  <Card label="All tips" style={styles.row}>
    <Row
      first
      title="See all tips"
      small="Every tip and note"
      href="/dashboard/tips"
    />
  </Card>
);

const styles = StyleSheet.create({
  facts: { marginTop: 14 },
  row: { paddingVertical: 10 },
});
