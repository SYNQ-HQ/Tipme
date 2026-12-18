import { useId } from 'react';
import { Button } from '@tipme/ui';

/**
 * The bank list would not load: the field's label stays so it is clear which field failed, then our
 * words (never the partner's), and a way to ask again. While the new read is awaited the button
 * stays (aria-disabled, so it keeps keyboard focus) and says it is busy. The words are an alert
 * only when not retrying: the alert is a new element once a retry ends, so a retry that fails
 * again is announced again.
 */
export function BankListFailed({
  onRetry,
  retrying = false,
}: {
  onRetry: () => void;
  retrying?: boolean;
}) {
  const label = useId();
  return (
    <div className="bank-list-failed" role="group" aria-labelledby={label}>
      <span id={label} className="bank-list-failed__label">
        Bank
      </span>
      {retrying ? (
        <p key="retrying" className="tm-hint">
          We couldn’t load the list of banks.
        </p>
      ) : (
        <p key="failed" role="alert" className="tm-hint">
          We couldn’t load the list of banks.
        </p>
      )}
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
