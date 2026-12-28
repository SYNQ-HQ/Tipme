import { useEffect, useRef, useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  CAMPAIGN_NAME_MAX,
  type CampaignDetail,
  type CampaignWeek,
} from '@tipme/contracts';
import { useCampaign } from '@/app/dashboard/campaigns/[id]/use-campaign';
import { useOnline } from '@/components/use-online';
import { madeOn } from '@/lib/poster-campaigns';
import { weekBars, weekWords } from '@/lib/redesign-campaigns';
import { Chart } from '~/earnings/chart';
import { CardQuiet, ChartTitle } from '~/earnings/parts';
import { shareLink } from '~/qr/share-link';
import { Fresh } from '~/settings/parts';
import { Field, type InputHandle } from '~/ui/field';
import {
  Bone,
  Bones,
  Card,
  Chips,
  Columns,
  Empty,
  LoadFailed,
  Notice,
  Problem,
  Row,
  Stack,
} from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { copyLink, say } from '~/ui/toast';
import { readFrom, Txt, type TextHandle } from '~/ui/type';
import { CampaignCode } from './code';
import { CampaignOwnPage } from './own-page';
import { Figures, LIST, Stale } from './parts';

type Tab = 'results' | 'page' | 'code';
const TAB_NAME: Record<Tab, string> = {
  results: 'Results',
  page: 'Its page',
  code: 'QR code',
};

/** One campaign: its results, its own page and its QR code. */
export function Campaign({ id }: { id: string }) {
  const t = useTheme();
  const { panel, detail, link, rename, stop } = useCampaign(id);
  const [tab, setTab] = useState<Tab>('results');
  const [sheet, setSheet] = useState<'rename' | 'stop' | null>(null);
  const manage = useRef<TextHandle>(null);
  if (!detail)
    return panel.error ? (
      <Screen title="Campaign" reads={[panel]}>
        {panel.failedStatus === 404 || panel.failedStatus === 400 ? (
          <Empty
            title="We couldn’t find that campaign"
            body="The link may be old, or it belongs to another account."
            action={{ label: 'See your campaigns', href: LIST }}
          />
        ) : (
          <LoadFailed onRetry={panel.reload} />
        )}
      </Screen>
    ) : (
      <Screen>
        <Stack>
          <Bone on="ground" height={34} width={240} />
          <Card>
            <Bones label="Loading this campaign" heights={[220]} />
          </Card>
        </Stack>
      </Screen>
    );
  const tabs: Tab[] = detail.page
    ? ['results', 'page', 'code']
    : ['results', 'code'];
  return (
    <>
      <Screen title={detail.name} reads={[panel]}>
        <Stack>
          {detail.stoppedAt && (
            <Notice
              quiet
              body={`Stopped ${madeOn(detail.stoppedAt)}. Its link still opens your page, but new tips aren’t counted here.`}
            />
          )}
          {panel.error && <Stale onRetry={panel.reload} />}
          <Txt weight={600} color={t.ink}>
            {link?.label ?? `/@${detail.handle}/${detail.slug}`}
          </Txt>
          <View style={styles.acts}>
            <Button
              small
              kind="white"
              icon="share"
              label="Share"
              onPress={() => link && void shareLink(link.url)}
            />
            <Button
              small
              kind="ground"
              icon="copy"
              label="Copy link"
              onPress={() => link && void copyLink(link.url)}
            />
          </View>
          <Chips
            on="ground"
            label="Show"
            options={tabs.map((key) => ({ id: key, label: TAB_NAME[key] }))}
            value={tab}
            onChange={setTab}
          />
          {tab === 'results' && (
            <Columns>
              <Results detail={detail} />
              <Manage
                heading={manage}
                stopped={detail.stoppedAt !== null}
                onOpen={setSheet}
              />
            </Columns>
          )}
          {/* Kept while another part shows, so words typed and not saved yet aren't lost. */}
          {detail.page && (
            <View style={tab === 'page' ? undefined : styles.away}>
              <CampaignOwnPage
                detail={detail}
                url={link?.url ?? null}
                onSaved={panel.reload}
              />
            </View>
          )}
          {tab === 'code' && <CampaignCode slug={detail.slug} />}
        </Stack>
      </Screen>
      <Fresh open={sheet === 'rename'}>
        <RenameSheet
          open={sheet === 'rename'}
          name={detail.name}
          onClose={() => setSheet(null)}
          onSave={async (name) => {
            if (!(await rename(name))) return false;
            setSheet(null);
            say('Name saved');
            void panel.reload();
            return true;
          }}
        />
      </Fresh>
      <Fresh open={sheet === 'stop'}>
        <StopSheet
          open={sheet === 'stop'}
          onClose={() => setSheet(null)}
          onStop={async () => {
            if (!(await stop())) return false;
            await panel.reload();
            setSheet(null);
            say('Stopped');
            // The row that opened the sheet is gone: a screen reader goes on from here.
            setTimeout(() => readFrom(manage.current), 400);
            return true;
          }}
        />
      </Fresh>
    </>
  );
}

