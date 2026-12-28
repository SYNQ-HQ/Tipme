import { memo } from 'react';
import { View } from 'react-native';
import type { MyTipRow } from '@tipme/contracts';
import { noteWhen } from '@/lib/poster-home';
import { tipTag } from '@/lib/redesign-tips';
import { Money } from './money';
import { Face, Row, Tag } from './parts';
import { useBigWords, useTheme } from './theme';
import { Txt } from './type';

/**
 * One tip in a list: who, their note (or when it came), and what the person keeps of it. A tip that isn't
 * paid shows what was sent, with a word beside it saying where it stands.
 */
export const TipRow = memo(function TipRow({
  tip,
  now,
  first,
  onOpen,
}: {
  tip: MyTipRow;
  now: number;
  first?: boolean;
  onOpen: (tipId: string) => void;
}) {
  const t = useTheme();
  const under = useBigWords();
  const tag = tipTag(tip.state);
  const never = tip.state === 'failed' || tip.state === 'cancelled';
  return (
    <Row
      first={first}
      before={<Face name={tip.supporterLabel} />}
      title={tip.supporterLabel ?? 'Anonymous'}
      small={tip.note ?? noteWhen(tip.at, new Date(now))}
      onPress={() => onOpen(tip.tipId)}
      end={
        <View style={{ alignItems: under ? 'flex-start' : 'flex-end', gap: 3 }}>
          <Txt
            kind="strong"
            color={never ? t.cardQuiet : t.cardInk}
            style={never ? { textDecorationLine: 'line-through' } : undefined}
          >
            <Money
              minor={tip.state === 'paid' ? tip.netMinor : tip.grossMinor}
            />
          </Txt>
          {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
        </View>
      }
    />
  );
});
