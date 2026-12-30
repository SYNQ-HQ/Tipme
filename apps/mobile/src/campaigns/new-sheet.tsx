import { useEffect, useRef, useState, type FormEvent } from 'react';
import { StyleSheet, View } from 'react-native';
import { CAMPAIGN_NAME_MAX } from '@tipme/contracts';
import { useCreateCampaign } from '@/app/dashboard/campaigns/new/use-create-campaign';
import { useOnline } from '@/components/use-online';
import { PRO } from '@/lib/dashboard-nav';
import type { campaignFull } from '@/lib/redesign-campaigns';
import { Field, type InputHandle } from '~/ui/field';
import { Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const ENDING_MAX = 30;
/** The shared form is the website's, which stops the browser from sending it. */
const SENT = { preventDefault: () => undefined } as FormEvent;

/** New campaign: name the place, see the link it makes. No room for one says why instead. */
export function NewCampaignSheet({
  open,
  full,
  onClose,
  onCreated,
}: {
  open: boolean;
  full: ReturnType<typeof campaignFull>;
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useTheme();
  const online = useOnline();
  // Once one is made, never a second request while the sheet closes.
  const [done, setDone] = useState(false);
  const model = useCreateCampaign(() => {
    setDone(true);
    onCreated();
  });
  // What was open stays while the sheet slides away, though the list may be full by then.
  const [room] = useState(full);
  const { error, busy } = model;
  const name = useRef<InputHandle>(null);
  const ending = useRef<InputHandle>(null);
  useEffect(() => {
    if (error?.field === 'name') name.current?.focus();
    if (error?.field === 'slug') ending.current?.focus();
  }, [error]);
  // Two taps faster than the button can grey are one campaign.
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
      title={room ? room.title : 'New campaign'}
      busy={busy}
    >
      {room ? (
        <>
          <Txt color={t.sheetQuiet}>{room.words}</Txt>
          <View style={styles.acts}>
            {room.pro && (
              <Button full label="See Pro" href={PRO} onPress={onClose} />
            )}
            <Button
              full
              kind={room.pro ? 'quiet' : 'black'}
              label="Close"
              onPress={onClose}
            />
          </View>
        </>
      ) : (
        <>
          <Txt color={t.sheetQuiet}>
            Give each place its own link and QR code.
          </Txt>
          <Field
            ref={name}
            label="Name it after the place"
            placeholder="Shop counter, Instagram bio"
            maxLength={CAMPAIGN_NAME_MAX}
            autoComplete="off"
            autoFocus
            value={model.name}
            onChangeText={model.setName}
            problem={error?.field === 'name' ? error.text : null}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => ending.current?.focus()}
          />
          <Field
            ref={ending}
            label="Link"
            lead={model.prefix.replace(/^.*\/(?=@)/, '')}
            hint="Made from the name. Anyone who gets the link sees this part."
            maxLength={ENDING_MAX}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            spellCheck={false}
            value={model.ending}
            onChangeText={model.setEnding}
            problem={error?.field === 'slug' ? error.text : null}
            returnKeyType="done"
            onSubmitEditing={create}
          />
          <Problem>{error?.field === 'form' ? error.text : null}</Problem>
          <View style={styles.acts}>
            <Button
              full
              label={
                !online
                  ? 'Create when online'
                  : busy || done
                    ? 'Creating…'
                    : 'Create campaign'
              }
              busy={busy}
              disabled={!online}
              onPress={create}
            />
          </View>
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({ acts: { gap: 8, marginTop: 18 } });
