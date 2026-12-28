import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { BusinessDetail, BusinessFreeLimits } from '@tipme/contracts';
import { useBusinessProRead } from '@/components/business/use-business-pro-read';
import { businessHref } from '@/lib/business/pro-api';
import { keptLine, limitCopy } from '@/lib/business/pro-plan';
import { Quiet } from '~/withdraw/parts';
import { Bones, Card, Panel, useInk, words, type On } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { MONEY_FONT, Txt, useAround } from '~/ui/type';
import { Step } from './sheets';

/** A part of the business as its own screen: `/dashboard/business?business=…&part=team`. */
export const partHref = (businessId: string, part: string) =>
  `${businessHref(businessId)}#${part}`;
export const printHref = (businessId: string) =>
  `/dashboard/business/codes/print?${new URLSearchParams({ business: businessId })}`;

/** Free's limits, only while they decide who takes tips. */
export const limitsNow = (
  business: BusinessDetail,
): BusinessFreeLimits | null =>
  business.freeLimits?.applies ? business.freeLimits : null;
export const placesCovered = (free: BusinessFreeLimits) =>
  `Not taking tips. Free covers ${free.locationLimit === 1 ? 'one place' : `${free.locationLimit} places`}.`;

const PRICE = /(₦\d[\d,]*(?:\.\d+)?)/;
/** Words with prices or fees in them: the same for everyone, so they stay in sight while amounts are hidden. */
export function Priced({ of }: { of: string }) {
  const { weight } = useAround();
  return of.split(PRICE).map((part, i) =>
    // The odd parts are the prices.
    i % 2 === 0 ? (
      part
    ) : (
      <Text key={i} style={{ fontFamily: MONEY_FONT[weight] }}>
        {part}
      </Text>
    ),
  );
}

/** Words on the ground itself, between the cards. */
export function Caption({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Txt kind="small" weight={600} color={t.ink} style={styles.caption}>
      {children}
    </Txt>
  );
}

/** A white panel that is only a list. */
export const ListPanel = ({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) => (
  <Panel title={title} style={styles.list}>
    {children}
  </Panel>
);

/**
 * A line of a list with a button of its own. The kit's Row is read out as one thing, which would hide
 * the button from a screen reader.
 */
export function Line({
  title,
  small,
  first = false,
  on = 'sheet',
  children,
}: {
  title: string;
  small?: string;
  first?: boolean;
  on?: On;
  children?: ReactNode;
}) {
  const c = useInk(on);
  return (
    <View
      style={[
        styles.line,
        first ? null : { borderTopWidth: 1, borderTopColor: c.line },
      ]}
    >
      <View style={styles.lineWords} accessible>
        <Txt kind="strong" color={c.ink}>
          {title}
        </Txt>
        {small ? (
          <Txt kind="tiny" color={c.quiet}>
            {small}
          </Txt>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** What applies to all of the above, point by point. */
export function Points({
  points,
  color,
}: {
  points: readonly string[];
  color: string;
}) {
  return (
    <View style={styles.points}>
      {points.map((point) => (
        <View key={point} style={styles.point} accessible>
          <Txt kind="small" weight={600} color={color}>
            •
          </Txt>
          <Txt kind="small" weight={600} color={color} style={styles.fill}>
            {point}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** A name over a set of choices, as a field's. */
export function Legend({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt
      kind="small"
      weight={600}
      color={t.sheetInk}
      style={{ marginTop: 16, marginBottom: 4 }}
    >
      {children}
    </Txt>
  );
}

/** Something read inside a card that didn't come. */
export function Retry({
  words: said,
  onRetry,
}: {
  words: string;
  onRetry: () => void;
}) {
  const t = useTheme();
  return (
    <View accessibilityLiveRegion="polite">
      <Txt color={t.cardQuiet}>{said}</Txt>
      <Acts>
        <Button label="Try again" kind="white" small onPress={onRetry} />
      </Acts>
    </View>
  );
}

/** Buttons side by side, on to the next line where they don't fit. */
export const Acts = ({ children }: { children: ReactNode }) => (
  <View style={styles.row}>{children}</View>
);

export function Lead({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <Card>
      <Txt kind="lead" color={t.cardInk}>
        {title}
      </Txt>
      {body && (
        <Txt color={t.cardQuiet} style={{ marginTop: 4 }}>
          {words(body)}
        </Txt>
      )}
      {children && <Acts>{children}</Acts>}
    </Card>
  );
}

export const PanelBones = ({
  label,
  heights,
}: {
  label: string;
  heights: readonly number[];
}) => (
  <Panel>
    <Bones on="sheet" label={label} heights={heights} />
  </Panel>
);

/** The plan has no room for one more: what Business Pro allows, and a way back. */
export function PlanFull({
  kind,
  business,
  keptEmail,
  onClose,
  onInviteManager,
}: {
  kind: 'staff' | 'place';
  business: BusinessDetail;
  /** The address typed, only when this visit did keep it. */
  keptEmail?: string;
  onClose: () => void;
  /** A manager or an owner takes no staff spot. */
  onInviteManager?: () => void;
}) {
  const owner = business.you.role === 'owner';
  const pro = useBusinessProRead(business.id);
  if (!business.usage) return null;
  const copy = limitCopy({
    kind,
    owner,
    usage: business.usage,
    pro: pro ?? null,
    places: business.locations
      .filter((place) => !place.closed)
      .map((place) => place.name),
    free: business.freeLimits,
  });
  return (
    <Step title={copy.title}>
      {/* Held back until the plan is read, so the sentence never changes under a reader. */}
      {pro === undefined ? (
        <Bones on="sheet" label="Loading your plan" heights={[44]} />
      ) : (
        <Quiet>
          <Priced of={copy.body} />
        </Quiet>
      )}
      {keptEmail && owner && (
        <Quiet>
          <Priced of={keptLine(keptEmail, copy.act, pro)} />
        </Quiet>
      )}
      <View style={{ gap: 8, marginTop: 16 }}>
        {copy.act === 'plan' && (
          <Button
            full
            label="See Business Pro"
            href={partHref(business.id, 'plan')}
            onPress={onClose}
          />
        )}
        {owner && onInviteManager && (
          <Button
            full
            kind="quiet"
            label="Invite a manager or owner"
            onPress={onInviteManager}
          />
        )}
        <Button full kind="quiet" label="Not now" onPress={onClose} />
      </View>
    </Step>
  );
}

const styles = StyleSheet.create({
  caption: { marginHorizontal: 10, marginVertical: 6 },
  list: { paddingVertical: 14 },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    minHeight: 60,
    paddingVertical: 9,
  },
  lineWords: { flex: 1, minWidth: 160 },
  points: { gap: 6, marginTop: 14 },
  point: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
});