function Results({ detail }: { detail: CampaignDetail }) {
  return (
    <Card title={`Since ${madeOn(detail.createdAt)}`}>
      <Figures large of={detail} />
      {detail.tips === null ? (
        <CardQuiet small>
          Tips and money show from 3 tips, so no single supporter can be picked
          out.
        </CardQuiet>
      ) : detail.tips ? (
        <Weeks weeks={detail.weeks} />
      ) : (
        <CardQuiet small>
          {detail.stoppedAt
            ? 'No tips came from this link.'
            : 'No tips from this link yet. Put it where people can see it.'}
        </CardQuiet>
      )}
    </Card>
  );
}

function Weeks({ weeks }: { weeks: readonly CampaignWeek[] }) {
  const bars = weekBars(weeks);
  return (
    <>
      <ChartTitle>Tips each week</ChartTitle>
      <Chart bars={bars} words={weekWords(weeks)} every={2} />
      {weeks.slice(-bars.length).some((week) => week.tips === null) && (
        <CardQuiet small>
          A week with 1 or 2 tips is left flat, so no single supporter can be
          picked out.
        </CardQuiet>
      )}
    </>
  );
}

function Manage({
  heading,
  stopped,
  onOpen,
}: {
  heading: RefObject<TextHandle | null>;
  stopped: boolean;
  onOpen: (sheet: 'rename' | 'stop') => void;
}) {
  const t = useTheme();
  const online = useOnline();
  return (
    <Card>
      <Txt
        ref={heading}
        kind="card"
        color={t.cardInk}
        accessibilityRole="header"
      >
        Manage
      </Txt>
      {stopped ? (
        <CardQuiet>
          You can’t start a stopped campaign again. Make a new one instead.
        </CardQuiet>
      ) : (
        <>
          <Row
            first
            title="Rename"
            small="The link stays the same"
            disabled={!online}
            onPress={() => onOpen('rename')}
          />
          <Row
            title="Stop this campaign"
            small="Its results are kept"
            disabled={!online}
            onPress={() => onOpen('stop')}
          />
        </>
      )}
    </Card>
  );
}

function RenameSheet({
  open,
  name: was,
  onClose,
  onSave,
}: {
  open: boolean;
  name: string;
  onClose: () => void;
  onSave: (name: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(was);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef<InputHandle>(null);
  useEffect(() => {
    if (problem) field.current?.focus();
  }, [problem]);
  const save = async () => {
    if (busy || !open) return;
    if (!name.trim()) return setProblem('Give the campaign a name.');
    setProblem('');
    setBusy(true);
    const done = await onSave(name);
    setBusy(false);
    if (!done) setProblem('We couldn’t rename it. Please try again.');
  };
  return (
    <Sheet open={open} onClose={onClose} title="Rename" busy={busy}>
      <Field
        ref={field}
        label="New name"
        maxLength={CAMPAIGN_NAME_MAX}
        autoComplete="off"
        autoFocus
        value={name}
        problem={problem}
        onChangeText={(next) => {
          setName(next);
          setProblem('');
        }}
        returnKeyType="done"
        onSubmitEditing={() => void save()}
      />
      <View style={styles.sheetActs}>
        <Button
          full
          label={busy ? 'Saving…' : 'Save name'}
          busy={busy}
          onPress={() => void save()}
        />
        <Button
          full
          kind="quiet"
          label="Cancel"
          disabled={busy}
          onPress={onClose}
        />
      </View>
    </Sheet>
  );
}

function StopSheet({
  open,
  onClose,
  onStop,
}: {
  open: boolean;
  onClose: () => void;
  onStop: () => Promise<boolean>;
}) {
  const t = useTheme();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const stop = async () => {
    if (busy || !open) return;
    setProblem('');
    setBusy(true);
    const done = await onStop();
    setBusy(false);
    if (!done) setProblem('We couldn’t stop it. Please try again.');
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Stop this campaign?"
      busy={busy}
    >
      <Txt color={t.sheetQuiet}>
        Its results are kept, and its link opens your page like your usual link.
        You can’t start it again.
      </Txt>
      <Problem>{problem}</Problem>
      <View style={styles.sheetActs}>
        <Button
          full
          label={busy ? 'Stopping…' : 'Stop it'}
          busy={busy}
          onPress={() => void stop()}
        />
        <Button
          full
          kind="quiet"
          label="Keep it"
          disabled={busy}
          onPress={onClose}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  away: { display: 'none' },
  sheetActs: { gap: 8, marginTop: 18 },
});
