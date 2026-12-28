import { useEffect, useRef, useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useGivingRoute } from '@/app/dashboard/giving/sections/use-giving-route';
import { refreshDirectAccount } from '@/lib/giving/giving-route-api';
import { routeTold } from '@/lib/redesign-giving-details';
import { whyNot } from '@/lib/redesign-giving-start';
import { Dot, Problem, Row } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { SheetActs, Soft, Strong } from './parts';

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
  const { view, line, busy, retry, act } = useGivingRoute(organisation);
  const [open, setOpen] = useState(asked);
  const [same, setSame] = useState(false);
  // Back from our payment partner's page: the server asks them how it stands, then it is read again.
  const { id } = organisation;
  const again = useRef(retry);
  useEffect(() => {
    again.current = retry;
  });
  useEffect(() => {
    const back = () =>
      void refreshDirectAccount(id).then(() => again.current());
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [id]);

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
  const told = view ? routeTold(view, organisation.role) : null;
  const close = () => {
    setOpen(false);
    setSame(false);
  };
  const check = async () => {
    setSame(false);
    const now = await act('check_again');
    setSame(now?.directAccount?.state === view?.directAccount?.state);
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
            <Problem>
              {line.tone === 'error' && line.text ? whyNot(line.text) : null}
            </Problem>
            <SheetActs>
              {told.go && (
                <Button
                  label={told.go.words}
                  full
                  busy={busy}
                  onPress={() => {
                    setSame(false);
                    void act(told.go!.action);
                  }}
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
