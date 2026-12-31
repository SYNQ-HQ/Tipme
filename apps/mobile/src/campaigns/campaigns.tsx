import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Ask } from '~/ui/ask';
import {
  PRO_CAMPAIGN_LIMIT,
  type CampaignList,
  type CampaignResults,
} from '@tipme/contracts';
import { useCampaigns } from '@/app/dashboard/campaigns/use-campaigns';
import { useRecipient } from '@/components/account/recipient-context';
import { useOnline } from '@/components/use-online';
import { PRO } from '@/lib/dashboard-nav';
import { madeOn } from '@/lib/poster-campaigns';
import { campaignFull, cells, placesUsed } from '@/lib/redesign-campaigns';
import { followHref } from '~/native/links';
import {
  useChanged,
  useGoes,
  useInList,
  useOpenRow,
  useTwo,
} from '~/pad/beside';
import { Fresh } from '~/settings/parts';
import { ListRow, Section } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, LoadFailed, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useReturn } from '~/withdraw/parts';
import { NewCampaignSheet } from './new-campaign';
import { LIST, Stale } from './parts';

/** Campaigns: a link and a QR code for each place, and what each one brought. */
export function Campaigns({ start }: { start?: 'new' }) {
  const router = useRouter();
  const { panel } = useCampaigns();
  const { profile } = useRecipient();
  const online = useOnline();
  // Beside its pages on an iPad, the list is none of them: what was asked is in the address.
  const goes = useGoes();
  const two = useTwo();
  const inList = useInList();
  const asked = start === 'new' || (inList && two?.open === 'new');
  const [making, setMaking] = useState(asked);
  const [was, setWas] = useState(asked);
  if (was !== asked) {
    setWas(asked);
    if (asked) setMaking(true);
  }
  const list = panel.data;
  const running = list?.campaigns.filter((one) => !one.stoppedAt) ?? [];
  const stopped = list?.campaigns.filter((one) => one.stoppedAt) ?? [];
  const full = list
    ? campaignFull({
        used: list.used,
        limit: list.limit,
        pro: profile.plan === 'pro',
      })
    : null;
  useReturn(() => void panel.reload());
  useChanged(LIST, () => void panel.reload());

  const sayFull = () => {
    if (!full || !list) return;
    const only = list.limit === 1 ? running[0] : undefined;
    const done = () => setMaking(false);
    if (!full.pro) {
      Ask.alert(full.title, full.words, [{ text: 'OK', onPress: done }]);
      return;
    }
    Ask.alert(
      only ? 'One campaign at a time on Free' : full.title,
      only
        ? `Pro runs ${PRO_CAMPAIGN_LIMIT}. Or stop ${only.name} first.`
        : full.words,
      [
        { text: 'Not now', style: 'cancel', onPress: done },
        {
          text: 'See Pro',
          isPreferred: true,
          onPress: () => {
            done();
            followHref(router, PRO);
          },
        },
      ],
    );
  };
  const make = () => {
    if (full) sayFull();
    else setMaking(true);
  };
  // Opened by a link that asks for a new one, with no room for it: said once.
  const told = useRef(false);
  useEffect(() => {
    if (!asked || !list || told.current) return;
    told.current = true;
    if (full) sayFull();
  });
  const none = list !== null && list.campaigns.length === 0;
  const first = (running[0] ?? stopped[0])?.id ?? null;
  const beside = useOpenRow(first, !list || none);
  const open = beside === 'new' ? first : beside;
  return (
    <>
      <Screen
        title="Campaigns"
        testID="campaigns"
        reads={[panel]}
        middle={none || (!list && panel.error !== null)}
        act={
          list && !none
            ? {
                label: 'New campaign',
                icon: 'plus',
                disabled: !online,
                onPress: make,
              }
            : null
        }
      >
        {!list ? (
          panel.error ? (
            <LoadFailed onRetry={panel.reload} />
          ) : (
            <RowBones rows={4} label="Loading your campaigns" />
          )
        ) : none ? (
          <Alone
            icon="flag"
            title="See what brings your tips"
            body="Give each place its own link and QR code."
          >
            <Button
              kind="purple"
              label="New campaign"
              disabled={!online}
              onPress={make}
            />
          </Alone>
        ) : (
          <>
            {panel.error && <Stale onRetry={panel.reload} />}
            <Section
              name="Last 30 days"
              foot={`${placesUsed(list.used, list.limit)}.`}
            >
              <Place
                name="Your page link"
                of={list.pageLink}
                href="/dashboard/qr"
              />
              {running.map((one) => (
                <Place
                  key={one.id}
                  name={one.name}
                  of={one}
                  href={`${LIST}/${one.id}`}
                  open={one.id === open}
                />
              ))}
            </Section>
            {stopped.length > 0 && (
              <Section name="Stopped">
                {stopped.map((one) => (
                  <Place
                    key={one.id}
                    name={one.name}
                    small={`Stopped ${madeOn(one.stoppedAt ?? '')}`}
                    of={one}
                    href={`${LIST}/${one.id}`}
                    open={one.id === open}
                  />
                ))}
              </Section>
            )}
          </>
        )}
      </Screen>
      {list && !full && (
        <Fresh open={making}>
          <NewCampaignSheet
            open={making}
            onClose={() => setMaking(false)}
            onCreated={(id) => {
              setMaking(false);
              const to = `${LIST}/${id}` as never;
              // Its own address was only the way to the sheet.
              if (asked && !inList) router.replace(to);
              else goes.push(to);
              if (inList) void panel.reload();
            }}
          />
        </Fresh>
      )}
    </>
  );
}

const counted = (n: string, one: string) =>
  `${n} ${n === '1' ? one : `${one}s`}`;
/** One place in the list: how many came and how many tipped, and what was kept. */
function Place({
  name,
  small,
  of,
  href,
  open = false,
}: {
  name: string;
  /** Stopped: said instead of what the last 30 days brought, which is nothing. Its page has all of it. */
  small?: string;
  of: CampaignResults | CampaignList['pageLink'];
  href: string;
  /** On an iPad: it is open beside the list. */
  open?: boolean;
}) {
  const { visits, tips, keptMinor } = cells(of);
  const said = [
    visits === null ? 'Visits not counted yet' : counted(visits, 'visit'),
    tips === null ? 'fewer than 3 tips' : counted(tips, 'tip'),
  ].join(', ');
  return (
    <ListRow
      title={name}
      small={small ?? said}
      value={
        small ? null : keptMinor === null ? '—' : <Money minor={keptMinor} />
      }
      strong
      href={href}
      open={open}
    />
  );
}
