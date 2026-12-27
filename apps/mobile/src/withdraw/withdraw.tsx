import { Sheet } from '~/ui/sheet';

/** Withdraw's own steps over Home; `follow` is one withdrawal to show instead of the amount. */
export function WithdrawSheet({
  onClose,
}: {
  follow: string | null;
  onClose: () => void;
}) {
  return (
    <Sheet open onClose={onClose} title="Withdraw">
      {null}
    </Sheet>
  );
}
