import { useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { Dot, Problem, Row } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { SheetActs, Soft, Strong } from './parts';
import { useReach } from './use-reach';

/**
 * How gifts reach the organisation: a row in Details and its sheet. TipMe sets it; its own account's next
 * step is the owner's.
 */
export function GivingRoute({
  organisation,
  asked,
}: {
  organisation: GivingOrganisationDetail;
  /** The address asks for it. */
  asked: boolean;
}) {
  const t = useTheme();
  const { view, told, problem, busy, retry, same, forget, check, go } =
    useReach(organisation);
  const [open, setOpen] = useState(asked);

  const title = 'How gifts reach you';
  if (view === null)
    return (
      <Row
        on="sheet"
        title={title}
        small={busy ? '' : 'That didn’t load. Try again'}
        onPress={retry}
      />
    );
  const close = () => {
    setOpen(false);
    forget();
  };
  return (
    <>
      <Row
        on="sheet"
        title={title}
        small={told?.now ?? 'Loading'}
        after={
          told?.needsYou && (
            <Dot label="Needs your attention" color={t.sheetLink} />
          )
        }
        onPress={() => setOpen(true)}
      />
      <Sheet
        open={open && told !== null}
        title={told?.title ?? title}
        busy={busy}
        onClose={close}
        testID="giving-route"
      >
        {told && (
          <>
            <Soft>{told.words}</Soft>
            {told.also && <Soft>{told.also}</Soft>}
            {told.ownerDoes && (
              <Soft>
                <Strong>The owner sets this up.</Strong>
              </Soft>
            )}
            <Problem>{problem}</Problem>
            <SheetActs>
              {told.go && (
                <Button label={told.go.words} full busy={busy} onPress={go} />
              )}
              {told.again && (
                <Button
                  label="Check again"
                  kind="quiet"
                  full
                  disabled={busy}
                  onPress={check}
                />
              )}
              {!told.go && <Button label="Done" full onPress={close} />}
            </SheetActs>
            {same && <Soft>Nothing new yet.</Soft>}
            <Soft>
              TipMe sets this. Contact TipMe if you’d like it to change.
            </Soft>
            <TextButton
              label="Contact TipMe"
              href="/dashboard/help"
              onPress={close}
              color={t.sheetLink}
            />
          </>
        )}
      </Sheet>
    </>
  );
}
