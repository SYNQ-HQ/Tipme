import { useState } from 'react';
import { View } from 'react-native';
import { Ask } from '~/ui/ask';
import {
  CAMPAIGN_NAME_MAX,
  type CampaignDetail,
  type CampaignWeek,
} from '@tipme/contracts';
import { useCampaign } from '@/app/dashboard/campaigns/[id]/use-campaign';
import { useOnline } from '@/components/use-online';
import { PRO } from '@/lib/dashboard-nav';
import { madeOn } from '@/lib/poster-campaigns';
import { cells, weekBars } from '@/lib/redesign-campaigns';
import { changed } from '~/pad/beside';
import { shareLink } from '~/qr/share-link';
import { Bars } from '~/ui/bars';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, Card, LoadFailed, RowBones } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useUnderCard } from '~/ui/spaced';
import { useTheme } from '~/ui/theme';
import { copyLink } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { useReturn } from '~/withdraw/parts';
import { LIST, Stale } from './parts';

/** A campaign that can't be shown, or not yet: the same on each of its pages. */
export function NoCampaign({
  title = '',
  panel,
}: {
  title?: string;
  panel: ReturnType<typeof useCampaign>['panel'];
}) {
  const gone = panel.failedStatus === 404 || panel.failedStatus === 400;
  return (
    <Screen title={title} small reads={[panel]} middle={panel.error !== null}>
      {!panel.error ? (
        <RowBones rows={4} label="Loading this campaign" />
      ) : gone ? (
        <Alone
          icon="flag"
          title="We couldn’t find that campaign"
          body="The link may be old, or it belongs to another account."
        >
          <Button kind="purple" label="See your campaigns" href={LIST} />
        </Alone>
      ) : (
        <LoadFailed onRetry={panel.reload} />
      )}
    </Screen>
  );
}

/** One campaign: what it brought, and the pages for its code and its own page. */
export function Campaign({ id }: { id: string }) {
  const t = useTheme();
  const online = useOnline();
  const { panel, detail, link, rename, stop } = useCampaign(id);
  const [busy, setBusy] = useState(false);
  useReturn(() => void panel.reload());
  if (!detail) return <NoCampaign panel={panel} />;
  const stopped = detail.stoppedAt !== null;

  /** The phone's own box to type in. What was typed is still there when it couldn't be kept. */
  const askName = (typed: string, words: string) =>
    Ask.prompt(
      'Rename campaign',
      words,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Save',
          isPreferred: true,
          onPress: (next?: string) => void saveName((next ?? '').trim()),
        },
      ],
      'plain-text',
      typed,
    );
  const saveName = async (name: string) => {
    if (!name) return askName('', 'Give the campaign a name.');
    if (name === detail.name) return;
    if ([...name].length > CAMPAIGN_NAME_MAX)
      return askName(name, `Use up to ${CAMPAIGN_NAME_MAX} characters.`);
    setBusy(true);
    const saved = await rename(name);
    if (saved) {
      changed(LIST);
      await panel.reload();
    }
    setBusy(false);
    if (!saved) askName(name, 'We couldn’t rename it. Please try again.');
  };
  const halt = async () => {
    setBusy(true);
    const done = await stop();
    if (done) {
      changed(LIST);
      await panel.reload();
    }
    setBusy(false);
    if (done) buzz.done();
    else {
      buzz.refused();
      Ask.alert('We couldn’t stop it', 'Please try again.');
    }
  };
  const own = detail.page;
  return (
    <Screen
      title={detail.name}
      small
      testID="campaign"
      reads={[panel]}
      act={
        stopped || !link
          ? null
          : {
              label: 'Share link',
              icon: 'share',
              onPress: () => void shareLink(link.url),
            }
      }
      menu={
        stopped || !link
          ? null
          : {
              label: 'More',
              icon: 'more',
              groups: [
                [
                  {
                    label: 'Rename',
                    icon: 'pen',
                    off: !online || busy,
                    onPress: () =>
                      askName(detail.name, 'The link stays the same.'),
                  },
                  {
                    label: 'Copy link',
                    icon: 'copy',
                    onPress: () => void copyLink(link.url),
                  },
                ],
                [
                  {
                    label: 'Stop campaign',
                    icon: 'x',
                    bad: true,
                    off: !online || busy,
                    onPress: () =>
                      Ask.alert(
                        'Stop this campaign?',
                        'You can’t start it again. Its link opens your page and its results are kept.',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Stop',
                            style: 'destructive',
                            onPress: () => void halt(),
                          },
                        ],
                      ),
                  },
                ],
              ],
            }
      }
    >
      {panel.error && <Stale onRetry={panel.reload} />}
      <Txt kind="small" color={t.cardQuiet} center selectable>
        {(link?.label ?? `/@${detail.handle}/${detail.slug}`).replace(
          /^www\./,
          '',
        )}
      </Txt>
      <Results detail={detail} />
      {!stopped && (
        <Section>
          <ListRow title="QR code" href={`${LIST}/${detail.id}/code`} />
          {own &&
            (detail.pagesAvailable === false ? (
              <ListRow
                title="Its own page"
                value="Pro"
                label="Its own page, Comes with Pro"
                href={PRO}
              />
            ) : (
              <ListRow
                title="Its own page"
                value={own.on ? 'On' : 'Off'}
                label={`Its own page, ${own.on ? 'On' : 'Off'}`}
                href={`${LIST}/${detail.id}/own`}
              />
            ))}
        </Section>
      )}
    </Screen>
  );
}

