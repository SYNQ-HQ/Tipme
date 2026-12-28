import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { useOnline } from '@/components/use-online';
import { printHref } from '@/lib/poster-qr';
import { CodePicture, SquareCard, Stage } from '~/qr/card';
import { FullScreen } from '~/qr/full-screen';
import { useQrCard } from '~/qr/use-card';
import { Columns, Panel, Row } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** A campaign's QR code: My QR's card, in the look saved there, holding this campaign's link. */
export function CampaignCode({ slug }: { slug: string }) {
  const t = useTheme();
  const online = useOnline();
  const model = useQr({ only: slug });
  const { card, wait, sending, send, picture } = useQrCard(model);
  const [full, setFull] = useState(false);
  const { profile, previewing } = model;
  const off = wait !== null || previewing;
  return (
    <>
      <Columns>
        <Panel>
          <Stage wait={wait}>
            {(side) => (
              <SquareCard
                side={side}
                card={card}
                handle={profile.handle}
                lettered={model.lettered}
              >
                {(inside) => <CodePicture model={model} side={inside} />}
              </SquareCard>
            )}
          </Stage>
          <Txt weight={600} color={t.sheetInk} center style={styles.link}>
            {model.label}
          </Txt>
        </Panel>
        <Panel title="Put it in one place only">
          <Txt color={t.sheetQuiet} style={styles.words}>
            {previewing
              ? 'This design needs Pro, so its code is only a preview. Pick a free style to use it.'
              : 'Then you know which place its tips came from.'}
          </Txt>
          {!previewing && (
            <View style={styles.acts}>
              <Button
                small
                kind="purple"
                label="Show full screen"
                disabled={off}
                onPress={() => setFull(true)}
              />
              <Button
                small
                kind="quiet"
                label="Save picture"
                disabled={off || !online || sending}
                onPress={() => void send(true)}
              />
              {!off && (
                <Button
                  small
                  kind="quiet"
                  label="Print"
                  href={printHref('a6', slug)}
                />
              )}
            </View>
          )}
          <Row
            on="sheet"
            title="Change its look"
            small="In My QR"
            href={`/dashboard/qr?c=${slug}`}
          />
        </Panel>
      </Columns>
      {picture}
      <FullScreen
        model={model}
        card={card}
        open={full && !off}
        onClose={() => setFull(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  link: { marginTop: 14 },
  words: { marginTop: 6 },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 16 },
});
