import { Button } from '@tipme/ui';

/** The bank list would not load: our words (never the partner's), and a way to ask again. */
export function BankListFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="bank-list-failed">
      <p role="alert" className="tm-hint">
        We couldn’t load the list of banks.
      </p>
      <Button type="button" variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
