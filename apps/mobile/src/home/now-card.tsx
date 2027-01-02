import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  ActivityRow,
  MomentView,
  WithdrawalsPage,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { momentCopy } from '@/lib/poster-home-lower';
import { WITHDRAW_TIMING } from '@/lib/poster-withdraw';
import { firstWithdrawalRowNote } from '@/lib/withdraw-state';
import type { HomeNotice } from '@/lib/redesign-home';
import { outKind, outWords } from '@/lib/redesign-withdraw';
import { apiFetch } from '@/lib/session-client';
import { LOCK_SCREEN } from '~/alerts/lock-screen';
import type { useOffer } from '~/alerts/use-offer';
import { Icon } from '~/ui/icon';
import { Group, ListRow, ListSwitch } from '~/ui/list';
import { Money } from '~/ui/money';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { AskCard } from './ask-card';
import { noticeWords } from './home-words';

/** A milestone is news for its first week. */
const NEWS_MS = 7 * 86_400_000;

/** Where a withdrawal still on its way is followed. */
export const followPath = (id: string) =>
  `/dashboard/withdraw?follow=${encodeURIComponent(id)}`;
/** A row of the newest activity, in the words a withdrawal has everywhere. */
export const activityWords = (row: ActivityRow) =>
  outWords(
    {
      state: row.state as never,
      parts: null,
      requestedAt: row.at,
      paidAt: null,
    },
    { first: false },
  );
export const isMoving = (row: ActivityRow) =>
  ['leaving', 'way', 'review'].includes(
    outKind({ state: row.state as never, parts: null }),
  );

/** A row's second line has no full stop, as a sentence would. */
const asLine = (body: ReactNode) =>
  typeof body === 'string' ? body.replace(/^([^.]+)\.$/, '$1') : body;

/** Money on its way. How long it takes is what Withdraw said: hours for someone's first, minutes after that. */
function Moving({ row }: { row: ActivityRow }) {
  const t = useTheme();
  const { data, error } = usePanel<WithdrawalsPage>('/v1/me/withdrawals');
  const own = data?.items.find((one) => one.payoutId === row.id);
  const first =
    data && own
      ? firstWithdrawalRowNote(own, data.items, data.nextCursor)
      : null;
  return (
    <ListRow
      before={<Icon name="clock" color={t.cardQuiet} size={22} />}
      title={
        <>
          <Money minor={row.amountMinor} /> {activityWords(row).title.text}
        </>
      }
      small={
        row.state === 'in_review'
          ? activityWords(row).body
          : data || error
            ? asLine(first ?? WITHDRAW_TIMING)
            : // Its room is kept until it is known.
              '\u00a0'
      }
      href={followPath(row.id)}
      role="button"
    />
  );
}

/**
 * The one card between the balance and the notes. What needs doing or is on its way comes first; with none
 * of that, the question about notifications, then a milestone in its first week, then the recovery email.
 */
export function NowCard({
  notices,
  moving,
  moved = null,
  offer,
  now,
}: {
  notices: readonly HomeNotice[];
  moving: ActivityRow | null;
  /** They have just moved to You collect: whether their bank is ready (the board, batch 51). */
  moved?: 'ready' | 'checking' | null;
  offer: ReturnType<typeof useOffer>;
  now: Date;
}) {
  const t = useTheme();
  if (notices.length > 0 || moving || moved)
    return (
      <View style={styles.card} testID="home-now">
        <Group>
          {notices.map((notice) => {
            const words = noticeWords(notice);
            return (
              <ListRow
                key={notice.id}
                before={<Icon name="warn" color={t.bad} size={22} />}
                title={words.title}
                small={asLine(words.body) || undefined}
                chev={Boolean(notice.action)}
                href={
                  notice.money?.follow
                    ? followPath(notice.money.follow)
                    : notice.action?.href
                }
              />
            );
          })}
          {moving && <Moving key="moving" row={moving} />}
          {moved && (
            <ListRow
              key="moved"
              before={
                <Icon
                  name={moved === 'ready' ? 'check' : 'clock'}
                  color={moved === 'ready' ? t.good : t.cardQuiet}
                  size={22}
                />
              }
              title={
                moved === 'ready'
                  ? 'You’re all set'
                  : 'We’re checking your details'
              }
              small={
                moved === 'ready'
                  ? 'New tips are collected by TipMe'
                  : 'We’ll email you once your bank is ready'
              }
            />
          )}
        </Group>
      </View>
    );
  if (offer.show)
    return (
      <AskCard
        testID="home-now"
        icon="bell"
        title="Know when a tip arrives"
        body={`Names and amounts stay off your ${LOCK_SCREEN}.`}
        yes={{ label: 'Turn on', busy: offer.busy, onPress: offer.accept }}
        onNotNow={offer.notNow}
      />
    );
  return <Quieter now={now} />;
}

function Quieter({ now }: { now: Date }) {
  const t = useTheme();
  const { attention } = useRecipient();
  const panel = usePanel<MomentView[]>('/v1/me/moments', {
    live: ['moments.changed'],
  });
  const [busy, setBusy] = useState(false);
  const newest = panel.data?.[0];
  const recovery = attention?.find((item) => item.id === 'add_recovery_email');
  // Which card it is waits for the milestone's answer, so one is never swapped for another.
  if (!panel.data && !panel.error) return null;
  const { id, shared } = momentCopy(panel.data, now.getTime(), false);
  if (
    newest &&
    // One still on their page stays here, where it can be taken off it.
    (shared || now.getTime() - Date.parse(newest.createdAt) < NEWS_MS)
  ) {
    const [, title = newest.title, more = ''] =
      /^(.+?)[.!]\s+(.+)$/.exec(newest.title) ?? [];
    const toggle = async (on: boolean) => {
      setBusy(true);
      const result = await apiFetch(`/v1/me/moments/${id}/share`, {
        method: on ? 'POST' : 'DELETE',
        ...(on ? { body: {} } : {}),
      });
      if (result.ok) await panel.reload();
      else say('That didn’t work. Try again.');
      setBusy(false);
    };
    return (
      <View style={styles.card} testID="home-now">
        <Group>
          <ListRow
            before={<Icon name="news" color={t.link} size={22} />}
            title={title.replace(/[.!]$/, '')}
            small={more || undefined}
          />
          <ListSwitch
            label="Show this on my page"
            small="For 14 days. It never shows what you were given"
            value={shared}
            busy={busy}
            onChange={(on) => void toggle(on)}
          />
        </Group>
      </View>
    );
  }
  if (!recovery) return null;
  return (
    <View style={styles.card} testID="home-now">
      <Group>
        <ListRow
          before={<Icon name="warn" color={t.bad} size={22} />}
          title={recovery.title}
          small="So you can get back in if you lose your email"
          href={recovery.action?.href}
        />
      </Group>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 26 },
});
