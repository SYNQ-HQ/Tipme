import { Button } from '@tipme/ui';

/**
 * The bank list would not load: our words (never the partner's), and a way to ask again. While
 * the new read is awaited the button stays (aria-disabled, so it keeps keyboard focus) and says it
 * is busy.
 */
export function BankListFailed({
  onRetry,
  retrying = false,
}: {
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <div className="bank-list-failed">
      <p role="alert" className="tm-hint">
        We couldn’t load the list of banks.
      </p>
      <Button
        type="button"
        variant="secondary"
        aria-disabled={retrying}
        aria-busy={retrying}
        onClick={() => {
          if (!retrying) onRetry();
        }}
      >
        Try again
      </Button>
    </div>
  );
}
