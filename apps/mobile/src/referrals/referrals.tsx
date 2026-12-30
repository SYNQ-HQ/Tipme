import { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import type { MyReferrals } from '@tipme/contracts';
import { useReferrals } from '@/app/dashboard/referrals/use-referrals';
import { styleById } from '@/lib/qr-render';
import { qrSvg } from '@/lib/qr-svg';
import {
  peopleNone,
  peopleSay,
  STAGE_PICKS,
  stageCounts,
  withStage,
  type StagePick,
} from '@/lib/referral-stages';
import {
  referredLines,
  referredName,
  type ReferredPerson,
} from '@/lib/redesign-extras';
import {
  PICTURE_FAILED,
  PICTURE_SIDE,
  sendPicture,
  type ViewHandle,
} from '~/qr/files';
import { shareLink } from '~/qr/share-link';
import { OutOfSight } from '~/qr/use-card';
import {
  Bones,
  Card,
  Chips,
  Empty,
  LoadFailed,
  Notice,
  Panel,
  Row,
  Stack,
} from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useBigWords, useTheme } from '~/ui/theme';
import { copyLink, say } from '~/ui/toast';
import { Txt } from '~/ui/type';

/** The four counts, each with what it means. */
const COUNTS = [
  ['signedUp', 'Signed up', 'Made a TipMe account'],
  ['pageLive', 'Page live', 'Their page or business went live'],
  ['firstTip', 'First tip', 'Got their first tip'],
  ['qualified', 'Qualified', 'Reached the tipping milestone'],
] as const;

/** Referrals: the invite link, and who came through it. Counts and stages, never an amount. */
export function Referrals() {
  const { read, load } = useReferrals();
  return (
    <Screen title="Referrals" reads={[{ reload: load }]}>
      {read.kind === 'loading' ? (
        <Panel>
          <Bones
            on="sheet"
            label="Loading your referrals"
            heights={[26, 56, 48]}
          />
        </Panel>
      ) : read.kind === 'failed' ? (
        <LoadFailed onRetry={load} />
      ) : read.kind === 'off' ? (
        <Empty
          title="Referral links aren’t on yet"
          body="When they are, your link and its counts show here."
        />
      ) : (
        <Ready data={read.data} />
      )}
    </Screen>
  );
}

function Ready({ data }: { data: MyReferrals }) {
  const t = useTheme();
  const under = useBigWords();
  // Shown without https://, as the board has it; copied, shared and scanned whole.
  const short = data.link.replace(/^https?:\/\//, '');
  return (
    <Stack>
      {!data.codeActive && (
        <Notice
          title="Your link is switched off"
          body="TipMe switched it off, so new sign-ups through it aren’t counted. The people already counted stay counted."
        />
      )}
      <Panel title="Your invite link">
        <Txt color={t.sheetQuiet} style={styles.words}>
          Everyone who makes a TipMe account through it is counted here.
        </Txt>
        {data.codeActive ? (
          <>
            <View style={[styles.link, { backgroundColor: t.sheetTile }]}>
              <Txt weight={600} color={t.sheetInk} style={styles.grow}>
                {short}
              </Txt>
              <Button
                small
                label="Copy"
                hint="Copies your invite link"
                onPress={() => void copyLink(data.link)}
              />
            </View>
            <Button
              full
              kind="purple"
              icon="share"
              label="Share"
              onPress={() => void shareLink(data.link)}
            />
            <Code link={data.link} code={data.code} />
          </>
        ) : (
          // It records nothing now, so there is nothing to copy, share or scan.
          <Txt weight={700} color={t.sheetInk} style={styles.off}>
            {short}
          </Txt>
        )}
      </Panel>
      <View style={styles.tiles}>
        {COUNTS.map(([key, name, means]) => (
          <View
            key={key}
            accessible
            style={[
              styles.tile,
              under ? styles.whole : null,
              { backgroundColor: t.card },
            ]}
          >
            <Txt kind="small" color={t.cardQuiet}>
              {name}
            </Txt>
            <Txt kind="figure" color={t.cardInk}>
              {data.counts[key].toLocaleString('en-NG')}
            </Txt>
            <Txt kind="tiny" color={t.cardQuiet}>
              {means}
            </Txt>
          </View>
        ))}
      </View>
      {data.people && <People people={data.people} />}
    </Stack>
  );
}

function Code({ link, code }: { link: string; code: string }) {
  // The "Clean" look: black on white, with its quiet zone, so it always scans.
  const xml = useMemo(() => qrSvg(link, styleById('clean')), [link]);
  const view = useRef<ViewHandle>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const how = await sendPicture(view, {
      file: `tipme-referral-${code}.png`,
      save: true,
    });
    setBusy(false);
    if (how === 'saved') say('QR code saved');
    if (how === 'failed') say(PICTURE_FAILED);
  };
  return (
    <View style={styles.code}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel="QR code for your invite link"
        style={styles.square}
      >
        <SvgXml xml={xml} width={170} height={170} />
      </View>
      <Button
        small
        kind="quiet"
        style={styles.middle}
        label="Download QR code"
        disabled={busy}
        onPress={() => void save()}
      />
      <OutOfSight>
        <View ref={view} collapsable={false} style={styles.white}>
          <SvgXml xml={xml} width={PICTURE_SIDE} height={PICTURE_SIDE} />
        </View>
      </OutOfSight>
    </View>
  );
}

/** Who a brand rep brought in. Each shows once, at the furthest stage reached. */
function People({ people }: { people: ReferredPerson[] }) {
  const t = useTheme();
  // Not remembered: every visit starts on All (owner, 18 Dec 2026).
  const [pick, setPick] = useState<StagePick>('all');
  const counts = stageCounts(people);
  const shown = withStage(people, pick);
  if (people.length === 0)
    return (
      <Card title="People you brought in">
        <Txt color={t.cardQuiet}>
          People who sign up through your link show here.
        </Txt>
      </Card>
    );
  return (
    <Card title="People you brought in">
      <Chips
        label="Show people by stage"
        options={STAGE_PICKS.map(({ value, chip }) => ({
          id: value,
          label: `${chip} ${counts[value]}`,
        }))}
        value={pick}
        onChange={setPick}
      />
      <Txt
        kind="small"
        color={t.cardQuiet}
        accessibilityLiveRegion="polite"
        style={styles.words}
      >
        {pick !== 'all' && shown.length === 0
          ? peopleNone(pick)
          : peopleSay(pick, shown.length)}
      </Txt>
      {shown.length === 0 ? (
        <Button
          small
          kind="white"
          style={styles.everyone}
          label="Show everyone"
          onPress={() => setPick('all')}
        />
      ) : (
        shown.map((person, index) => {
          const { now, before } = referredLines(person);
          return (
            <Row
              // The answer carries no ids; the order is the server's.
              key={index}
              first={index === 0}
              title={referredName(person)}
              small={before ? `${now}\n${before}` : now}
              lines={6}
            />
          );
        })
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  words: { marginTop: 4 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 12,
    paddingVertical: 6,
    paddingLeft: 16,
    paddingRight: 6,
    borderRadius: 28,
  },
  off: { marginTop: 14, textDecorationLine: 'line-through' },
  code: { alignItems: 'center', gap: 10, marginTop: 20 },
  square: { overflow: 'hidden', borderRadius: 14, backgroundColor: '#ffffff' },
  white: { backgroundColor: '#ffffff' },
  middle: { alignSelf: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    gap: 2,
    padding: 18,
    borderRadius: 28,
    borderCurve: 'continuous',
  },
  whole: { flexBasis: '100%' },
  everyone: { marginTop: 12 },
});
