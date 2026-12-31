import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CAMPAIGN_NAME_MAX } from '@tipme/contracts';
import { useCreateCampaign } from '@/app/dashboard/campaigns/new/use-create-campaign';
import { useOnline } from '@/components/use-online';
import { ListField, Section, type InputHandle } from '~/ui/list';
import { Sheet } from '~/ui/sheet';

const ENDING_MAX = 30;
/** The shared form is the website's, which stops the browser from sending it. */
const SENT = { preventDefault: () => undefined } as FormEvent;

/** New campaign: name the place, see the link it makes. */
export function NewCampaignSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const online = useOnline();
  // Once one is made, never a second request while the sheet closes.
  const [done, setDone] = useState(false);
  const model = useCreateCampaign((row) => {
    setDone(true);
    onCreated(row.id);
  });
  const { error, busy } = model;
  const name = useRef<InputHandle>(null);
  const ending = useRef<InputHandle>(null);
  useEffect(() => {
    if (error?.field === 'name') name.current?.focus();
    if (error?.field === 'slug') ending.current?.focus();
  }, [error]);
  // Two taps faster than the tick can grey are one campaign.
  const sending = useRef(false);
  const create = () => {
    if (sending.current || done || !online) return;
    sending.current = true;
    void model.submit(SENT).finally(() => {
      sending.current = false;
    });
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New campaign"
      busy={busy}
      done={{
        label: 'Create',
        disabled: !online || busy || done || !model.name.trim(),
        onPress: create,
      }}
    >
      <Section
        bad={error !== null || !online}
        foot={
          !online
            ? 'You’re offline. Create it when you’re back.'
            : (error?.text ??
              'Name it after the place you’ll put it, so you can see which place brings tips.')
        }
      >
        <ListField
          ref={name}
          label="Name"
          wrong={error?.field === 'name'}
          placeholder="Shop counter"
          maxLength={CAMPAIGN_NAME_MAX}
          autoComplete="off"
          autoFocus
          editable={!busy}
          value={model.name}
          onChangeText={model.setName}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => ending.current?.focus()}
        />
        <ListField
          ref={ending}
          label="Link"
          says="End of the link"
          hideLabel
          wrong={error?.field === 'slug'}
          lead={model.prefix.replace(/^.*\/(?=@)/, '')}
          maxLength={ENDING_MAX}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          spellCheck={false}
          editable={!busy}
          value={model.ending}
          onChangeText={model.setEnding}
          returnKeyType="done"
          onSubmitEditing={create}
        />
      </Section>
    </Sheet>
  );
}
