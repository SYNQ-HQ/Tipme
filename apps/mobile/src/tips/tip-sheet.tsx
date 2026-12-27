import { Sheet } from '~/ui/sheet';

/** One tip over what is open. `tipId` null: closed. */
export function TipSheet({
  tipId,
  onClose,
}: {
  tipId: string | null;
  onClose: () => void;
  onChanged?: () => void;
}) {
  return (
    <Sheet open={tipId !== null} onClose={onClose} title="Tip">
      {null}
    </Sheet>
  );
}
