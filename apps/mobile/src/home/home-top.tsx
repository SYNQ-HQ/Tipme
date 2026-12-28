import { StyleSheet, View } from 'react-native';
import type { MyTipRow } from '@tipme/contracts';
import { noteWhen, OFFLINE_WITHDRAW } from '@/lib/poster-home';
import type { HomeAction, SetupRow } from '@/lib/redesign-home';
import { Glass } from '~/ui/glass';
import { Icon, type IconName } from '~/ui/icon';
import { Money } from '~/ui/money';
import { Bones, Card, Row, Tick } from '~/ui/parts';
import { Press, TextButton } from '~/ui/press';
import { BRAND, RADIUS, useBigWords, useTheme } from '~/ui/theme';
import { TipRow } from '~/ui/tip-row';
import { Txt } from '~/ui/type';

const ICON: Record<HomeAction, IconName> = {
  withdraw: 'withdraw',
  share: 'share',
  bank: 'bank',
  qr: 'qr',
  page: 'pen',
  live: 'eye',
};

/** The jobs people come for: one main button, then the rest as tiles. */
export function HomeActions({
  main,
  rest,
  settled,
  online,
  checkFirst,
  bankHref,
  pageHref,
  onShare,
  onMoney,
}: {
  main: HomeAction;
  rest: HomeAction[];
  /** What can be withdrawn is known, so no button flashes and then changes. */
  settled: boolean;
  online: boolean;
  checkFirst: boolean;
  bankHref: string;
  pageHref: string;
  onShare: () => void;
  onMoney: () => void;
}) {
  const t = useTheme();
  if (!settled)
    return (
      <Bones
        label="Checking what you can withdraw"
        on="ground"
        heights={[60, 84]}
      />
    );
  const LABEL: Record<HomeAction, string> = {
    withdraw: online ? 'Withdraw' : OFFLINE_WITHDRAW,
    share: main === 'share' ? 'Share my link' : 'Share link',
    bank: 'Add my bank',
    qr: 'Show QR',
    page: 'Edit page',
    live: 'Make my page live',
  };
  const go = (
    action: HomeAction,
  ): { href?: string; onPress?: () => void; disabled?: boolean } => {
    if (action === 'share') return { onPress: onShare };
    if (action === 'withdraw')
      return online && !checkFirst ? { onPress: onMoney } : { disabled: true };
    if (action === 'bank')
      return bankHref === '/dashboard/withdraw'
        ? { onPress: onMoney }
        : { href: bankHref };
    return {
      href:
        action === 'qr'
          ? '/dashboard/qr'
          : action === 'page'
            ? pageHref
            : '/dashboard/settings#page',
    };
  };
  const off = go(main).disabled;
  return (
    <View style={styles.jobs} accessibilityLabel="Quick actions">
      <Press
        {...go(main)}
        accessibilityLabel={LABEL[main]}
        accessibilityState={{ disabled: off }}
        style={[styles.main, { backgroundColor: off ? '#d9c6ff' : t.main }]}
      >
        <Icon name={ICON[main]} color={off ? '#3b1a7d' : t.mainInk} />
        <Txt
          weight={700}
          color={off ? '#3b1a7d' : t.mainInk}
          style={{ fontSize: 17, flexShrink: 1 }}
        >
          {LABEL[main]}
        </Txt>
      </Press>
      <View style={styles.rest}>
        {rest.map((action) => (
          <View key={action} style={styles.one}>
            <Press
              {...go(action)}
              accessibilityLabel={LABEL[action]}
              accessibilityState={{ disabled: go(action).disabled }}
            >
              <Glass radius={24} style={styles.tile}>
                <Icon name={ICON[action]} color={t.ink} />
                <Txt
                  kind="small"
                  weight={700}
                  color={t.ink}
                  style={{ lineHeight: 17 }}
                  maxFontSizeMultiplier={1.5}
                >
                  {LABEL[action]}
                </Txt>
              </Glass>
            </Press>
          </View>
        ))}
      </View>
    </View>
  );
}

/** The newest note, on lilac: what people wrote always is. Read opens all of it. */
export function NoteCard({
  note,
  now,
  onOpen,
}: {
  note: MyTipRow;
  now: number;
  onOpen: (tipId: string) => void;
}) {
  const t = useTheme();
  const under = useBigWords();
  const who = note.supporterLabel ?? 'Anonymous';
  return (
    <Press
      give={0.99}
      onPress={() => onOpen(note.tipId)}
      accessibilityHint="Opens the whole note"
      style={[
        styles.note,
        { backgroundColor: t.look === 'light' ? BRAND.white : BRAND.lilac },
      ]}
    >
      <Txt kind="note" color={BRAND.black} numberOfLines={5}>
        {note.note}
      </Txt>
      <View style={[styles.noteFoot, under && styles.noteUnder]}>
        <View style={under ? null : { flex: 1, minWidth: 0 }}>
          <Txt kind="strong" color={BRAND.black}>
            {who}
          </Txt>
          <Txt kind="tiny" weight={600} color="#514a5f">
            You kept <Money minor={note.netMinor} />.{' '}
            {noteWhen(note.at, new Date(now))}
          </Txt>
        </View>
        <View style={styles.read}>
          <Txt kind="small" weight={700} color={BRAND.white}>
            Read
          </Txt>
        </View>
      </View>
    </Press>
  );
}

export function EarlierTips({
  title,
  tips,
  failed,
  now,
  onRetry,
  onOpen,
}: {
  title: string;
  tips: MyTipRow[] | null;
  failed: boolean;
  now: number;
  onRetry: () => Promise<void>;
  onOpen: (tipId: string) => void;
}) {
  const t = useTheme();
  return (
    <Card title={title} link={{ label: 'See all', href: '/dashboard/tips' }}>
      {tips ? (
        tips.length > 0 ? (
          tips.map((tip, i) => (
            <TipRow
              key={tip.tipId}
              tip={tip}
              now={now}
              first={i === 0}
              onOpen={onOpen}
            />
          ))
        ) : (
          <Txt color={t.cardQuiet}>Your next tips will show here.</Txt>
        )
      ) : failed ? (
        <>
          <Txt color={t.cardInk}>Couldn’t load your tips.</Txt>
          <TextButton
            label="Try again"
            color={t.cardInk}
            onPress={() => void onRetry()}
          />
        </>
      ) : (
        <Bones label="Loading your tips" heights={[48, 48, 48]} />
      )}
    </Card>
  );
}

/** What is left to set up, each step with where to do it. */
export function SetupCard({
  title,
  rows,
  onShare,
}: {
  title: string;
  rows: SetupRow[];
  onShare: () => void;
}) {
  return (
    <Card title={title} testID="home-setup">
      {rows.map((row, i) => (
        <Row
          key={row.id}
          first={i === 0}
          before={<Tick done={row.done} />}
          title={row.title}
          small={row.done ? 'Done' : row.small}
          lines={4}
          href={row.id === 'share' ? undefined : row.href}
          onPress={row.id === 'share' ? onShare : undefined}
        />
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  jobs: { gap: 8, marginTop: 12 },
  main: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.full,
  },
  rest: { flexDirection: 'row', gap: 8 },
  one: { flex: 1, minWidth: 0 },
  tile: {
    minHeight: 84,
    padding: 14,
    justifyContent: 'space-between',
    gap: 8,
    borderCurve: 'continuous',
  },
  note: { padding: 20, borderRadius: RADIUS.card, borderCurve: 'continuous' },
  noteUnder: { flexDirection: 'column', alignItems: 'flex-start' },
  noteFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
  },
  read: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: RADIUS.full,
    backgroundColor: BRAND.black,
  },
});
