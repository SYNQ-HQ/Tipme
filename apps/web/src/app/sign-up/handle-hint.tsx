/**
 * The handle typed on the landing page, shown during the email and code steps (audit #23): the
 * poster sign-up's link line (HandleLink), word for word, in the lede's style (no new CSS: the
 * home page's stylesheet budget is full).
 */
export function HandleHint({ host, handle }: { host: string; handle: string }) {
  return (
    // A gap from the lede above, inline: the home page's stylesheet budget is full.
    <p className="auth-lede" style={{ marginTop: 'var(--space-3)' }}>
      {host}/@<b>{handle}</b>
    </p>
  );
}
