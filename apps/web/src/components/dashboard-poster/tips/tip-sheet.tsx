/** The tip's sheet. Task 1 stub (Builder B replaces it in Task 7). */
export function TipSheet({
  tipId,
  onClose,
}: {
  tipId: string;
  onClose: () => void;
}) {
  return (
    <div className="dpt-sheet" role="dialog" aria-label="Tip">
      <p data-tip={tipId}>Tip</p>
      <button type="button" onClick={onClose}>
        Close
      </button>
    </div>
  );
}
