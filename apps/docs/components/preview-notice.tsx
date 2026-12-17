/** Shown above every page: nothing of the public API is open yet (spec: never promise what isn't built). */
export function PreviewNotice() {
  return (
    <p className="tm-preview" role="note">
      <strong>Preview.</strong> The TipMe API is not open yet. These pages
      describe what is being built and may change.
    </p>
  );
}
