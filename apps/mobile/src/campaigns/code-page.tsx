import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useCampaign } from '@/app/dashboard/campaigns/[id]/use-campaign';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { PRO } from '@/lib/dashboard-nav';
import { printHref } from '@/lib/poster-qr';
import { CodePicture, CORNER, SquareCard, Stage } from '~/qr/card';
import { FullScreen } from '~/qr/full-screen';
import { useQrCard } from '~/qr/use-card';
import { ListRow, Section } from '~/ui/list';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { NoCampaign } from './campaign';

/** A campaign's QR code: the QR tab's card, in the look saved there, holding this campaign's link. */
export function CampaignCodePage({ id }: { id: string }) {
  const { panel, detail } = useCampaign(id);
  if (!detail) return <NoCampaign title="QR code" panel={panel} />;
  return <Code slug={detail.slug} />;
}

function Code({ slug }: { slug: string }) {
  const t = useTheme();
  const model = useQr({ only: slug });
  const { card, wait, sending, send, picture } = useQrCard(model);
  const [full, setFull] = useState(false);
  const { profile, previewing, design } = model;
  const off = wait !== null || previewing;
  return (
    <>
      <Screen
        title="QR code"
        small
        act={
          previewing
            ? null
            : {
                label: 'Share your code',
                icon: 'share',
                disabled: off || sending,
                onPress: () => void send(false),
              }
        }
      >
        <Stage wait={wait}>
          {(side) => (
            <SquareCard
              side={side}
              corner={CORNER}
              card={card}
              handle={profile.handle}
              lettered={model.lettered}
            >
              {(inside) => <CodePicture model={model} side={inside} />}
            </SquareCard>
          )}
        </Stage>
        {previewing ? (
          <View style={styles.preview}>
            <Txt kind="strong" color={t.ink} center accessibilityRole="header">
              {`${design?.name ?? 'This'} is a Pro design`}
            </Txt>
            <Txt kind="small" color={t.cardQuiet} center>
              This is a preview. It doesn’t open your page, so don’t print it.
            </Txt>
            <Button full kind="purple" label="Get Pro" href={PRO} />
          </View>
        ) : (
          <Button
            full
            kind="purple"
            label="Show full screen"
            disabled={off}
            onPress={() => setFull(true)}
          />
        )}
        <Section foot="Put it in one place only, so you know which place its tips came from.">
          {!previewing && (
            <ListRow title="Print" href={printHref('a6', slug)} />
          )}
          <ListRow
            title="Design"
            value={design?.name ?? model.style.name}
            href={`/dashboard/qr?c=${slug}`}
          />
        </Section>
      </Screen>
      {picture}
      <FullScreen
        model={model}
        open={full && !off}
        onClose={() => setFull(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({ preview: { gap: 10, marginTop: 14 } });
