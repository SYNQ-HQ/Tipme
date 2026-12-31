import { memo } from 'react';
import { StyleSheet, Text } from 'react-native';
import type { MyTipRow } from '@tipme/contracts';
import { noteWhen } from '@/lib/poster-home';
import { tipTag } from '@/lib/redesign-tips';
import { ListRow } from './list';
import { Money } from './money';
import { Face, Tag } from './parts';
import { useTheme } from './theme';
import { Txt } from './type';

/**
 * One tip in a list: who, their note (or when it came), and what the person keeps of it. A tip that isn't
 * paid shows what was sent, with a word under it saying where it stands.
 */
export const TipRow = memo(function TipRow({
  tip,
  now,
  onOpen,
  look,
  open = false,
}: {
  tip: MyTipRow;
  now: number;
  first?: boolean;
  onOpen: (tipId: string) => void;
  /** Words looked for: marked where they stand. */
  look?: string;
  /** On an iPad: it is the one open beside the list. */
  open?: boolean;
}) {
  const tag = tipTag(tip.state);
  const never = tip.state === 'failed' || tip.state === 'cancelled';
  return (
    <ListRow
      before={<Face name={tip.supporterLabel} />}
      title={<Found text={tip.supporterLabel ?? 'Anonymous'} look={look} />}
      small={
        tip.note ? (
          <Found text={tip.note} look={look} />
        ) : (
          noteWhen(tip.at, new Date(now))
        )
      }
      lines={2}
      onPress={() => onOpen(tip.tipId)}
      strong={!never}
      open={open}
      value={
        <>
          <Txt style={never ? styles.never : undefined}>
            <Money
              minor={tip.state === 'paid' ? tip.netMinor : tip.grossMinor}
            />
          </Txt>
          {tag && '\n'}
          {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
        </>
      }
    />
  );
});

/** The words, with the part that was looked for marked. */
function Found({ text, look }: { text: string; look?: string }) {
  const t = useTheme();
  const at = look ? text.toLowerCase().indexOf(look.toLowerCase()) : -1;
  if (!look || at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <Text
        testID="match"
        style={{ backgroundColor: t.dark ? '#6b5a00' : '#ffd60a66' }}
      >
        {text.slice(at, at + look.length)}
      </Text>
      {text.slice(at + look.length)}
    </>
  );
}

const styles = StyleSheet.create({
  never: { textDecorationLine: 'line-through' },
});
