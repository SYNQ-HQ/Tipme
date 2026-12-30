import { StyleSheet, View } from 'react-native';
import { ListRow, Section } from '~/ui/list';
import { LoadFailed, Problem, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { inGiving, type InGiving } from './place';
import { useReach } from './use-reach';

const TITLE = 'How gifts reach you';

/** How gifts reach the organisation. TipMe sets it; an account of its own has a next step, the owner's. */
export const Reach = inGiving(TITLE, Drawn, { part: 'details', rows: 2 });

function Drawn({ organisation }: InGiving) {
  const t = useTheme();
  const { view, told, problem, busy, retry, same, check, go } =
    useReach(organisation);
  if (!view || !told)
    return (
      <Screen title={TITLE} small>
        {view === null && !busy ? (
          <LoadFailed onRetry={async () => retry()} />
        ) : (
          <Section>
            <RowBones rows={2} label="Loading how gifts reach you" />
          </Section>
        )}
      </Screen>
    );
  // The title says it already, unless it is about its own account.
  const about = told.title === TITLE ? null : told.title;
  const words =
    view.route === 'collect'
      ? 'Gifts go into your TipMe balance first. You withdraw them to your bank.'
      : told.words;
  return (
    <Screen
      title={TITLE}
      small
      held={busy}
      testID="giving-reach"
      reads={[{ reload: async () => retry() }]}
    >
      <View style={styles.told}>
        {about && (
          <Txt kind="card" color={t.ink} accessibilityRole="header">
            {about}
          </Txt>
        )}
        <Txt color={t.ink}>{words}</Txt>
        {told.also && <Txt color={t.cardQuiet}>{told.also}</Txt>}
        {told.ownerDoes && (
          <Txt color={t.cardQuiet}>The owner sets this up.</Txt>
        )}
      </View>
      <Problem>{problem}</Problem>
      {(told.go || told.again) && (
        <View style={styles.acts}>
          {told.go && (
            <Button
              label={told.go.words}
              kind="purple"
              full
              busy={busy}
              onPress={go}
            />
          )}
          {told.again && (
            <Button
              label="Check again"
              kind="quiet"
              full
              disabled={busy}
              onPress={() => void check()}
            />
          )}
          {same && (
            <Txt
              kind="small"
              color={t.cardQuiet}
              center
              accessibilityLiveRegion="polite"
            >
              Nothing new yet.
            </Txt>
          )}
        </View>
      )}
      <Section>
        <ListRow title="Ask to change this" href="/dashboard/help" />
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  told: { gap: 6, marginHorizontal: 4, marginBottom: 16 },
  acts: { gap: 10, marginBottom: 24 },
});
