import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Ask } from '~/ui/ask';
import {
  SHARE_OPTIONS_BPS,
  type BusinessShareRow,
  type ShareBps,
} from '@tipme/contracts';
import { lagosDateOf, shareStartsAt } from '@tipme/domain';
import {
  answerSuggestedShare,
  proposeShare,
  shareDate,
  shareProblem,
} from '@/lib/business/shares-api';
import { ListPick, ListRow, Section } from '~/ui/list';
import { Alone, Face, RowBones } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { inBusiness, type InBusiness } from './place';
import { useRun } from './sheets';
import { Left } from './team-pages';

const TITLE = 'Share of tips';
/** "13 January": a split never starts as far off as another year's same day. */
const soon = (iso: string) => shareDate(iso).replace(/ \d{4}$/, '');

/** Who waits for this owner stands first, then who was asked; the rest stay as the team is. */
const answersFirst = (shares: readonly BusinessShareRow[]) =>
  [...shares].sort((a, b) => turn(a) - turn(b));
const turn = (row: BusinessShareRow) =>
  row.state !== 'pending' ? 2 : row.proposedBy === 'member' ? 0 : 1;

/** What each person keeps. A new split starts only if the person accepts it. */
export const ShareOfTips = inBusiness(TITLE, Drawn);

function Drawn({ business, staff }: InBusiness) {
  const t = useTheme();
  const { shares } = staff;
  const { busy, problem, go } = useRun();
  if (!shares?.length)
    return (
      <Screen title={TITLE} small middle={shares !== undefined}>
        {shares === undefined ? (
          <Section inset="face">
            <RowBones rows={4} faces label="Loading shares of tips" />
          </Section>
        ) : (
          <Alone
            icon="person"
            title={shares ? 'Nobody has joined yet' : 'Sharing isn’t open yet'}
            body={
              shares
                ? 'You can suggest a share once someone joins.'
                : 'Staff keep all their tips for now.'
            }
          />
        )}
      </Screen>
    );
  const send = (row: BusinessShareRow, choice: 'accept' | 'decline') =>
    void go(async () => {
      if (!row.agreementId) return;
      const result = await answerSuggestedShare(
        business.id,
        row.agreementId,
        choice,
      );
      if (!result.ok) {
        buzz.refused();
        return shareProblem(result.code);
      }
      buzz.done();
      say(
        choice === 'decline'
          ? 'Nothing changes'
          : `Accepted${row.startsOn ? `. It starts on ${soon(row.startsOn)}` : ''}`,
      );
      staff.reload();
    });
  const ask = (row: BusinessShareRow) => {
    const takes = row.businessPercent ?? 0;
    Ask.alert(
      `${row.shownName} suggests a split`,
      `They keep ${100 - takes}%, you get ${takes}%${row.startsOn ? `, from ${soon(row.startsOn)}` : ''}.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Keep today’s split', onPress: () => send(row, 'decline') },
        {
          text: 'Accept',
          isPreferred: true,
          onPress: () => send(row, 'accept'),
        },
      ],
    );
  };
  return (
    <Screen
      title={TITLE}
      small
      held={busy}
      testID="business-share"
      reads={[{ reload: async () => staff.reload() }]}
    >
      <Section
        inset="face"
        bad={problem !== ''}
        foot={
          problem ||
          'A share starts only if the person accepts. Tips on their own page are never shared.'
        }
      >
        {answersFirst(shares).map((row) => {
          const name = row.shownName;
          const theirs = 100 - (row.businessPercent ?? 0);
          const before = <Face name={name} size={40} />;
          if (row.state !== 'pending') {
            const keeps =
              row.state === 'in_force' && theirs < 100
                ? `Keeps ${theirs}%`
                : 'Keeps all';
            return (
              <ListRow
                key={row.memberId}
                before={before}
                title={name}
                value={keeps}
                label={`${name}, ${keeps}`}
                href={`/dashboard/business/team/share/${row.memberId}`}
              />
            );
          }
          const suggested = row.proposedBy === 'member';
          const small = suggested
            ? `Suggests keeping ${theirs}%`
            : `Asked to keep ${theirs}%`;
          return (
            <ListRow
              key={row.memberId}
              before={before}
              title={name}
              small={small}
              value={suggested ? <Txt color={t.link}>Answer</Txt> : 'Waiting'}
              label={suggested ? `${name}, ${small}, Answer` : undefined}
              onPress={suggested ? () => ask(row) : undefined}
              disabled={suggested && busy}
              chev={suggested}
            />
          );
        })}
      </Section>
    </Screen>
  );
}

/** Asking one person for another split: every one but what they have. */
export const AskShare = inBusiness(TITLE, AskForShare);

function AskForShare({ business, staff }: InBusiness) {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const router = useRouter();
  const { busy, problem, go } = useRun();
  const [picked, setPicked] = useState<ShareBps | null>(null);
  const row = staff.shares?.find((one) => one.memberId === memberId);
  if (!row)
    return staff.shares === undefined ? (
      <Screen title={TITLE} small>
        <Section>
          <RowBones rows={4} label="Loading shares of tips" />
        </Section>
      </Screen>
    ) : (
      <Left title="This person isn’t on your team" />
    );
  const now = row.state === 'in_force' ? (row.businessPercent ?? 0) * 100 : 0;
  const splits = SHARE_OPTIONS_BPS.filter((bps) => bps !== now);
  const bps = picked ?? splits[0]!;
  const send = () =>
    void go(async () => {
      const result = await proposeShare(business.id, row.memberId, bps);
      if (!result.ok) {
        buzz.refused();
        return shareProblem(result.code);
      }
      buzz.done();
      say('Sent. Nothing changes until they answer.');
      staff.reload();
      router.back();
    });
  return (
    <Screen
      title={row.shownName}
      small
      held={busy}
      testID="business-ask-share"
      foot={
        <Button
          full
          kind="purple"
          label={`Ask ${row.shownName}`}
          busy={busy}
          onPress={send}
        />
      }
    >
      <ListPick
        name={now === 0 ? 'Keeps all now' : `Keeps ${100 - now / 100}% now`}
        options={splits.map((one) => ({
          id: String(one),
          label: one === 0 ? 'Keeps it all' : `Keeps ${100 - one / 100}%`,
          small: one === 0 ? undefined : `You get ${one / 100}%`,
          disabled: busy,
        }))}
        value={String(bps)}
        onChange={(id) =>
          setPicked(splits.find((one) => String(one) === id) ?? null)
        }
        foot={
          problem ||
          `You can ask once a month. If they accept, it starts on ${soon(lagosDateOf(shareStartsAt(new Date())))}.`
        }
      />
    </Screen>
  );
}
