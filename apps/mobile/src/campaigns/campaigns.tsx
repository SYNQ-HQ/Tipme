import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { CampaignList, CampaignResults } from '@tipme/contracts';
import { useCampaigns } from '@/app/dashboard/campaigns/use-campaigns';
import { useRecipient } from '@/components/account/recipient-context';
import { useOnline } from '@/components/use-online';
import { campaignLink } from '@/lib/campaign-link';
import { PRO } from '@/lib/dashboard-nav';
import { madeOn } from '@/lib/poster-campaigns';
import { campaignFull, placesUsed } from '@/lib/redesign-campaigns';
import { Fresh } from '~/settings/parts';
import { Icon } from '~/ui/icon';
import { Bones, Card, LoadFailed, Notice, Stack } from '~/ui/parts';
import { Button, Press } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { TAP, useTheme } from '~/ui/theme';
import { copyLink, say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { NewCampaignSheet } from './new-sheet';
import { Figures, LIST, Stale } from './parts';

/** Campaigns: a link and a QR code for each place, and what each one brought. */
export function Campaigns({ start }: { start?: 'new' }) {
  const { origin, panel, showStopped, setShowStopped } = useCampaigns();
  const { profile } = useRecipient();
  const online = useOnline();
  const [making, setMaking] = useState(start === 'new');
  const list = panel.data;
  const full = list
    ? campaignFull({
        used: list.used,
        limit: list.limit,
        pro: profile.plan === 'pro',
      })
    : null;
  return (
    <>
      <Screen
        title="Campaigns"
        reads={[panel]}
        end={
          <Button
            small
            kind="white"
            icon="plus"
            label="New campaign"
            disabled={!list || !online}
            onPress={() => setMaking(true)}
          />
        }
        lead={
          list &&
          'A link and QR code for each place you share, so you can see which one brings tips.'
        }
      >
        {!list ? (
          panel.error ? (
            <LoadFailed onRetry={panel.reload} />
          ) : (
            <Card>
              <Bones
                label="Loading your campaigns"
                heights={[52, 52, 52, 52]}
              />
            </Card>
          )
        ) : (
          <Stack>
            {full && (
              <Notice
                title={full.title}
                body={full.words}
                {...(full.pro
                  ? { action: { label: 'See Pro', href: PRO } }
                  : {})}
              />
            )}
            {panel.error && <Stale onRetry={panel.reload} />}
            <Places
              list={list}
              origin={origin}
              showStopped={showStopped}
              onShowStopped={setShowStopped}
            />
          </Stack>
        )}
      </Screen>
      {list && (
        <Fresh open={making}>
          <NewCampaignSheet
            open={making}
            full={full}
            onClose={() => setMaking(false)}
            onCreated={() => {
              setMaking(false);
              say('Campaign created');
              void panel.reload();
            }}
          />
        </Fresh>
      )}
    </>
  );
}

function Places({
  list,
  origin,
  showStopped,
  onShowStopped,
}: {
  list: CampaignList;
  origin: string;
  showStopped: boolean;
  onShowStopped: (show: boolean) => void;
}) {
  const t = useTheme();
  const running = list.campaigns.filter((c) => !c.stoppedAt);
  const stopped = list.campaigns.filter((c) => c.stoppedAt);
  const pageUrl = `${origin}/@${list.handle}`;
  return (
    <Card>
      <View style={styles.top}>
        <Txt kind="card" color={t.cardInk} accessibilityRole="header">
          Last 30 days
        </Txt>
        <Txt kind="small" color={t.cardQuiet}>
          {placesUsed(list.used, list.limit)}
        </Txt>
      </View>
      <Place
        name="Your page link"
        small={pageUrl.replace(/^https?:\/\//, '')}
        results={list.pageLink}
        url={pageUrl}
        qrHref="/dashboard/qr"
      />
      {[...running, ...(showStopped ? stopped : [])].map((c) => (
        <Place
          key={c.id}
          name={c.name}
          small={`/${c.slug}${c.stoppedAt ? `. Stopped ${madeOn(c.stoppedAt)}` : ''}`}
          href={`${LIST}/${c.id}`}
          results={c}
          url={campaignLink(origin, list.handle, c.slug).url}
          qrHref={`/dashboard/qr?c=${c.slug}`}
        />
      ))}
      {list.campaigns.length === 0 && (
        <View style={[styles.place, { borderTopColor: t.cardLine }]}>
          <Txt kind="lead" color={t.cardInk}>
            No campaigns yet
          </Txt>
          <Txt color={t.cardQuiet}>
            Make one for your counter, your Instagram bio or a flyer.
          </Txt>
        </View>
      )}
      {stopped.length > 0 && (
        <Button
          small
          kind="card"
          style={styles.stopped}
          label={`${showStopped ? 'Hide' : 'Show'} ${stopped.length} stopped ${stopped.length === 1 ? 'campaign' : 'campaigns'}`}
          onPress={() => onShowStopped(!showStopped)}
        />
      )}
      <Txt kind="small" color={t.cardQuiet} style={styles.fine}>
        A place with 1 or 2 tips shows “Fewer than 3”, so no single supporter
        can be picked out.
      </Txt>
    </Card>
  );
}

function Place({
  name,
  small,
  href,
  results,
  url,
  qrHref,
}: {
  name: string;
  small: string;
  /** Its own screen; the page's own link has none. */
  href?: string;
  results: CampaignResults;
  url: string;
  qrHref: string;
}) {
  const t = useTheme();
  const of = href ? name : 'your page link';
  const words = (
    <View style={styles.name}>
      <View style={styles.grow}>
        <Txt kind="strong" color={t.cardInk}>
          {name}
        </Txt>
        <Txt kind="tiny" color={t.cardQuiet}>
          {small}
        </Txt>
      </View>
      {href && <Icon name="chev" color={t.cardInk} size={17} />}
    </View>
  );
  const act = (label: string) => (
    <Txt kind="small" weight={700} color={t.link}>
      {label}
    </Txt>
  );
  return (
    <View style={[styles.place, { borderTopColor: t.cardLine }]}>
      {href ? (
        <Press give={0.99} href={href} accessibilityLabel={`${name}. ${small}`}>
          {words}
        </Press>
      ) : (
        <View accessible>{words}</View>
      )}
      <Figures of={results} />
      <View style={styles.acts}>
        <Press
          accessibilityLabel={`Copy the link for ${of}`}
          onPress={() => void copyLink(url)}
          style={styles.act}
        >
          {act('Copy link')}
        </Press>
        <Press
          accessibilityLabel={`QR code for ${of}`}
          href={qrHref}
          style={styles.act}
        >
          {act('QR')}
        </Press>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  place: { gap: 6, paddingTop: 12, paddingBottom: 6, borderTopWidth: 1 },
  name: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TAP,
  },
  grow: { flex: 1, minWidth: 0 },
  acts: { flexDirection: 'row', gap: 24 },
  act: { minHeight: TAP, minWidth: TAP, justifyContent: 'center' },
  stopped: { marginTop: 8 },
  fine: { marginTop: 14 },
});
