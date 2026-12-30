import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useGivingAudit } from '@/app/dashboard/giving/audit/use-giving-audit';
import { useOnline } from '@/components/use-online';
import { LOG_WORDS, logDays, logLine } from '@/lib/redesign-giving-running';
import { Bones, Card, LoadFailed, Row } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Nothing } from './branches';
import { useLagosToday } from './lagos-day';

/** Who did what, by day. */
export function GivingLog({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const t = useTheme();
  const today = useLagosToday();
  const online = useOnline();
  const { error, reload, rows, next, moreFailed, showMore, reading } =
    useGivingAudit(organisation, { holds: true });
  return (
    <Screen title="What changed" testID="giving-log" reads={[{ reload }]}>
      {!rows ? (
        error ? (
          <LoadFailed onRetry={reload} />
        ) : (
          <Card>
            <Bones heights={[24, 48, 48, 48]} label="Loading what changed" />
          </Card>
        )
      ) : rows.length === 0 ? (
        <Nothing title="Nothing has changed yet">
          Each change shows here with who made it.
        </Nothing>
      ) : (
        <>
          <Card>
            {logDays(rows, today).map(({ title, rows: changes }, i) => (
              <View key={title} style={i > 0 && styles.group}>
                <Txt kind="card" color={t.cardInk} accessibilityRole="header">
                  {title}
                </Txt>
                {changes.map((row, at) => (
                  <Row
                    key={row.id}
                    first={at === 0}
                    title={LOG_WORDS[row.action]}
                    small={logLine(row)}
                    lines={2}
                  />
                ))}
              </View>
            ))}
          </Card>
          {next && (
            <>
              {moreFailed && (
                <Txt kind="small" color={t.ink} accessibilityRole="alert">
                  The rest didn’t load.
                </Txt>
              )}
              <Button
                label={moreFailed ? 'Try again' : 'Show more'}
                kind="ground"
                disabled={!online}
                busy={reading}
                onPress={() => void showMore()}
              />
            </>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ group: { marginTop: 22 } });
