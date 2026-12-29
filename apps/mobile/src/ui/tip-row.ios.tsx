import { memo } from 'react';
import { StyleSheet } from 'react-native';
import type { MyTipRow } from '@tipme/contracts';
import { noteWhen } from '@/lib/poster-home';
import { tipTag } from '@/lib/redesign-tips';
import { ListRow } from './list';
import { Money } from './money';
import { Face, Tag } from './parts';
import { Txt } from './type';

/**
 * One tip in a list: who, their note (or when it came), and what the person keeps of it. A tip that isn't
 * paid shows what was sent, with a word under it saying where it stands.
 */
export const TipRow = memo(function TipRow({
  tip,
  now,
  onOpen,
}: {
  tip: MyTipRow;
  now: number;
  first?: boolean;
  onOpen: (tipId: string) => void;
}) {
  const tag = tipTag(tip.state);
  const never = tip.state === 'failed' || tip.state === 'cancelled';
  return (
    <ListRow
      before={<Face name={tip.supporterLabel} />}
      title={tip.supporterLabel ?? 'Anonymous'}
      small={tip.note ?? noteWhen(tip.at, new Date(now))}
      lines={2}
      onPress={() => onOpen(tip.tipId)}
      strong={!never}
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

const styles = StyleSheet.create({
  never: { textDecorationLine: 'line-through' },
});
