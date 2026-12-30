import { useState } from 'react';
import { View } from 'react-native';
import type { BusinessWeek } from '@tipme/contracts';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { currentWeek } from '@/lib/business/insights-api';
import { sameDays, weekDays, type WeekDay } from '@/lib/business/week-days';
import { formatNaira } from '@/lib/demo-amount';
import { weekFewerLine } from '@/lib/poster-business';
import { tipCountWord } from '@/lib/poster-tips';
import { Bars } from '~/ui/bars';
import { Money, Sentence } from '~/ui/money';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { InBusiness } from './place';
import { nairaOf, placesOf, type WeekRead } from './use-week';

/** What a day with no amount says instead. */
const NOT_SAID: Record<Exclude<WeekDay['when'], 'past'>, string> = {
  today: 'Shows after midnight',
  waits: 'Too few tips to show without giving one away',
  ahead: 'Still to come',
};
const upper = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;

/** What a business's team was given in a week, and each of its days: the one pressed shows its own amount. */
export function Given({
  business,
  read,
  before,
  soFar = false,
}: {
  business: InBusiness['business'];
  read: WeekRead;
  /** The week before, to stand beside. */
  before?: BusinessWeek | null;
  /** Only the days there have been. */
  soFar?: boolean;
}) {
  const t = useTheme();
  const hidden = useAmountsHidden();
  const [picked, setPicked] = useState<string | null>(null);
  const { total, fewer } = placesOf(business, read);
  const naira = nairaOf(read.money?.total);
  const few = total === 0 && fewer > 0;
  const tips = few ? 'fewer than 3 tips' : `${total} ${tipCountWord(total)}`;
  const days = weekDays(read.money)?.filter(
    (day) => !soFar || day.when !== 'ahead',
  );
  const day = days?.find((one) => one.date === picked);
  const best = days?.reduce((top, one) => (one.scale > top.scale ? one : top));
  const beside = besideLine(read.money, before);
  return (
    <>
      <View accessible accessibilityLiveRegion="polite">
        <Txt kind="figure" color={t.cardInk}>
          {day && day.minor === null ? (
            day.label === 'Today' ? (
              day.label
            ) : (
              day.weekday
            )
          ) : (day?.minor ?? naira) ? (
            <Money minor={(day?.minor ?? naira)!} />
          ) : (
            upper(tips)
          )}
        </Txt>
        <Txt kind="small" color={t.cardQuiet}>
          {day ? (
            day.when === 'past' ? (
              `Given on ${day.name}`
            ) : (
              NOT_SAID[day.when]
            )
          ) : beside ? (
            <Sentence text={`${upper(tips)}, ${beside}`} />
          ) : (
            `Given to your team${naira ? `, ${tips}` : ''}${
              total > 0 && fewer > 0 ? `. ${weekFewerLine(fewer)}` : ''
            }`
          )}
        </Txt>
      </View>
      {days && (
        <Bars
          bars={days.map((one) => ({
            key: one.date,
            label: one.label,
            scale: one.scale,
            best: one.scale > 0 && one === best,
            words: `${one.weekday}, ${
              one.minor === null
                ? 'not counted yet'
                : hidden
                  ? 'amount hidden'
                  : formatNaira(one.minor)
            }${one.minor !== null && one.name !== one.weekday ? ` for ${one.name}` : ''}`,
          }))}
          picked={picked}
          onPick={setPicked}
          flat={hidden}
        />
      )}
    </>
  );
}

function besideLine(
  week: BusinessWeek | null,
  before?: BusinessWeek | null,
): string | null {
  const than = sameDays(week, before);
  if (!week || !than) return null;
  const by = BigInt(than.byMinor);
  const last = week.week === currentWeek() ? 'last week' : 'the week before';
  const when = than.whole ? last : `the same days ${last}`;
  return by === 0n
    ? `the same as ${when}`
    : `${formatNaira((by < 0n ? -by : by).toString())} ${by < 0n ? 'less' : 'more'} than ${when}`;
}
