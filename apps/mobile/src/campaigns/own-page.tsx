import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  CAMPAIGN_DESCRIPTION_MAX,
  CAMPAIGN_HEADLINE_MAX,
  type CampaignDetail,
} from '@tipme/contracts';
import {
  counterText,
  coverSummary,
} from '@/app/dashboard/campaigns/[id]/page-editor-text';
import {
  coverOf,
  useCampaignPage,
  useProPrice,
} from '@/app/dashboard/campaigns/[id]/use-campaign-page';
import { useRecipient } from '@/components/account/recipient-context';
import { useOnline } from '@/components/use-online';
import { PRO } from '@/lib/dashboard-nav';
import { CoverPicture } from '~/settings/cover-picture';
import { Field, type InputHandle } from '~/ui/field';
import { Card, Columns, Panel, Problem, Row, SwitchRow } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { useReadOut } from '~/withdraw/parts';
import { CoverChooser } from './cover-chooser';

type Model = ReturnType<typeof useCampaignPage>;

/** A campaign's own page: its headline, short description and cover, with a preview of it. */
export function CampaignOwnPage({
  detail,
  url,
  onSaved,
}: {
  detail: CampaignDetail;
  url: string | null;
  onSaved: () => Promise<void>;
}) {
  const t = useTheme();
  const model = useCampaignPage(detail, onSaved);
  const price = useProPrice(model.locked);
  if (model.stopped || model.locked)
    return (
      <Card>
        <Txt kind="lead" color={t.cardInk}>
          {model.stopped
            ? 'This campaign has stopped'
            : 'Give each campaign its own page'}
        </Txt>
        {/* A price, never the person's own money: the eye on Home does not hide it. */}
        <Txt color={t.cardQuiet} style={styles.quiet}>
          {model.stopped
            ? 'Its link opens your main page.'
            : `Its own headline, description and cover for people who open this link. Comes with Pro${price ? `, ${price}` : ''}.`}
        </Txt>
        {!model.stopped && (
          <View style={styles.pro}>
            <Button small kind="white" label="See Pro" href={PRO} />
          </View>
        )}
      </Card>
    );
  return (
    <Columns>
      <PageForm model={model} />
      <Preview model={model} url={url} />
    </Columns>
  );
}

function PageForm({ model }: { model: Model }) {
  const online = useOnline();
  const { profile } = useRecipient();
  const { on, headline, description, cover, errors, busy, setStatus } = model;
  const [covers, setCovers] = useState(false);
  const top = useRef<InputHandle>(null);
  const words = useRef<InputHandle>(null);
  useReadOut(model.status);
  useEffect(() => {
    if (errors.headline) top.current?.focus();
    else if (errors.description) words.current?.focus();
  }, [errors]);
  /** Any change: the button no longer says Saved. */
  const change = (make: () => void) => {
    make();
    setStatus('');
  };
  return (
    <Panel>
      <SwitchRow
        first
        on="sheet"
        label="Its own page"
        small="Off: this link opens your normal page"
        value={on}
        onChange={(next) => change(() => model.setOn(next))}
      />
      {on && (
        <>
          <Field
            ref={top}
            label="Headline"
            hint={counterText(headline, CAMPAIGN_HEADLINE_MAX)}
            maxLength={CAMPAIGN_HEADLINE_MAX * 2}
            editable={!busy}
            value={headline}
            problem={errors.headline}
            onChangeText={(next) => change(() => model.setHeadline(next))}
          />
          <Field
            ref={words}
            multiline
            label="Short description, if you like"
            hint={`${counterText(description, CAMPAIGN_DESCRIPTION_MAX)}. No links.`}
            maxLength={CAMPAIGN_DESCRIPTION_MAX * 2}
            editable={!busy}
            value={description}
            problem={errors.description}
            onChangeText={(next) => change(() => model.setDescription(next))}
          />
          <View style={styles.cover}>
            <Row
              first
              on="sheet"
              title="Cover"
              small={cover ? coverSummary(cover) : 'Same as your page'}
              label={covers ? 'Close the covers' : 'Change the cover'}
              end={
                <Txt kind="small" weight={700}>
                  {covers ? 'Done' : 'Change'}
                </Txt>
              }
              onPress={() => setCovers(!covers)}
            />
          </View>
          {covers && (
            <CoverChooser
              value={cover}
              handle={profile.handle}
              disabled={busy}
              onChange={(next) => change(() => model.setCover(next))}
            />
          )}
        </>
      )}
      <Problem>
        {errors.form ??
          // With its field put away, a refusal still has to be read somewhere.
          (on ? null : (errors.headline ?? errors.description))}
      </Problem>
      <View style={styles.save}>
        <Button
          full
          kind="purple"
          label={
            !online
              ? 'Save when online'
              : busy
                ? 'Saving…'
                : model.status || 'Save page'
          }
          busy={busy}
          disabled={!online}
          onPress={() => void model.save()}
        />
      </View>
    </Panel>
  );
}

/** What people who open the link see at the top: a picture of it, not the page. */
function Preview({ model, url }: { model: Model; url: string | null }) {
  const t = useTheme();
  const { profile } = useRecipient();
  const { on, headline, description } = model;
  const cover =
    (on ? coverOf(model.cover, profile.handle) : null) ?? profile.cover ?? null;
  const under = on ? description.trim() : (profile.role ?? '');
  return (
    <Panel title="Preview">
      <View style={styles.preview}>
        {cover ? (
          <CoverPicture cover={cover} style={styles.picture} />
        ) : (
          <View style={styles.picture} />
        )}
        <Txt kind="title" color={BRAND.black} style={styles.headline}>
          {on ? headline.trim() || 'Your headline' : profile.displayName}
        </Txt>
        {under ? <Txt color={BRAND.black}>{under}</Txt> : null}
        <View
          style={styles.tip}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Txt kind="button" color={BRAND.white}>
            {`Tip ${profile.displayName.split(/\s+/)[0]}`}
          </Txt>
        </View>
      </View>
      {url && (
        <TextButton label="Open the link" href={url} color={t.sheetLink} />
      )}
    </Panel>
  );
}

const styles = StyleSheet.create({
  quiet: { marginTop: 4 },
  pro: { marginTop: 14 },
  cover: { marginTop: 12 },
  save: { marginTop: 18 },
  preview: {
    marginTop: 14,
    marginBottom: 6,
    padding: 16,
    borderRadius: RADIUS.notice,
    backgroundColor: BRAND.lilac,
  },
  picture: { height: 96, borderRadius: RADIUS.field },
  headline: { marginTop: 14, fontSize: 26, lineHeight: 30 },
  tip: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 56,
    marginTop: 14,
    borderRadius: RADIUS.full,
    backgroundColor: BRAND.purple,
  },
});