/** The money first, all of it or one week's, and how many came. */
function Results({ detail }: { detail: CampaignDetail }) {
  const t = useTheme();
  const [week, setWeek] = useState<string | null>(null);
  const marginBottom = useUnderCard();
  const { visits, tips } = cells(detail);
  const from = madeOn(detail.createdAt);
  const picked = detail.weeks.find((one) => one.from === week);
  const flat =
    detail.tips !== null && detail.weeks.some((w) => w.tips === null);
  return (
    <>
      <Card testID="campaign-card" style={{ marginBottom }}>
        <View accessible accessibilityLiveRegion="polite">
          {picked ? (
            <>
              <Txt kind="title" color={t.cardInk}>
                {picked.receivedNetMinor === null ? (
                  FEW
                ) : (
                  <Money minor={picked.receivedNetMinor} />
                )}
              </Txt>
              <Txt kind="small" color={t.cardQuiet}>
                {`${picked.receivedNetMinor === null ? 'In' : 'Kept in'} the week of ${nameOf(picked)}`}
              </Txt>
            </>
          ) : detail.receivedNetMinor === null ? (
            <>
              <Txt kind="title" color={t.cardInk}>
                Fewer than 3 tips
              </Txt>
              <Txt kind="small" color={t.cardQuiet}>
                Money shows from 3 tips, so nobody can be picked out.
              </Txt>
            </>
          ) : (
            <>
              <Txt kind="title" color={t.cardInk}>
                <Money minor={detail.receivedNetMinor} />
              </Txt>
              <Txt kind="small" color={t.cardQuiet}>
                {detail.stoppedAt
                  ? `Kept from ${from} to ${madeOn(detail.stoppedAt)}`
                  : `Kept since ${from}`}
              </Txt>
            </>
          )}
        </View>
        {detail.tips ? (
          <Bars
            bars={weekBars(detail.weeks).map((bar) => {
              const of = detail.weeks.find((one) => one.from === bar.key);
              return { ...bar, words: `Week of ${bar.label}, ${countOf(of)}` };
            })}
            picked={week}
            onPick={setWeek}
          />
        ) : null}
      </Card>
      <Section
        foot={
          detail.tips === 0
            ? detail.stoppedAt
              ? 'No tips came from this link.'
              : 'No tips from this link yet. Put it where people can see it.'
            : flat
              ? 'A week with 1 or 2 tips is left flat, so nobody can be picked out.'
              : undefined
        }
      >
        <ValueRow label="Visits">{visits ?? 'Not counted yet'}</ValueRow>
        <ValueRow label="Tips">{tips ?? 'Fewer than 3'}</ValueRow>
      </Section>
    </>
  );
}

const FEW = '1 or 2 tips';
const nameOf = (week: CampaignWeek) => madeOn(`${week.from}T12:00:00Z`);
const countOf = (week: CampaignWeek | undefined) =>
  week?.tips === 0
    ? 'no tips'
    : week?.tips
      ? `${week.tips} ${week.tips === 1 ? 'tip' : 'tips'}`
      : FEW;
