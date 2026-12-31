import { useGivingAudit } from '@/app/dashboard/giving/audit/use-giving-audit';
import { useOnline } from '@/components/use-online';
import { LOG_WORDS } from '@/lib/redesign-giving-running';
import { ListRow, Section } from '~/ui/list';
import { Empty, LoadFailed, RowBones } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { useLagosToday } from './lagos-day';
import { logStretches } from './log-days';
import { inGiving, type InGiving } from './place';

/** Who did what, and when. */
export const WhatChanged = inGiving('What changed', Drawn, { part: 'log' });

function Drawn({ organisation }: InGiving) {
  const today = useLagosToday();
  const online = useOnline();
  const { error, reload, rows, next, moreFailed, showMore, reading } =
    useGivingAudit(organisation, { holds: true });
  return (
    <Screen
      title="What changed"
      small
      middle={rows?.length === 0}
      testID="giving-log"
      reads={rows ? [{ reload }] : undefined}
    >
      {!rows ? (
        error ? (
          <LoadFailed onRetry={reload} />
        ) : (
          <Section>
            <RowBones rows={6} label="Loading what changed" />
          </Section>
        )
      ) : rows.length === 0 ? (
        <Empty
          title="Nothing has changed yet"
          body="Each change shows here with who made it."
        />
      ) : (
        <>
          {logStretches(rows, today).map(({ title, rows: changes }) => (
            <Section key={title} name={title}>
              {changes.map(({ row, small }) => (
                <ListRow
                  key={row.id}
                  title={LOG_WORDS[row.action]}
                  small={small}
                />
              ))}
            </Section>
          ))}
          {next && (
            <Section
              foot={moreFailed ? 'The rest didn’t load.' : undefined}
              bad
            >
              <ListRow
                title={moreFailed ? 'Try again' : 'Show more'}
                ink="link"
                busy={reading}
                disabled={!online}
                onPress={() => void showMore()}
              />
            </Section>
          )}
        </>
      )}
    </Screen>
  );
}
