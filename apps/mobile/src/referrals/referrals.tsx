import { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import type { MyReferrals } from '@tipme/contracts';
import { useReferrals } from '@/app/dashboard/referrals/use-referrals';
import { styleById } from '@/lib/qr-render';
import { qrSvg } from '@/lib/qr-svg';
import { stageDay } from '@/lib/referral-dates';
import {
  peopleNone,
  STAGE_PICKS,
  stageCounts,
  withStage,
  type StagePick,
  REFERRAL_COUNTS as COUNTS,
} from '@/lib/referral-stages';
import { referredName, type ReferredPerson } from '@/lib/redesign-extras';
import {
  PICTURE_FAILED,
  PICTURE_SIDE,
  sendPicture,
  type ViewHandle,
} from '~/qr/files';
import { shareLink } from '~/qr/share-link';
import { OutOfSight } from '~/qr/use-card';
import type { FlowPage } from '~/shell/flow';
import { SheetFlow } from '~/shell/sheet-flow';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Alone, Face, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { COUNT_KIND } from '~/ui/stage-look';
import { BRAND, RADIUS, useBigWords, useTheme } from '~/ui/theme';
import { copyLink, say } from '~/ui/toast';
import { Txt } from '~/ui/type';

/** Referrals (the board, batch 22): the invite link, and who came through it. Stages, never an amount. */
export function Referrals() {
  const { read, load } = useReferrals();
  const [code, setCode] = useState(false);
  const data = read.kind === 'ready' ? read.data : null;
  const main: FlowPage = {
    key: 'referrals',
    title: 'Referrals',
    small: true,
    body: (
      <Screen testID="referrals" reads={[{ reload: load }]}>
        {data ? (
          <Ready data={data} onCode={() => setCode(true)} />
        ) : read.kind === 'failed' ? (
          <LoadFailed
            onRetry={load}
            body="Check your connection and try again."
          />
        ) : read.kind === 'off' ? (
          <Alone
            icon="tips"
            title="Referral links aren’t on yet"
            body="When they are, your link and its counts show here."
          />
        ) : (
          <Section>
            <RowBones rows={2} label="Loading your referrals" />
          </Section>
        )}
      </Screen>
    ),
  };
  return (
    <SheetFlow
      pages={[
        main,
        ...(code && data?.codeActive
          ? [
              {
                key: 'code',
                title: 'Invite code',
                small: true,
                body: <Code link={data.link} code={data.code} />,
              },
            ]
          : []),
      ]}
      onBack={() => setCode(false)}
    />
  );
}

// Shown without https://; copied, shared and scanned whole.
const short = (link: string) => link.replace(/^https?:\/\//, '');

function Ready({ data, onCode }: { data: MyReferrals; onCode: () => void }) {
  const t = useTheme();
  const { link, codeActive, counts, people } = data;
  return (
    <>
      {codeActive ? (
        <>
          <Section>
            <ListRow
              title={short(link)}
              role="button"
              label={`Copy ${short(link)}`}
              end={<Icon name="copy" color={t.link} size={20} />}
              onPress={() => void copyLink(link)}
            />
            <ListRow title="QR code" role="button" chev onPress={onCode} />
          </Section>
          <Button
            full
            kind="purple"
            label="Share invite link"
            style={styles.share}
            onPress={() => void shareLink(link)}
          />
        </>
      ) : (
        // It records nothing now, so there is nothing to copy, share or scan.
        <>
          <Notice
            title="Your link is switched off"
            body="TipMe switched it off, so new sign-ups through it aren’t counted. The people already counted stay counted."
          />
          <Section>
            <ListRow title={short(link)} ink="quiet" />
          </Section>
        </>
      )}
      {counts.signedUp === 0 && !people?.length ? (
        <Alone
          icon="tips"
          title="Nobody yet"
          body="People who join with your link show here."
        />
      ) : (
        <Counts counts={counts} />
      )}
      {people && people.length > 0 && <People people={people} />}
    </>
  );
}

/** The one count whose name doesn't say it; a screen reader has what each means. */
const MEANS = 'Qualified: they reached the tipping milestone.';
const TALL = 64;
/** How many got as far as each stage, side by side; one under another in very large words. */
function Counts({ counts }: { counts: MyReferrals['counts'] }) {
  const t = useTheme();
  const n = (value: number) => value.toLocaleString('en-NG');
  if (useBigWords())
    return (
      <Section>
        {COUNTS.map(([key, name, means]) => (
          <ListRow
            key={key}
            title={name}
            small={means}
            value={n(counts[key])}
          />
        ))}
      </Section>
    );
  const most = Math.max(1, ...COUNTS.map(([key]) => counts[key]));
  return (
    <Section foot={MEANS}>
      <View style={styles.counts}>
        {COUNTS.map(([key, name, means]) => (
          <View
            key={key}
            accessible
            accessibilityLabel={`${name}: ${n(counts[key])}. ${means}`}
            style={styles.count}
          >
            <Txt
              kind={COUNT_KIND}
              weight={700}
              color={t.cardInk}
              testID="count"
            >
              {n(counts[key])}
            </Txt>
            <Txt kind="tiny" color={t.cardQuiet} numberOfLines={1}>
              {name}
            </Txt>
            <View
              style={[
                styles.bar,
                {
                  height: Math.max(4, (counts[key] / most) * TALL),
                  backgroundColor: counts[key] > 0 ? BRAND.purple : t.tile,
                },
              ]}
            />
          </View>
        ))}
      </View>
    </Section>
  );
}

const REACHED: Record<ReferredPerson['stage'], string> = {
  signed_up: 'Signed up',
  page_live: 'Page live',
  first_tip: 'Got a first tip',
  qualified: 'Qualified',
};
/** Who a brand rep brought in. Each shows once, at the furthest stage reached. */
function People({ people }: { people: ReferredPerson[] }) {
  // Not remembered: every visit starts on All (owner, 18 Dec 2026).
  const [pick, setPick] = useState<StagePick>('all');
  const counts = stageCounts(people);
  const shown = withStage(people, pick);
  return (
    <>
      <Section name="People you brought">
        <PullRow
          title="Show"
          options={STAGE_PICKS.map(({ value, chip }) => ({
            label: `${chip}, ${counts[value]}`,
            on: value === pick,
            onPress: () => setPick(value),
          }))}
        />
      </Section>
      <Section
        inset="face"
        foot={
          pick !== 'all' && shown.length === 0 ? peopleNone(pick) : undefined
        }
      >
        {shown.map((person, index) => {
          const name = referredName(person);
          return (
            <ListRow
              // The answer carries no ids; the order is the server's.
              key={index}
              before={
                person.name === null ? (
                  <Face icon="person" size={36} />
                ) : (
                  <Face name={person.name} size={36} />
                )
              }
              title={name}
              small={
                person.kind === 'person'
                  ? `Joined ${stageDay(person.signedUpAt)}`
                  : 'Business'
              }
              value={REACHED[person.stage]}
            />
          );
        })}
      </Section>
    </>
  );
}

/** Its code on a white card, and that card as a picture. */
function Code({ link, code }: { link: string; code: string }) {
  // Always the plain look on white, with its quiet zone, so it always scans.
  const xml = useMemo(() => qrSvg(link, styleById('clean')), [link]);
  const view = useRef<ViewHandle>(null);
  const [busy, setBusy] = useState(false);
  const share = async () => {
    if (busy) return;
    setBusy(true);
    const how = await sendPicture(view, {
      file: `tipme-referral-${code}.png`,
      save: false,
      link,
    });
    setBusy(false);
    if (how === 'failed') say(PICTURE_FAILED);
  };
  return (
    <Screen testID="invite-code">
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel="QR code for your invite link"
      >
        <Card xml={xml} link={link} side={240} />
      </View>
      <Button
        full
        kind="purple"
        label="Share"
        busy={busy}
        style={styles.share}
        onPress={() => void share()}
      />
      <OutOfSight>
        <View ref={view} collapsable={false} style={{ width: PICTURE_SIDE }}>
          <Card xml={xml} link={link} side={PICTURE_SIDE * 0.7} square />
        </View>
      </OutOfSight>
    </Screen>
  );
}
/** `square`: the picture that leaves the phone has no corners of its own. */
const Card = ({
  xml,
  link,
  side,
  square = false,
}: {
  xml: string;
  link: string;
  side: number;
  square?: boolean;
}) => (
  <View style={[styles.card, square ? null : styles.round]}>
    <Txt kind="lead" color={BRAND.black} center maxFontSizeMultiplier={1.3}>
      Join TipMe
    </Txt>
    <SvgXml xml={xml} width={side} height={side} />
    <Txt weight={600} color={BRAND.black} center maxFontSizeMultiplier={1.3}>
      {short(link)}
    </Txt>
  </View>
);

const styles = StyleSheet.create({
  share: { marginBottom: 16 },
  counts: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    padding: 16,
  },
  count: { flex: 1, alignItems: 'center', gap: 2 },
  bar: { alignSelf: 'stretch', marginTop: 6, borderRadius: 8 },
  card: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 26,
    paddingHorizontal: 20,
    backgroundColor: '#ffffff',
  },
  round: {
    marginBottom: 16,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
});
