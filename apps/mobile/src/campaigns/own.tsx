import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import {
  CAMPAIGN_DESCRIPTION_MAX,
  CAMPAIGN_HEADLINE_MAX,
  COVER_ANIMATIONS,
  COVER_COLOURS,
  type CampaignDetail,
  type CoverDesignChoice,
} from '@tipme/contracts';
import { coverSummary } from '@/app/dashboard/campaigns/[id]/page-editor-text';
import {
  asSaved,
  useCampaignPage,
} from '@/app/dashboard/campaigns/[id]/use-campaign-page';
import { useCampaign } from '@/app/dashboard/campaigns/[id]/use-campaign';
import { useRecipient } from '@/components/account/recipient-context';
import {
  choiceBody,
  draftFromChoice,
  draftPreview,
  takesColours,
  type CoverDraft,
} from '@/lib/cover-choice';
import { HEART_COVERS, PICTURE_COVERS } from '@/lib/redesign-studio';
import { EditPage } from '~/page/edit';
import { CoverPicture } from '~/settings/cover-picture';
import {
  ListField,
  ListRow,
  ListSwitch,
  Section,
  type InputHandle,
} from '~/ui/list';
import { Chips } from '~/ui/parts';
import { Sheet } from '~/ui/sheet';
import { Dot, Dots, Tile, TileRow } from '~/ui/tiles';
import { NoCampaign } from './campaign';

/** A campaign's own page: its title, a line under it and its cover, for people who open this link. */
export function CampaignOwnPage({ id }: { id: string }) {
  const { panel, detail } = useCampaign(id);
  if (!detail) return <NoCampaign title="Its own page" panel={panel} />;
  return <Own detail={detail} />;
}

const left = (typed: string, max: number) => max - [...typed].length;

function Own({ detail }: { detail: CampaignDetail }) {
  const { profile } = useRecipient();
  const saved = useRef(false);
  const model = useCampaignPage(detail, () => {
    saved.current = true;
  });
  const { on, headline, description, cover, errors, busy } = model;
  const [was] = useState(() =>
    JSON.stringify([on, headline, description, cover]),
  );
  const [covers, setCovers] = useState(false);
  const top = useRef<InputHandle>(null);
  const under = useRef<InputHandle>(null);
  useEffect(() => {
    if (errors.headline) top.current?.focus();
    else if (errors.description) under.current?.focus();
  }, [errors]);
  const wrong = errors.headline ?? errors.description ?? errors.form;
  return (
    <>
      <EditPage
        title="Its own page"
        changed={JSON.stringify([on, headline, description, cover]) !== was}
        busy={busy}
        save={async () => {
          saved.current = false;
          await model.save();
          return saved.current;
        }}
        testID="campaign-own-page"
      >
        <Section
          foot={
            on ? undefined : (wrong ?? 'Off, the link opens your usual page.')
          }
          bad={!on && Boolean(wrong)}
        >
          <ListSwitch
            label="Use its own page"
            value={on}
            onChange={model.setOn}
          />
        </Section>
        {on && (
          <>
            <Section foot={wrong ?? 'No links in either.'} bad={Boolean(wrong)}>
              <ListField
                ref={top}
                label="Title"
                wrong={Boolean(errors.headline)}
                maxLength={CAMPAIGN_HEADLINE_MAX * 2}
                room={left(headline, CAMPAIGN_HEADLINE_MAX)}
                editable={!busy}
                value={headline}
                onChangeText={model.setHeadline}
              />
              <ListField
                ref={under}
                label="Line under it"
                wrong={Boolean(errors.description)}
                multiline
                placeholder="Optional"
                maxLength={CAMPAIGN_DESCRIPTION_MAX * 2}
                room={left(description, CAMPAIGN_DESCRIPTION_MAX)}
                editable={!busy}
                value={description}
                onChangeText={model.setDescription}
              />
            </Section>
            <Section>
              <ListRow
                title="Cover"
                value={coverSummary(cover)}
                chev
                onPress={() => setCovers(true)}
              />
            </Section>
          </>
        )}
      </EditPage>
      <Covers
        open={covers && on}
        onClose={() => setCovers(false)}
        value={cover}
        onChange={model.setCover}
        handle={profile.handle}
      />
    </>
  );
}

const PLAYS = [
  { id: 'once', label: 'Plays once' },
  { id: 'loop', label: 'Slow loop' },
] as const;

/** The same covers as the page's own. What is touched is chosen; the page's tick keeps it. */
function Covers({
  open,
  onClose,
  value,
  onChange,
  handle,
}: {
  open: boolean;
  onClose: () => void;
  value: CoverDesignChoice | null;
  onChange: (next: CoverDesignChoice | null) => void;
  handle: string;
}) {
  const draft: CoverDraft = value
    ? draftFromChoice(asSaved(value))
    : { design: null, colour: 'neutral' };
  const pick = (next: CoverDraft) => onChange(choiceBody(next, true));
  const tile = (name: string, on: boolean, next: CoverDraft) => (
    <Tile key={name} name={name} picked={on} onPick={() => pick(next)}>
      <CoverPicture
        cover={draftPreview(next, handle, 'pro')}
        style={StyleSheet.absoluteFill}
      />
    </Tile>
  );
  const design = (one: { id: string; name: string }) =>
    tile(one.name, !value?.animation && value?.design === one.id, {
      design: one.id,
      colour: draft.colour,
    });
  return (
    <Sheet
      half
      open={open}
      title="Cover"
      onClose={onClose}
      done={{ label: 'Done', onPress: onClose }}
    >
      <Section>
        <ListRow
          title="Same as your page"
          role="radio"
          selected={value === null}
          onPress={() => onChange(null)}
        />
      </Section>
      <TileRow name="Pictures">{PICTURE_COVERS.map(design)}</TileRow>
      <TileRow name="Moving">
        {COVER_ANIMATIONS.map((one) =>
          tile(one.name, value?.animation === one.id, {
            design: null,
            colour: draft.colour,
            animation: one.id,
            motion: draft.motion ?? 'once',
            animationColour: null,
          }),
        )}
      </TileRow>
      {draft.animation && (
        <Chips
          fill
          label="How it plays"
          value={draft.motion ?? 'once'}
          options={PLAYS}
          onChange={(motion) => pick({ ...draft, motion })}
        />
      )}
      <TileRow name="Hearts">{HEART_COVERS.map(design)}</TileRow>
      {!draft.animation && value && takesColours(draft.design) && (
        <Dots name="Colour">
          {COVER_COLOURS.map((colour) => (
            <Dot
              key={colour.id}
              name={colour.name}
              fill={colour.base}
              picked={draft.colour === colour.id}
              onPress={() => pick({ ...draft, colour: colour.id })}
            />
          ))}
        </Dots>
      )}
    </Sheet>
  );
}
